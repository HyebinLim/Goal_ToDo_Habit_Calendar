package com.goaltodohabit.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;

/**
 * Home-screen widget 오늘: a strip of the week on top (a tap picks a day, ‹ › move a week),
 * the picked day's todos and habits below (the circle checks one), and 할 일 추가 · 습관 추가.
 */
public class TodayWidgetProvider extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.goaltodohabit.app.WIDGET_REFRESH";
    static final String ACTION_PICK = "com.goaltodohabit.app.AGENDA_PICK";
    static final String ACTION_SHIFT = "com.goaltodohabit.app.AGENDA_SHIFT";
    private static final int[] DAY = {R.id.day0, R.id.day1, R.id.day2, R.id.day3, R.id.day4, R.id.day5, R.id.day6};
    private static final int[] WD = {R.id.wd0, R.id.wd1, R.id.wd2, R.id.wd3, R.id.wd4, R.id.wd5, R.id.wd6};
    private static final int[] DN = {R.id.dn0, R.id.dn1, R.id.dn2, R.id.dn3, R.id.dn4, R.id.dn5, R.id.dn6};
    private static final int[] DOT = {R.id.dot0, R.id.dot1, R.id.dot2, R.id.dot3, R.id.dot4, R.id.dot5, R.id.dot6};
    private static final String[] NAMES = {"일", "월", "화", "수", "목", "금", "토"};

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.list);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
        if (ACTION_REFRESH.equals(action)) {
            refreshAll(context);
            return;
        }
        if (id < 0) return;
        if (Widgets.ACTION_FONT.equals(action)) Widgets.nextScale(context, id);
        else if (ACTION_PICK.equals(action)) setOffset(context, id, intent.getIntExtra("offset", 0));
        else if (ACTION_SHIFT.equals(action)) setOffset(context, id, offset(context, id) + intent.getIntExtra("by", 0));
        else return;
        redraw(context, id);
    }

    private static void redraw(Context context, int id) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.list);
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, TodayWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.list);
    }

    /** Back to today on every widget (the app was opened). */
    static void backToToday(Context context) {
        android.content.SharedPreferences.Editor e = WidgetData.prefs(context).edit();
        for (String k : WidgetData.prefs(context).getAll().keySet()) {
            if (k.startsWith("agenda_off_") || k.startsWith("mday_")) e.remove(k);
        }
        e.apply();
    }

    /** The picked day, as days from today. */
    static int offset(Context context, int id) {
        return WidgetData.prefs(context).getInt("agenda_off_" + id, 0);
    }

    private static void setOffset(Context context, int id, int off) {
        WidgetData.prefs(context).edit().putInt("agenda_off_" + id, off).apply();
    }

    static String key(Calendar c) {
        return String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    /** The picked day. */
    static Calendar day(Context context, int id) {
        Calendar c = Calendar.getInstance();
        c.add(Calendar.DAY_OF_MONTH, offset(context, id));
        return c;
    }

    static String path(Context context, int id) {
        return "/agenda?day=" + key(day(context, id)) + "&weekStart=" + WidgetData.weekStart(context);
    }

    static String cacheKey(int id) {
        return "cache_agenda_" + id;
    }

    /** The strip again with the dots a fetch brought (called by the list once it has the data). */
    static void updateStrip(Context context, int id) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_today);
        strip(context, v, id);
        AppWidgetManager.getInstance(context).partiallyUpdateAppWidget(id, v);
    }

    private static void strip(Context context, RemoteViews v, int id) {
        Calendar picked = day(context, id);
        Calendar first = (Calendar) picked.clone();
        int ws = WidgetData.weekStart(context);
        first.add(Calendar.DAY_OF_MONTH, -((first.get(Calendar.DAY_OF_WEEK) - 1 - ws + 7) % 7));
        String today = key(Calendar.getInstance());
        float scale = Widgets.scale(context, id);
        v.setTextViewText(R.id.header_title, (picked.get(Calendar.MONTH) + 1) + "월 " + picked.get(Calendar.DAY_OF_MONTH) + "일 ("
                + NAMES[picked.get(Calendar.DAY_OF_WEEK) - 1] + ")");
        Widgets.size(v, R.id.header_title, 15, scale);

        // Dots from the last copy, when it is for this week.
        List<List<Integer>> dots = new ArrayList<>();
        try {
            String body = WidgetData.prefs(context).getString(cacheKey(id), null);
            JSONArray week = body == null ? null : new JSONObject(body).optJSONArray("week");
            if (week != null && week.length() == 7 && key(first).equals(week.getJSONObject(0).optString("date"))) {
                for (int k = 0; k < 7; k++) {
                    List<Integer> cs = new ArrayList<>();
                    JSONArray ds = week.getJSONObject(k).optJSONArray("dots");
                    for (int i = 0; ds != null && i < ds.length(); i++) cs.add(Widgets.parseColor(ds.getString(i), 0xff6366f1));
                    dots.add(cs);
                }
            }
        } catch (Exception ignored) {
            dots.clear();
        }

        int fg = context.getColor(R.color.widget_fg);
        int muted = context.getColor(R.color.widget_muted);
        int accent = context.getColor(R.color.widget_accent);
        for (int k = 0; k < 7; k++) {
            Calendar d = (Calendar) first.clone();
            d.add(Calendar.DAY_OF_MONTH, k);
            String dk = key(d);
            boolean sel = dk.equals(key(picked));
            boolean isToday = dk.equals(today);
            int dow = d.get(Calendar.DAY_OF_WEEK) - 1;
            v.setTextViewText(WD[k], NAMES[dow]);
            v.setTextViewText(DN[k], String.valueOf(d.get(Calendar.DAY_OF_MONTH)));
            int dayColor = dow == 0 ? 0xffef4444 : dow == 6 ? 0xff3b82f6 : fg;
            v.setTextColor(WD[k], sel ? 0xeeffffff : muted);
            v.setTextColor(DN[k], sel ? 0xffffffff : isToday ? accent : dayColor);
            v.setInt(DAY[k], "setBackgroundResource", sel ? R.drawable.widget_day_sel : isToday ? R.drawable.widget_chip : 0);
            v.setTextViewText(DOT[k], k < dots.size() && !dots.get(k).isEmpty() ? Widgets.dots(dots.get(k)) : " ");
            Widgets.size(v, WD[k], 10, scale);
            Widgets.size(v, DN[k], 14, scale);
            long diff = Math.round((startOfDay(d) - startOfDay(Calendar.getInstance())) / 86400000.0);
            Intent pick = new Intent(context, TodayWidgetProvider.class).setAction(ACTION_PICK)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("offset", (int) diff);
            v.setOnClickPendingIntent(DAY[k], android.app.PendingIntent.getBroadcast(context, 9000 + id * 8 + k, pick,
                    android.app.PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        }
        String error = WidgetData.prefs(context).getString("error_" + cacheKey(id), null);
        boolean connected = WidgetData.token(context) != null;
        v.setTextViewText(R.id.empty, !connected ? context.getString(R.string.widget_not_connected)
                : WidgetData.prefs(context).getString(cacheKey(id), null) == null && error != null
                        ? context.getString(R.string.widget_failed) + " (" + error + ")"
                        : context.getString(R.string.widget_empty));
        v.setOnClickPendingIntent(R.id.empty, connected ? Widgets.openApp(context, 2) : Widgets.connect(context, 4));
    }

    private static long startOfDay(Calendar c) {
        Calendar x = (Calendar) c.clone();
        x.set(Calendar.HOUR_OF_DAY, 12);
        x.set(Calendar.MINUTE, 0);
        x.set(Calendar.SECOND, 0);
        x.set(Calendar.MILLISECOND, 0);
        return x.getTimeInMillis();
    }

    private static android.app.PendingIntent shift(Context context, int id, int by) {
        Intent i = new Intent(context, TodayWidgetProvider.class).setAction(ACTION_SHIFT)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("by", by);
        return android.app.PendingIntent.getBroadcast(context, 9800 + id * 2 + (by > 0 ? 1 : 0), i,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable());
    }

    private static RemoteViews build(Context context, int id) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_today);
        Widgets.applyBg(context, v, id);
        strip(context, v, id);

        Intent svc = new Intent(context, TodayWidgetService.class);
        svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        v.setRemoteAdapter(R.id.list, svc);
        v.setEmptyView(R.id.list, R.id.empty);
        v.setPendingIntentTemplate(R.id.list, Widgets.clickTemplate(context, 3));

        v.setOnClickPendingIntent(R.id.btn_prev, shift(context, id, -7));
        v.setOnClickPendingIntent(R.id.btn_next, shift(context, id, 7));
        // The date on top: back to today.
        Intent back = new Intent(context, TodayWidgetProvider.class).setAction(ACTION_PICK)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("offset", 0);
        v.setOnClickPendingIntent(R.id.header_title, android.app.PendingIntent.getBroadcast(context, 9700 + id, back,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        v.setOnClickPendingIntent(R.id.btn_font, Widgets.fontButton(context, TodayWidgetProvider.class, id));
        Intent refresh = new Intent(context, TodayWidgetProvider.class).setAction(ACTION_REFRESH);
        v.setOnClickPendingIntent(R.id.btn_refresh, android.app.PendingIntent.getBroadcast(context, 1, refresh,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        float scale = Widgets.scale(context, id);
        Widgets.size(v, R.id.empty, 13, scale);
        return v;
    }
}
