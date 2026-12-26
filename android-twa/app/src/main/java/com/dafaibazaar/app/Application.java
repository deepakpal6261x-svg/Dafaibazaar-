/*
 * Copyright 2020 Google Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package com.dafaibazaar.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.graphics.Color;
import android.os.Build;

public class Application extends android.app.Application {

    public static final String ORDER_NOTIFICATION_CHANNEL_ID = "dafaibazaar_orders";
    public static final String UPDATES_NOTIFICATION_CHANNEL_ID = "dafaibazaar_updates";
    private static final int BRAND_EMERALD_COLOR = Color.parseColor("#047857");

    @Override
    public void onCreate() {
        super.onCreate();
        ensureNotificationChannels(this);
    }

    public static void ensureNotificationChannels(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }

        if (manager.getNotificationChannel(ORDER_NOTIFICATION_CHANNEL_ID) == null) {
            NotificationChannel ordersChannel = new NotificationChannel(
                    ORDER_NOTIFICATION_CHANNEL_ID,
                    "DafaiBazaar Orders & Bookings",
                    NotificationManager.IMPORTANCE_HIGH
            );
            ordersChannel.setDescription("Important order and booking alerts from DafaiBazaar");
            ordersChannel.enableVibration(true);
            ordersChannel.enableLights(true);
            ordersChannel.setLightColor(BRAND_EMERALD_COLOR);
            ordersChannel.setShowBadge(true);
            manager.createNotificationChannel(ordersChannel);
        }

        if (manager.getNotificationChannel(UPDATES_NOTIFICATION_CHANNEL_ID) == null) {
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
