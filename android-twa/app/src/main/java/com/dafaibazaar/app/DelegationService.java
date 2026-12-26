package com.dafaibazaar.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import androidx.annotation.NonNull;

import java.util.Locale;

public class DelegationService extends
        com.google.androidbrowserhelper.trusted.DelegationService {

    @Override
    public void onCreate() {
        super.onCreate();
        Application.ensureNotificationChannels(this);
    }

    @Override
    public boolean onAreNotificationsEnabled(@NonNull String channelName) {
        Application.ensureNotificationChannels(this);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && !manager.areNotificationsEnabled()) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            String resolvedChannelId = resolveChannelId(null, null, channelName);
            NotificationChannel channel = manager.getNotificationChannel(resolvedChannelId);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                return false;
            }
        }
        return true;
    }

    @Override
    public boolean onNotifyNotificationWithChannel(
            @NonNull String platformTag,
            int platformId,
            @NonNull Notification notification,
            @NonNull String channelName
    ) {
        Application.ensureNotificationChannels(this);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            String targetChannelId = resolveChannelId(notification, platformTag, channelName);
            NotificationManager manager =
                    (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null || !manager.areNotificationsEnabled()) {
                return false;
            }
            NotificationChannel channel = manager.getNotificationChannel(targetChannelId);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                return false;
            }
            try {
                Notification.Builder builder = Notification.Builder.recoverBuilder(this, notification);
                builder.setChannelId(targetChannelId);
                builder.setSmallIcon(R.drawable.ic_notification_icon);
                builder.setColor(getColor(R.color.colorPrimary));
                builder.setSubText(getString(R.string.appName));
                builder.setOnlyAlertOnce(true);
                manager.notify(platformTag, platformId, builder.build());
                return true;
            } catch (Exception ignored) {
                // Fall back to default android-browser-helper delivery if vendor ROM rejects recoverBuilder
            }
        }

        return super.onNotifyNotificationWithChannel(platformTag, platformId, notification, channelName);
    }

    private String resolveChannelId(Notification notification, String platformTag, String channelName) {
        StringBuilder hints = new StringBuilder();
        if (channelName != null) hints.append(channelName).append(' ');
        if (platformTag != null) hints.append(platformTag).append(' ');
        if (notification != null && notification.extras != null) {
            Bundle extras = notification.extras;
            CharSequence title = extras.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence text = extras.getCharSequence(Notification.EXTRA_TEXT);
            if (title != null) hints.append(title).append(' ');
            if (text != null) hints.append(text).append(' ');
        }

        String combined = hints.toString().toLowerCase(Locale.US);
        if (combined.contains(Application.UPDATES_NOTIFICATION_CHANNEL_ID)
                || combined.contains("general update")
                || combined.contains("completed-order")
                || combined.contains("completed-booking")
                || combined.contains("order_completed")
                || combined.contains("booking_completed")
                || combined.contains("पूरी हो गई")
                || combined.contains("पूरा हो गया")
                || combined.contains("chat")) {
            return Application.UPDATES_NOTIFICATION_CHANNEL_ID;
        }

        return Application.ORDER_NOTIFICATION_CHANNEL_ID;
    }
}
