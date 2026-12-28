package com.goaltodohabit.app;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;

/** What the three widgets share. */
final class Widgets {
    private Widgets() {}

    /** Redraws and refetches every widget (the app was opened, the widget was connected, ...). */
    static void refreshAll(Context c) {
        TodayWidgetProvider.refreshAll(c);
        WeekWidgetProvider.refreshAll(c);
        MonthWidgetProvider.refreshAll(c);
    }

    static int immutable() {
        return Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
    }

    static int mutable() {
        return Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
    }

    /** Opens the app (a row's or a day's fill-in intent adds the page to open). */
    static PendingIntent openTemplate(Context c, int request) {
        Intent open = new Intent(c, MainActivity.class).setAction(Intent.ACTION_VIEW).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, request, open, PendingIntent.FLAG_UPDATE_CURRENT | mutable());
    }

    static PendingIntent openApp(Context c, int request) {
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, request, open, PendingIntent.FLAG_UPDATE_CURRENT | immutable());
    }

    /** A list row's title: handled ones muted, with a thick line through them. */
    static void bindTitle(Context c, android.widget.RemoteViews v, String title, boolean handled) {
        v.setTextViewText(R.id.title, title);
        v.setTextColor(R.id.title, c.getColor(handled ? R.color.widget_muted : R.color.widget_fg));
        v.setViewVisibility(R.id.strike, handled ? android.view.View.VISIBLE : android.view.View.GONE);
    }

    /** The fill-in for a day: the app's calendar on that day. */
    static Intent openDay(String date) {
        return new Intent().setData(Uri.parse(BuildConfig.APP_ORIGIN + "/calendar?date=" + date));
    }
}
