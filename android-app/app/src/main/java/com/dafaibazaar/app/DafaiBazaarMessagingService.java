package com.dafaibazaar.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.lang.ref.WeakReference;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class DafaiBazaarMessagingService extends FirebaseMessagingService {

    public static final String ORDER_NOTIFICATION_CHANNEL_ID = "dafaibazaar_orders";
    public static final String UPDATES_NOTIFICATION_CHANNEL_ID = "dafaibazaar_updates";
    public static final String ACTION_OPEN_ORDER_NOTIFICATION = "OPEN_ORDER_NOTIFICATION";
    private static final String PREFS_NAME = "dafaibazaar_fcm_prefs";
    private static final String KEY_FCM_TOKEN = "fcm_token";
    private static final long NOTIFICATION_DEDUP_WINDOW_MS = 60_000L;
    private static final Map<String, Long> RECENT_NOTIFICATIONS = new ConcurrentHashMap<>();

    public interface NativePushListener {
        void onNewFcmToken(@NonNull String token);
    }

    private static volatile WeakReference<NativePushListener> listenerRef = new WeakReference<>(null);

    public static void setNativePushListener(NativePushListener listener) {
        listenerRef = new WeakReference<>(listener);
    }

    public static void saveCachedToken(@NonNull Context context, @NonNull String token) {
        String trimmed = token.trim();
        if (trimmed.isEmpty()) return;
        SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_FCM_TOKEN, trimmed).apply();
    }

    @NonNull
    public static String getCachedToken(@NonNull Context context) {
        SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String token = prefs.getString(KEY_FCM_TOKEN, "");
        return token != null ? token.trim() : "";
    }

    public static void ensureNotificationChannels(@NonNull Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }

        NotificationChannel ordersChannel = new NotificationChannel(
                ORDER_NOTIFICATION_CHANNEL_ID,
                "DafaiBazaar Orders & Bookings",
                NotificationManager.IMPORTANCE_HIGH
        );
        ordersChannel.setDescription("Important order and booking alerts from DafaiBazaar");
        ordersChannel.enableVibration(true);
        ordersChannel.enableLights(true);
        ordersChannel.setLightColor(ContextCompat.getColor(context, R.color.emerald_primary));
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

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannels(this);
    }

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        String cleanToken = token.trim();
        if (cleanToken.isEmpty()) {
            return;
        }
        saveCachedToken(this, cleanToken);
        NativePushListener listener = listenerRef.get();
        if (listener != null) {
            listener.onNewFcmToken(cleanToken);
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        ensureNotificationChannels(this);

        Map<String, String> data = remoteMessage.getData();
        RemoteMessage.Notification notif = remoteMessage.getNotification();

        String title = firstNonEmpty(
                data.get("title"),
                notif != null ? notif.getTitle() : null,
                "दफ़ाई बाज़ार"
        );
        String body = firstNonEmpty(
                data.get("body"),
                notif != null ? notif.getBody() : null,
                "ऑर्डर या बुकिंग का नया अपडेट आया है।"
        );
        String eventType = firstNonEmpty(data.get("eventType"), "");
        String bookingId = firstNonEmpty(data.get("bookingId"), "");
        String orderId = firstNonEmpty(data.get("orderId"), "");
        String receiptNo = firstNonEmpty(data.get("receiptNo"), "");
        String tag = firstNonEmpty(data.get("tag"), "");
        String channelFromData = firstNonEmpty(data.get("channelId"), "");
        String targetUrl = firstNonEmpty(data.get("url"), "");

        String refId = firstNonEmpty(bookingId, orderId, tag, receiptNo, title);
        boolean isUrgentEvent = "new_order".equals(eventType) || "new_booking".equals(eventType);
        String resolvedChannelId = resolveChannelId(channelFromData, eventType, title, refId);
        if (targetUrl.isEmpty()) {
            targetUrl = isUrgentEvent ? "/?tab=dashboard" : "/?tab=orders";
        }

        postNotification(this, title, body, refId, targetUrl, resolvedChannelId);
    }

    public static String resolveChannelId(
            String explicitChannelId,
            String eventType,
            String title,
            String refId
    ) {
        if (UPDATES_NOTIFICATION_CHANNEL_ID.equals(explicitChannelId)) {
            return UPDATES_NOTIFICATION_CHANNEL_ID;
        }
        if (ORDER_NOTIFICATION_CHANNEL_ID.equals(explicitChannelId)) {
            return ORDER_NOTIFICATION_CHANNEL_ID;
        }
        if ("order_completed".equals(eventType) || "booking_completed".equals(eventType)) {
            return UPDATES_NOTIFICATION_CHANNEL_ID;
        }
        if ("new_order".equals(eventType) || "new_booking".equals(eventType)) {
            return ORDER_NOTIFICATION_CHANNEL_ID;
        }

        String safeTitle = title != null ? title : "";
        String safeRef = refId != null ? refId.toLowerCase(Locale.US) : "";
        boolean isCompleted = safeTitle.contains("पूरी हो गई")
                || safeTitle.contains("पूरा हो गया")
                || safeTitle.toLowerCase(Locale.US).contains("completed")
                || safeTitle.toLowerCase(Locale.US).contains("delivered");
        if (isCompleted) {
            return UPDATES_NOTIFICATION_CHANNEL_ID;
        }
        boolean isOrderOrBooking = safeRef.startsWith("ord")
                || safeRef.startsWith("bk")
                || safeTitle.contains("ऑर्डर")
                || safeTitle.contains("बुकिंग")
                || safeTitle.toLowerCase(Locale.US).contains("order")
                || safeTitle.toLowerCase(Locale.US).contains("booking");
        return isOrderOrBooking ? ORDER_NOTIFICATION_CHANNEL_ID : UPDATES_NOTIFICATION_CHANNEL_ID;
    }

    public static void postNotification(
            @NonNull Context context,
            String title,
            String body,
            String refId,
            String targetUrl,
            String channelId
    ) {
        ensureNotificationChannels(context);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return;
            }
        }

        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "दफ़ाई बाज़ार";
        String safeBody = (body != null && !body.trim().isEmpty()) ? body.trim() : "ऑर्डर/बुकिंग का नया अपडेट";
        String safeRef = (refId != null && !refId.trim().isEmpty()) ? refId.trim() : safeTitle;
        String resolvedChannel = ORDER_NOTIFICATION_CHANNEL_ID.equals(channelId)
                ? ORDER_NOTIFICATION_CHANNEL_ID
                : UPDATES_NOTIFICATION_CHANNEL_ID;
        boolean isUrgent = ORDER_NOTIFICATION_CHANNEL_ID.equals(resolvedChannel);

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

        int priority = isUrgent ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT;
        int notifId = Math.abs(safeRef.hashCode());
        String resolvedUrl = (targetUrl != null && !targetUrl.trim().isEmpty())
                ? targetUrl.trim()
                : (isUrgent ? "/?tab=dashboard" : "/?tab=orders");

        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(ACTION_OPEN_ORDER_NOTIFICATION);
        intent.putExtra("notification_url", resolvedUrl);
        intent.putExtra("url", resolvedUrl);
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                context,
                notifId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, resolvedChannel)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setColor(ContextCompat.getColor(context, R.color.emerald_primary))
                .setSubText(context.getString(R.string.app_name))
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
                .setPriority(priority)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent);

        if (isUrgent) {
            builder.setDefaults(NotificationCompat.DEFAULT_SOUND | NotificationCompat.DEFAULT_VIBRATE);
        }

        try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build());
        } catch (SecurityException ignored) {
            // Ignore if POST_NOTIFICATIONS is not granted
        }
    }

    private static String firstNonEmpty(String... candidates) {
        if (candidates == null) return "";
        for (String c : candidates) {
            if (c != null && !c.trim().isEmpty()) {
                return c.trim();
            }
        }
        return "";
    }
}
