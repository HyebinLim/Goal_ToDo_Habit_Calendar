package com.goaltodohabit.app;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;

/** What the widgets share. */
final class Widgets {
    private Widgets() {}

    /** Redraws and refetches every widget (the app was opened, the widget was connected, ...). */
    static void refreshAll(Context c) {
        TodayWidgetProvider.refreshAll(c);
        MonthWidgetProvider.refreshAll(c);
        WeekCalendarWidgetProvider.refreshAll(c);
    }

    /** Redraws the 오늘 lists from their copies on the phone (no network). */
    static void redrawLists(Context c) {
        android.appwidget.AppWidgetManager m = android.appwidget.AppWidgetManager.getInstance(c);
        int[] today = m.getAppWidgetIds(new android.content.ComponentName(c, TodayWidgetProvider.class));
        if (today != null && today.length > 0) m.notifyAppWidgetViewDataChanged(today, R.id.list);
    }

    /* ---------------------------------------------------------------- background */

    /** A widget's background opacity, 0–100, picked when it was placed (WidgetConfigActivity). */
    static int opacity(Context c, int widgetId) {
        return WidgetData.prefs(c).getInt("opacity_" + widgetId, 95);
    }

    /** Sets a widget's background to its opacity. */
    static void applyBg(Context c, android.widget.RemoteViews v, int widgetId) {
        v.setInt(R.id.bg, "setImageAlpha", Math.round(opacity(c, widgetId) * 2.55f));
    }

    /* ---------------------------------------------------------------- 전체 / 할일 / 습관 */

    static final String ACTION_KIND = "com.goaltodohabit.app.WIDGET_KIND";

    /** The chip's choices (전체, then 탭 구성's 할 일 / 습관 tabs), as the server last sent them. */
    private static org.json.JSONArray tabChoices(Context c) {
        try {
            return new org.json.JSONArray(WidgetData.prefs(c).getString("tab_choices", "[]"));
        } catch (Exception e) {
            return new org.json.JSONArray();
        }
    }

    /** Keeps the chip's choices a calendar response carries. */
    static void sawTabs(Context c, String body) {
        try {
            org.json.JSONObject o = new org.json.JSONObject(body);
            org.json.JSONArray tabs = o.optJSONArray("tabs");
            if (tabs == null) return;
            WidgetData.prefs(c).edit().putString("tab_choices", tabs.toString())
                    .putString("tab_default", o.optString("defaultTab", "all")).apply();
        } catch (Exception ignored) {
            // keep the last ones
        }
    }

    /** The tab a widget shows: its own pick, else the default (the tab named 일정, or 전체). */
    private static String tabOf(Context c, int widgetId) {
        String t = WidgetData.prefs(c).getString("tab_" + widgetId, null);
        org.json.JSONArray tabs = tabChoices(c);
        for (int i = 0; t != null && i < tabs.length(); i++) if (t.equals(tabs.optJSONObject(i).optString("id"))) return t;
        return WidgetData.prefs(c).getString("tab_default", null);
    }

    /** "&tab=…" for the widget's request (nothing until the choices are known: the server's default). */
    static String kindParam(Context c, int widgetId) {
        String t = tabOf(c, widgetId);
        return t == null ? "" : "&tab=" + Uri.encode(t);
    }

    static String kindLabel(Context c, int widgetId) {
        String t = tabOf(c, widgetId);
        org.json.JSONArray tabs = tabChoices(c);
        for (int i = 0; i < tabs.length(); i++) {
            org.json.JSONObject x = tabs.optJSONObject(i);
            if (x != null && x.optString("id").equals(t)) return x.optString("label");
        }
        return "전체";
    }

    static void nextKind(Context c, int widgetId) {
        org.json.JSONArray tabs = tabChoices(c);
        if (tabs.length() == 0) return;
        String t = tabOf(c, widgetId);
        int at = -1;
        for (int i = 0; i < tabs.length(); i++) if (tabs.optJSONObject(i).optString("id").equals(t)) at = i;
        String next = tabs.optJSONObject((at + 1) % tabs.length()).optString("id");
        WidgetData.prefs(c).edit().putString("tab_" + widgetId, next).apply();
    }

    static PendingIntent kindButton(Context c, Class<?> provider, int widgetId) {
        Intent i = new Intent(c, provider).setAction(ACTION_KIND).putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        return PendingIntent.getBroadcast(c, 8000 + widgetId, i, PendingIntent.FLAG_UPDATE_CURRENT | immutable());
    }

    /** The calendar widgets' shared header: 전체 · 탭별 chips, ‹ title ›, 가 · ↻. */
    static void bindHeader(Context c, android.widget.RemoteViews v, Class<?> provider, int widgetId, String title,
                           PendingIntent prev, PendingIntent next, PendingIntent back, PendingIntent refresh) {
        float scale = scale(c, widgetId);
        v.setTextViewText(R.id.header_title, title);
        size(v, R.id.header_title, 15, scale);
        v.setTextViewText(R.id.btn_kind, kindLabel(c, widgetId));
        v.setOnClickPendingIntent(R.id.btn_kind, kindButton(c, provider, widgetId));
        v.setViewVisibility(R.id.btn_color, android.view.View.GONE);
        v.setOnClickPendingIntent(R.id.btn_prev, prev);
        v.setOnClickPendingIntent(R.id.btn_next, next);
        v.setOnClickPendingIntent(R.id.header_title, back);
        v.setOnClickPendingIntent(R.id.btn_font, fontButton(c, provider, widgetId));
        v.setOnClickPendingIntent(R.id.btn_refresh, refresh);
    }

    /** Colored dots ("•••") in the given colors. */
    static CharSequence dots(java.util.List<Integer> colors) {
        android.text.SpannableStringBuilder sb = new android.text.SpannableStringBuilder();
        for (int col : colors) {
            int start = sb.length();
            sb.append("●");
            sb.setSpan(new android.text.style.ForegroundColorSpan(col), start, sb.length(), 0);
        }
        return sb;
    }

    static int parseColor(String s, int fallback) {
        try {
            return android.graphics.Color.parseColor(s);
        } catch (Exception e) {
            return fallback;
        }
    }

    /** Opens the app on a page of it (e.g. "/?new=todo&date=…"). */
    static PendingIntent openPath(Context c, int request, String path) {
        Intent open = new Intent(c, MainActivity.class).setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse(BuildConfig.APP_ORIGIN + path)).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, request, open, PendingIntent.FLAG_UPDATE_CURRENT | immutable());
    }

    /** A widget not connected yet: a tap opens the app's one-tap connect page. */
    static PendingIntent connect(Context c, int request) {
        return openPath(c, request, "/connect-widget");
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


    static final String ACTION_COLOR = "com.goaltodohabit.app.WIDGET_COLOR";

    /** The widget's own 탭별 / 목표별 choice, or null to follow the app's setting. */
    static String colorPref(Context c, int widgetId) {
        // The widgets follow the app's calendar color setting (no 탭별/목표별 button on them).
        return null;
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
