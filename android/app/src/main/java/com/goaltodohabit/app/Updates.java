package com.goaltodohabit.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Looks for a newer test build on the release page; when there is one, a notification offers it. */
final class Updates {
    static final String BASE = "https://github.com/HyebinLim/Goal_ToDo_Habit_Calendar/releases/download/android-test/";
    private static final String CHANNEL = "updates";
    private static final int NOTE_ID = 9001;

    private Updates() {}

    /** At most every 3 hours (network; runs on its own thread). */
    static void checkAsync(Context context) {
        final Context app = context.getApplicationContext();
        long last = WidgetData.prefs(app).getLong("update_checked", 0);
        if (System.currentTimeMillis() - last < 3 * 3600_000L) return;
        new Thread(() -> {
            int latest = latestVersion();
            if (latest <= 0) return;
            WidgetData.prefs(app).edit().putLong("update_checked", System.currentTimeMillis()).apply();
            if (latest > BuildConfig.VERSION_CODE) notifyUpdate(app);
            else ((NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(NOTE_ID);
        }).start();
    }

    /** The newest build's number, or 0. */
    static int latestVersion() {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(BASE + "version.json").openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(true);
            if (conn.getResponseCode() != 200) return 0;
            StringBuilder sb = new StringBuilder();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) sb.append(line);
            }
            return new JSONObject(sb.toString()).optInt("versionCode", 0);
        } catch (Exception e) {
            return 0;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void notifyUpdate(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "앱 업데이트", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent open = new Intent(c, UpdateActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(c, 9001, open, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable());
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_update)
                .setContentTitle("새 버전이 있어요")
                .setContentText("눌러서 업데이트하세요")
                .setContentIntent(pi)
                .setAutoCancel(true);
        try {
            nm.notify(NOTE_ID, b.build());
        } catch (SecurityException ignored) {
            // notifications not allowed
        }
    }
}
