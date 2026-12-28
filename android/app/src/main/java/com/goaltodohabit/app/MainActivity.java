package com.goaltodohabit.app;

import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Opens the web app; the widget refreshes whenever the app is opened or left. */
public class MainActivity extends LauncherActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        TodayWidgetProvider.refreshAll(this);
    }

    @Override
    protected void onRestart() {
        TodayWidgetProvider.refreshAll(this);
        super.onRestart();
    }
}
