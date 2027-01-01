package com.goaltodohabit.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Opens the web app; the widget refreshes whenever the app is opened or left. */
public class MainActivity extends LauncherActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        TodayWidgetProvider.backToToday(this);
        Widgets.refreshAll(this);
        NotificationSweep.runAsync(this);
        Updates.checkAsync(this);
        SweepJob.schedule(this);
        // Android 13+: the app itself asks once for the notification permission, so the web app's
        // reminders can show (the web page's own request doesn't always reach Android).
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && !WidgetData.prefs(this).getBoolean("asked_notifications", false)) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        // Answered (either way): not asked again; the settings page points to Android's settings.
        if (requestCode == 1 && grantResults.length > 0) {
            WidgetData.prefs(this).edit().putBoolean("asked_notifications", true).apply();
        }
    }

    @Override
    protected void onStop() {
        // Leaving the app: the widgets show what changed there (the settings are saved a moment later).
        final android.content.Context app = getApplicationContext();
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> Widgets.refreshAll(app), 4000);
        super.onStop();
    }

    @Override
    protected void onRestart() {
        TodayWidgetProvider.backToToday(this);
        Widgets.refreshAll(this);
        Updates.checkAsync(this);
        NotificationSweep.runAsync(this);
        super.onRestart();
    }
}
