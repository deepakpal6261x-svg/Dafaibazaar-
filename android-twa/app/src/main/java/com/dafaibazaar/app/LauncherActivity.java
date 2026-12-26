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

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;



public class LauncherActivity
        extends com.google.androidbrowserhelper.trusted.LauncherActivity {

    private static final String APP_HOST = "dafaibazaarhai.vercel.app";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        Application.ensureNotificationChannels(this);
        super.onCreate(savedInstanceState);
        // Setting an orientation crashes the app due to the transparent background on Android 8.0
        // Oreo and below. We only set the orientation on Oreo and above. This only affects the
        // splash screen and Chrome will still respect the orientation.
        // See https://github.com/GoogleChromeLabs/bubblewrap/issues/496 for details.
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.O) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }

    @Override
    protected Uri getLaunchingUrl() {
        // Get the original launch Url.
        Uri uri = super.getLaunchingUrl();

        Intent intent = getIntent();
        if (intent != null && intent.getExtras() != null) {
            String rawUrl = intent.getStringExtra("url");
            if (rawUrl != null && !rawUrl.trim().isEmpty()) {
                String trimmed = rawUrl.trim();
                if (trimmed.startsWith("/")) {
                    return Uri.parse("https://" + APP_HOST + trimmed);
                }
                Uri candidate = Uri.parse(trimmed);
                if ("https".equalsIgnoreCase(candidate.getScheme())
                        && APP_HOST.equalsIgnoreCase(candidate.getHost())) {
                    return candidate;
                }
            }
        }

        return uri;
    }
}
