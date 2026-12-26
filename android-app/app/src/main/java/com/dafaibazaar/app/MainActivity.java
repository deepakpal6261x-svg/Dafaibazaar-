package com.dafaibazaar.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.speech.RecognizerIntent;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class MainActivity extends AppCompatActivity {

    private static final String APP_URL = "https://dafaibazaarhai.vercel.app/";
    private static final String APP_HOST = "dafaibazaarhai.vercel.app";
    private static final String ORDER_NOTIFICATION_CHANNEL_ID = "dafaibazaar_orders";
    private static final String UPDATES_NOTIFICATION_CHANNEL_ID = "dafaibazaar_updates";
    private static final long NOTIFICATION_DEDUP_WINDOW_MS = 60_000L;
    private static final java.util.Map<String, Long> RECENT_NOTIFICATIONS =
            new java.util.concurrent.ConcurrentHashMap<>();

    private WebView webView;
    private SwipeRefreshLayout swipeRefresh;
    private View splashOverlay;
    private View offlineOverlay;
    private boolean hasLoadedOnce = false;

    private ValueCallback<Uri[]> filePathCallback;
    private Uri cameraImageUri;

    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;
    private PermissionRequest pendingWebPermissionRequest;
    private String pendingVoiceLocale = "hi-IN";

    private ActivityResultLauncher<Intent> fileChooserLauncher;
    private ActivityResultLauncher<String[]> locationPermissionLauncher;
    private ActivityResultLauncher<String[]> webPermissionLauncher;
    private ActivityResultLauncher<String> audioPermissionLauncher;
    private ActivityResultLauncher<String> notificationPermissionLauncher;
    private ActivityResultLauncher<Intent> voiceSearchLauncher;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        View rootContainer = findViewById(R.id.rootContainer);
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer, (v, insets) -> {
            Insets sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            int bottomInset = Math.max(sysBars.bottom, ime.bottom);
            v.setPadding(sysBars.left, sysBars.top, sysBars.right, bottomInset);
            return WindowInsetsCompat.CONSUMED;
        });

        webView = findViewById(R.id.webView);
        swipeRefresh = findViewById(R.id.swipeRefresh);
        splashOverlay = findViewById(R.id.splashOverlay);
        offlineOverlay = findViewById(R.id.offlineOverlay);
        Button retryButton = findViewById(R.id.retryButton);

        createOrderNotificationChannel();
        registerActivityLaunchers();
        configureWebView();

        swipeRefresh.setColorSchemeResources(R.color.emerald_primary, R.color.emerald_dark);
        swipeRefresh.setOnChildScrollUpCallback((parent, child) -> webView.getScrollY() > 0);
        swipeRefresh.setOnRefreshListener(() -> {
            if (isNetworkAvailable()) {
                offlineOverlay.setVisibility(View.GONE);
                webView.reload();
            } else {
                swipeRefresh.setRefreshing(false);
                offlineOverlay.setVisibility(View.VISIBLE);
            }
        });

        retryButton.setOnClickListener(v -> {
            if (isNetworkAvailable()) {
                offlineOverlay.setVisibility(View.GONE);
                if (!hasLoadedOnce) {
                    splashOverlay.setVisibility(View.VISIBLE);
                    webView.loadUrl(APP_URL);
                } else {
                    webView.reload();
                }
            } else {
                Toast.makeText(this, R.string.offline_message, Toast.LENGTH_SHORT).show();
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (offlineOverlay.getVisibility() == View.VISIBLE) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){ try { return typeof window.__dafaibazaarHandleBack === 'function' && window.__dafaibazaarHandleBack() ? '1' : '0'; } catch(e) { return '0'; } })()",
                        result -> {
                            if ("\"1\"".equals(result) || "1".equals(result)) {
                                return;
                            }
                            if (webView.canGoBack()) {
                                webView.goBack();
                            } else {
                                finish();
                            }
                        }
                );
            }
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
            hasLoadedOnce = true;
            splashOverlay.setVisibility(View.GONE);
        } else {
            String initialUrl = resolveNotificationTargetUrl(getIntent());
            loadInitialUrl(initialUrl != null ? initialUrl : APP_URL);
        }
    }

    private void registerActivityLaunchers() {
        fileChooserLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (filePathCallback == null) return;
                    Uri[] results = null;
                    if (result.getResultCode() == Activity.RESULT_OK) {
                        Intent data = result.getData();
                        if (data != null && (data.getData() != null || data.getClipData() != null)) {
                            if (data.getClipData() != null) {
                                int count = data.getClipData().getItemCount();
                                results = new Uri[count];
                                for (int i = 0; i < count; i++) {
                                    results[i] = data.getClipData().getItemAt(i).getUri();
                                }
                            } else if (data.getData() != null) {
                                results = new Uri[]{data.getData()};
                            }
                        } else if (cameraImageUri != null) {
                            results = new Uri[]{cameraImageUri};
                        }
                    }
                    filePathCallback.onReceiveValue(results);
                    filePathCallback = null;
                    cameraImageUri = null;
                }
        );

        locationPermissionLauncher = registerForActivityResult(
                new ActivityResultContracts.RequestMultiplePermissions(),
                result -> {
                    boolean granted = Boolean.TRUE.equals(result.get(Manifest.permission.ACCESS_FINE_LOCATION))
                            || Boolean.TRUE.equals(result.get(Manifest.permission.ACCESS_COARSE_LOCATION));
                    if (pendingGeoCallback != null && pendingGeoOrigin != null) {
                        pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
                    }
                    pendingGeoCallback = null;
                    pendingGeoOrigin = null;
                }
        );

        webPermissionLauncher = registerForActivityResult(
                new ActivityResultContracts.RequestMultiplePermissions(),
                result -> {
                    if (pendingWebPermissionRequest != null) {
                        boolean allGranted = !result.isEmpty();
                        for (Boolean granted : result.values()) {
                            if (!Boolean.TRUE.equals(granted)) {
                                allGranted = false;
                                break;
                            }
                        }
                        if (allGranted) {
                            pendingWebPermissionRequest.grant(pendingWebPermissionRequest.getResources());
                        } else {
                            pendingWebPermissionRequest.deny();
                        }
                        pendingWebPermissionRequest = null;
                    }
                }
        );

        audioPermissionLauncher = registerForActivityResult(
                new ActivityResultContracts.RequestPermission(),
                granted -> {
                    if (Boolean.TRUE.equals(granted)) {
                        launchNativeVoiceRecognizer(pendingVoiceLocale);
                    } else {
                        dispatchVoiceErrorToWeb("not-allowed");
                    }
                }
        );

        voiceSearchLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                        ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                        if (matches != null && !matches.isEmpty() && matches.get(0) != null && !matches.get(0).trim().isEmpty()) {
                            dispatchVoiceResultToWeb(matches.get(0).trim());
                            return;
                        }
                        dispatchVoiceErrorToWeb("no-speech");
                    } else {
                        dispatchVoiceErrorToWeb("cancelled");
                    }
                }
        );

        notificationPermissionLauncher = registerForActivityResult(
                new ActivityResultContracts.RequestPermission(),
                ignored -> {
                    // Permission handled seamlessly by OS; WebView continues normally
                }
        );
    }

    private void createOrderNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                NotificationChannel ordersChannel = new NotificationChannel(
                        ORDER_NOTIFICATION_CHANNEL_ID,
                        "DafaiBazaar Orders & Bookings",
                        NotificationManager.IMPORTANCE_HIGH
                );
                ordersChannel.setDescription("Important order and booking alerts from DafaiBazaar");
                ordersChannel.enableVibration(true);
                ordersChannel.enableLights(true);
                ordersChannel.setLightColor(ContextCompat.getColor(this, R.color.emerald_primary));
                ordersChannel.setShowBadge(true);
                manager.createNotificationChannel(ordersChannel);

                NotificationChannel updatesChannel = new NotificationChannel(
                        UPDATES_NOTIFICATION_CHANNEL_ID,
                        "DafaiBazaar General Updates",
                        NotificationManager.IMPORTANCE_DEFAULT
                );
                updatesChannel.setDescription("Booking completion updates and general messages");
                updatesChannel.enableVibration(false);
                updatesChannel.setShowBadge(true);
                manager.createNotificationChannel(updatesChannel);
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setGeolocationEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUserAgentString(
                settings.getUserAgentString() + " DafaiBazaarApp/1.0 DafaiBazaarNativeBack/2"
        );

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new VoiceSearchBridge(), "DafaiBazaarVoice");
        webView.addJavascriptInterface(new NotificationBridge(), "DafaiBazaarPush");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                return handleUriNavigation(uri);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request == null || request.getUrl() == null || !"GET".equalsIgnoreCase(request.getMethod())) {
                    return null;
                }
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.US) : "";
                if (!"https".equals(scheme) || !APP_HOST.equals(host)) {
                    return null;
                }
                String path = uri.getPath();
                if (path == null || path.contains("..") || path.contains("\\")) {
                    return null;
                }
                boolean isBundledImage = path.startsWith("/src/assets/images/")
                        || path.startsWith("/shop-photos/")
                        || "/pwa-192x192.png".equals(path)
                        || "/pwa-512x512.png".equals(path)
                        || "/pwa-maskable-512x512.png".equals(path)
                        || "/apple-touch-icon.png".equals(path);
                if (!isBundledImage) {
                    return null;
                }
                String lower = path.toLowerCase(Locale.US);
                String mime = lower.endsWith(".png") ? "image/png"
                        : lower.endsWith(".webp") ? "image/webp"
                        : (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) ? "image/jpeg"
                        : null;
                if (mime == null) {
                    return null;
                }
                try {
                    InputStream stream = getAssets().open("www" + path);
                    return new WebResourceResponse(mime, null, stream);
                } catch (IOException ignored) {
                    return null;
                }
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                offlineOverlay.setVisibility(View.GONE);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                hasLoadedOnce = true;
                swipeRefresh.setRefreshing(false);
                hideSplash();
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    swipeRefresh.setRefreshing(false);
                    hideSplash();
                    offlineOverlay.setVisibility(View.VISIBLE);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                super.onProgressChanged(view, newProgress);
                if (newProgress >= 85) {
                    hideSplash();
                }
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                boolean hasFine = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
                boolean hasCoarse = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
                if (hasFine || hasCoarse) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = callback;
                    locationPermissionLauncher.launch(new String[]{
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                    });
                }
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    String[] resources = request.getResources();
                    List<String> missingPermissions = new ArrayList<>();
                    for (String res : resources) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                                    != PackageManager.PERMISSION_GRANTED) {
                                missingPermissions.add(Manifest.permission.CAMERA);
                            }
                        } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                                    != PackageManager.PERMISSION_GRANTED) {
                                missingPermissions.add(Manifest.permission.RECORD_AUDIO);
                            }
                        }
                    }
                    if (missingPermissions.isEmpty()) {
                        request.grant(resources);
                    } else {
                        if (pendingWebPermissionRequest != null) {
                            pendingWebPermissionRequest.deny();
                        }
                        pendingWebPermissionRequest = request;
                        webPermissionLauncher.launch(missingPermissions.toArray(new String[0]));
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (MainActivity.this.filePathCallback != null) {
                    MainActivity.this.filePathCallback.onReceiveValue(null);
                }
                MainActivity.this.filePathCallback = filePathCallback;

                Intent contentIntent = new Intent(Intent.ACTION_GET_CONTENT);
                contentIntent.addCategory(Intent.CATEGORY_OPENABLE);
                contentIntent.setType("image/*");

                List<Intent> extraIntents = new ArrayList<>();
                Intent captureIntent = createCameraCaptureIntent();
                if (captureIntent != null) {
                    extraIntents.add(captureIntent);
                }

                Intent chooserIntent = new Intent(Intent.ACTION_CHOOSER);
                chooserIntent.putExtra(Intent.EXTRA_INTENT, contentIntent);
                chooserIntent.putExtra(Intent.EXTRA_TITLE, "फ़ोटो चुनें / Choose Photo");
                if (!extraIntents.isEmpty()) {
                    chooserIntent.putExtra(Intent.EXTRA_INITIAL_INTENTS, extraIntents.toArray(new Intent[0]));
                }

                try {
                    fileChooserLauncher.launch(chooserIntent);
                    return true;
                } catch (ActivityNotFoundException e) {
                    MainActivity.this.filePathCallback = null;
                    cameraImageUri = null;
                    return false;
                }
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url == null) return;
            if (url.startsWith("data:")) {
                saveDataUriToDownloads(url, mimetype);
                return;
            }
            if (url.startsWith("http://") || url.startsWith("https://")) {
                try {
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                    req.setMimeType(mimetype);
                    String filename = URLUtil.guessFileName(url, contentDisposition, mimetype);
                    req.setTitle(filename);
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
                    DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                    if (dm != null) {
                        dm.enqueue(req);
                        Toast.makeText(this, "डाउनलोड शुरू हो गया: " + filename, Toast.LENGTH_SHORT).show();
                    }
                } catch (Exception e) {
                    openExternalUri(Uri.parse(url));
                }
            }
        });
    }

    private void saveDataUriToDownloads(@NonNull String dataUrl, String fallbackMime) {
        try {
            int commaIdx = dataUrl.indexOf(',');
            if (commaIdx < 0) return;
            String header = dataUrl.substring(5, commaIdx);
            String base64Part = dataUrl.substring(commaIdx + 1);
            String mime = fallbackMime != null && !fallbackMime.isEmpty() ? fallbackMime : "image/png";
            int semiIdx = header.indexOf(';');
            if (semiIdx > 0) {
                mime = header.substring(0, semiIdx);
            }
            String ext = mime.contains("jpeg") || mime.contains("jpg") ? ".jpg" : mime.contains("webp") ? ".webp" : ".png";
            String filename = "DafaiBazaar_QR_" + System.currentTimeMillis() + ext;
            byte[] bytes = android.util.Base64.decode(base64Part, android.util.Base64.DEFAULT);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                android.content.ContentValues values = new android.content.ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                values.put(MediaStore.Downloads.MIME_TYPE, mime);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri != null) {
                    try (java.io.OutputStream out = getContentResolver().openOutputStream(uri)) {
                        if (out != null) {
                            out.write(bytes);
                            out.flush();
                        }
                    }
                    Toast.makeText(this, "QR सेव हो गया: Downloads/" + filename, Toast.LENGTH_LONG).show();
                }
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, filename);
                try (java.io.FileOutputStream fos = new java.io.FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
                Toast.makeText(this, "QR सेव हो गया: Downloads/" + filename, Toast.LENGTH_LONG).show();
            }
        } catch (Exception ignored) {
            Toast.makeText(this, "कृपया स्क्रीनशॉट लेकर QR सेव करें", Toast.LENGTH_SHORT).show();
        }
    }

    private Intent createCameraCaptureIntent() {
        try {
            File dir = new File(getCacheDir(), "camera");
            if (!dir.exists() && !dir.mkdirs()) {
                return null;
            }
            String timeStamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
            File imageFile = File.createTempFile("IMG_" + timeStamp + "_", ".jpg", dir);
            cameraImageUri = FileProvider.getUriForFile(
                    this,
                    getPackageName() + ".fileprovider",
                    imageFile
            );
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, cameraImageUri);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            return intent;
        } catch (IOException | IllegalArgumentException e) {
            cameraImageUri = null;
            return null;
        }
    }

    private boolean handleUriNavigation(@NonNull Uri uri) {
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.US) : "";

        // Keep DafaiBazaar app & Firebase auth/hosting URLs inside standalone WebView
        if ("https".equals(scheme) || "http".equals(scheme)) {
            if (APP_HOST.equals(host)
                    || host.endsWith(".dafaibazaarhai.vercel.app")
                    || host.endsWith(".firebaseapp.com")
                    || host.endsWith(".web.app")) {
                return false;
            }
            // Open WhatsApp, maps, external links outside WebView
            if ("wa.me".equals(host)
                    || "api.whatsapp.com".equals(host)
                    || "maps.google.com".equals(host)
                    || "www.google.com".equals(host)) {
                openExternalUri(uri);
                return true;
            }
            return false;
        }

        // Handle tel:, mailto:, sms:, whatsapp:, upi:, intent: cleanly
        if ("intent".equals(scheme)) {
            try {
                Intent intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                startActivity(intent);
            } catch (Exception ignored) {
                Toast.makeText(this, "ऐप उपलब्ध नहीं है", Toast.LENGTH_SHORT).show();
            }
            return true;
        }

        openExternalUri(uri);
        return true;
    }

    private void openExternalUri(@NonNull Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(intent);
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(this, "इस लिंक को खोलने के लिए ऐप उपलब्ध नहीं है", Toast.LENGTH_SHORT).show();
        }
    }

    private String resolveNotificationTargetUrl(Intent intent) {
        if (intent == null || intent.getExtras() == null) {
            return null;
        }
        String rawUrl = intent.getStringExtra("notification_url");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            rawUrl = intent.getStringExtra("url");
        }
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return null;
        }
        String trimmed = rawUrl.trim();
        if (trimmed.startsWith("/")) {
            return "https://" + APP_HOST + trimmed;
        }
        Uri parsed = Uri.parse(trimmed);
        if ("https".equalsIgnoreCase(parsed.getScheme())
                && APP_HOST.equalsIgnoreCase(parsed.getHost())) {
            return trimmed;
        }
        return null;
    }

    @Override
    protected void onNewIntent(@NonNull Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String targetUrl = resolveNotificationTargetUrl(intent);
        if (targetUrl != null && webView != null) {
            offlineOverlay.setVisibility(View.GONE);
            webView.loadUrl(targetUrl);
        }
    }

    private void loadInitialUrl(@NonNull String targetUrl) {
        if (isNetworkAvailable()) {
            offlineOverlay.setVisibility(View.GONE);
            webView.loadUrl(targetUrl);
        } else {
            hideSplash();
            offlineOverlay.setVisibility(View.VISIBLE);
        }
    }

    private void hideSplash() {
        if (splashOverlay.getVisibility() == View.VISIBLE) {
            splashOverlay.animate()
                    .alpha(0f)
                    .setDuration(220)
                    .withEndAction(() -> {
                        splashOverlay.setVisibility(View.GONE);
                        splashOverlay.setAlpha(1f);
                    })
                    .start();
        }
    }

    private boolean isNetworkAvailable() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        Network active = cm.getActiveNetwork();
        if (active == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(active);
        return caps != null && (
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                        || caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                        || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        );
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush();
        webView.onPause();
        super.onPause();
    }

    private void launchNativeVoiceRecognizer(String locale) {
        String resolvedLocale = (locale != null && !locale.trim().isEmpty()) ? locale.trim() : "hi-IN";
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, resolvedLocale);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, resolvedLocale);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "बोलकर खोजें / Speak to search");
        try {
            voiceSearchLauncher.launch(intent);
        } catch (ActivityNotFoundException e) {
            dispatchVoiceErrorToWeb("unavailable");
        }
    }

    private void dispatchVoiceResultToWeb(String spokenText) {
        if (webView == null) return;
        String jsArg = JSONObject.quote(spokenText);
        runOnUiThread(() -> webView.evaluateJavascript(
                "if (typeof window.__onDafaiBazaarVoiceResult === 'function') { window.__onDafaiBazaarVoiceResult(" + jsArg + "); }",
                null
        ));
    }

    private void dispatchVoiceErrorToWeb(String errorCode) {
        if (webView == null) return;
        String jsArg = JSONObject.quote(errorCode);
        runOnUiThread(() -> webView.evaluateJavascript(
                "if (typeof window.__onDafaiBazaarVoiceError === 'function') { window.__onDafaiBazaarVoiceError(" + jsArg + "); }",
                null
        ));
    }

    private class VoiceSearchBridge {
        @JavascriptInterface
        public void startVoiceSearch(String locale) {
            pendingVoiceLocale = (locale != null && !locale.trim().isEmpty()) ? locale.trim() : "hi-IN";
            runOnUiThread(() -> {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED) {
                    launchNativeVoiceRecognizer(pendingVoiceLocale);
                } else {
                    audioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO);
                }
            });
        }
    }

    private class NotificationBridge {
        @JavascriptInterface
        public boolean isNativeWebView() {
            return true;
        }

        @JavascriptInterface
        public String getNotificationChannelId() {
            return ORDER_NOTIFICATION_CHANNEL_ID;
        }

        @JavascriptInterface
        public boolean areNotificationsEnabled() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    return false;
                }
            }
            return NotificationManagerCompat.from(MainActivity.this).areNotificationsEnabled();
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS));
                }
            }
        }

        @JavascriptInterface
        public void showNotification(String title, String body, String refId) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    return;
                }
            }
            String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "दफ़ाई बाज़ार";
            String safeBody = (body != null && !body.trim().isEmpty()) ? body.trim() : "ऑर्डर/बुकिंग का नया अपडेट";
            String safeRef = (refId != null && !refId.trim().isEmpty()) ? refId.trim() : safeTitle;

            // Suppress duplicate or rapid repeat pop-ups within 60 seconds
            long now = System.currentTimeMillis();
            if (RECENT_NOTIFICATIONS.size() > 100) {
                RECENT_NOTIFICATIONS.entrySet().removeIf(entry -> entry.getValue() <= now);
            }
            String dedupKey = safeRef + "::" + safeTitle;
            Long prevExpires = RECENT_NOTIFICATIONS.get(dedupKey);
            if (prevExpires != null && prevExpires > now) {
                return;
            }
            RECENT_NOTIFICATIONS.put(dedupKey, now + NOTIFICATION_DEDUP_WINDOW_MS);

            boolean isCompleted = safeTitle.contains("पूरी हो गई")
                    || safeTitle.contains("पूरा हो गया")
                    || safeTitle.toLowerCase(Locale.US).contains("completed")
                    || safeTitle.toLowerCase(Locale.US).contains("delivered");
            boolean isOrderOrBooking = !isCompleted && (
                    safeRef.toLowerCase(Locale.US).startsWith("ord")
                            || safeRef.toLowerCase(Locale.US).startsWith("bk")
                            || safeTitle.contains("ऑर्डर")
                            || safeTitle.contains("बुकिंग")
                            || safeTitle.toLowerCase(Locale.US).contains("order")
                            || safeTitle.toLowerCase(Locale.US).contains("booking")
            );
            String channelId = isOrderOrBooking ? ORDER_NOTIFICATION_CHANNEL_ID : UPDATES_NOTIFICATION_CHANNEL_ID;
            int priority = isOrderOrBooking ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT;
            int notifId = Math.abs(safeRef.hashCode());

            Intent intent = new Intent(MainActivity.this, MainActivity.class);
            intent.setAction("OPEN_ORDER_NOTIFICATION");
            intent.putExtra("notification_url", isOrderOrBooking ? "/?tab=dashboard" : "/?tab=orders");
            intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pendingIntent = PendingIntent.getActivity(
                    MainActivity.this,
                    notifId,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            NotificationCompat.Builder builder = new NotificationCompat.Builder(MainActivity.this, channelId)
                    .setSmallIcon(R.drawable.ic_notification_icon)
                    .setColor(ContextCompat.getColor(MainActivity.this, R.color.emerald_primary))
                    .setSubText(getString(R.string.app_name))
                    .setContentTitle(safeTitle)
                    .setContentText(safeBody)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
                    .setPriority(priority)
                    .setOnlyAlertOnce(true)
                    .setAutoCancel(true)
                    .setContentIntent(pendingIntent);

            try {
                NotificationManagerCompat.from(MainActivity.this).notify(notifId, builder.build());
            } catch (SecurityException ignored) {
                // Ignore if POST_NOTIFICATIONS is not granted
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (pendingWebPermissionRequest != null) {
            pendingWebPermissionRequest.deny();
            pendingWebPermissionRequest = null;
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
