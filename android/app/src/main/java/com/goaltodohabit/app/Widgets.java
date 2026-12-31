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
        WeekCalendarWidgetProvider.refreshAll(c);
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
        v.setInt(R.id.title, "setBackgroundResource", handled ? R.drawable.widget_strike : 0);
    }

    /** Text size steps the 가 button cycles through, per widget. */
    static final float[] SCALES = {1.15f, 1.3f};
    static final String ACTION_FONT = "com.goaltodohabit.app.WIDGET_FONT";

    static float scale(Context c, int widgetId) {
        int k = WidgetData.prefs(c).getInt("fsize_" + widgetId, 0);
        return SCALES[Math.max(0, Math.min(SCALES.length - 1, k))];
    }

    /** The next text size for this widget (back to the smallest after the largest). */
    static void nextScale(Context c, int widgetId) {
        int k = WidgetData.prefs(c).getInt("fsize_" + widgetId, 0);
        WidgetData.prefs(c).edit().putInt("fsize_" + widgetId, (k + 1) % SCALES.length).apply();
    }

    static PendingIntent fontButton(Context c, Class<?> provider, int widgetId) {
        Intent i = new Intent(c, provider).setAction(ACTION_FONT).putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        return PendingIntent.getBroadcast(c, 1000 + widgetId, i, PendingIntent.FLAG_UPDATE_CURRENT | immutable());
    }

    static void size(android.widget.RemoteViews v, int id, float sp, float scale) {
        v.setTextViewTextSize(id, android.util.TypedValue.COMPLEX_UNIT_SP, sp * scale);
    }

    /** A list row's text sizes. */
    static void sizeRow(android.widget.RemoteViews v, float scale) {
        size(v, R.id.dot, 24, scale);
        size(v, R.id.time, 14, scale);
        size(v, R.id.progress, 14, scale);
        size(v, R.id.title, 16, scale);
    }

    static final String ACTION_COLOR = "com.goaltodohabit.app.WIDGET_COLOR";

    /** The widget's own 탭별 / 목표별 choice, or null to follow the app's setting. */
    static String colorPref(Context c, int widgetId) {
        return WidgetData.prefs(c).getString("color_" + widgetId, null);
    }

    /** "&color=…" for the widget's request (nothing when it follows the app). */
    static String colorParam(Context c, int widgetId) {
        String p = colorPref(c, widgetId);
        return p == null ? "" : "&color=" + p;
    }

    /** What the widget shows now: its own choice, else what the app's setting was last time. */
    static String colorShown(Context c, int widgetId) {
        String p = colorPref(c, widgetId);
        return p != null ? p : WidgetData.prefs(c).getString("color_seen", "tab");
    }

    static void nextColor(Context c, int widgetId) {
        WidgetData.prefs(c).edit().putString("color_" + widgetId, "goal".equals(colorShown(c, widgetId)) ? "tab" : "goal").apply();
    }

    static String colorLabel(Context c, int widgetId) {
        return "goal".equals(colorShown(c, widgetId)) ? "목표별" : "탭별";
    }

    static PendingIntent colorButton(Context c, Class<?> provider, int widgetId) {
        Intent i = new Intent(c, provider).setAction(ACTION_COLOR).putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        return PendingIntent.getBroadcast(c, 7000 + widgetId, i, PendingIntent.FLAG_UPDATE_CURRENT | immutable());
    }

    /** Remembers which coloring the app's setting gave (for the button's label). */
    static void sawColor(Context c, String body) {
        try {
            String mode = new org.json.JSONObject(body).optString("color", "");
            if (!mode.isEmpty()) WidgetData.prefs(c).edit().putString("color_seen", mode).apply();
        } catch (Exception ignored) {
            // keep the last one
        }
    }

    /** Taps in the list widgets go to WidgetClickActivity: open the app, or check an item. */
    static PendingIntent clickTemplate(Context c, int request) {
        Intent i = new Intent(c, WidgetClickActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, request, i, PendingIntent.FLAG_UPDATE_CURRENT | mutable());
    }

    /** A row's fill-in: open the app (on a day, or as it is). */
    static Intent openFill(String date) {
        Intent i = new Intent().putExtra("do", "open");
        if (date != null) i.putExtra("date", date);
        return i;
    }

    /** The circle's fill-in: check (or uncheck) that item on that day. */
    static Intent toggleFill(String id, String date) {
        return new Intent().putExtra("do", "toggle").putExtra("id", id).putExtra("date", date)
                .setData(Uri.parse("gthcwidget://toggle/" + id + "/" + date));
    }

    /** The fill-in for a day: the app's calendar on that day. */
    static Intent openDay(String date) {
        return new Intent().setData(Uri.parse(BuildConfig.APP_ORIGIN + "/calendar?date=" + date));
    }
}
