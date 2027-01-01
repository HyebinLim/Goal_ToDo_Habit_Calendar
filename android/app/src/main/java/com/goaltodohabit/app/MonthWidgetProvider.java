package com.goaltodohabit.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import java.util.Calendar;
import java.util.Locale;

/** Home-screen widget 월간: the month on top (a tap picks a day, ‹ › change the month), the picked day's items below. */
public class MonthWidgetProvider extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.goaltodohabit.app.MONTH_REFRESH";
    static final String ACTION_SHIFT = "com.goaltodohabit.app.MONTH_SHIFT";
    static final String ACTION_PICK = "com.goaltodohabit.app.MONTH_PICK";
    private static final int[] HEADS = {R.id.wd0, R.id.wd1, R.id.wd2, R.id.wd3, R.id.wd4, R.id.wd5, R.id.wd6};
    private static final String[] NAMES = {"일", "월", "화", "수", "목", "금", "토"};

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) redraw(context, manager, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, android.os.Bundle options) {
        redraw(context, manager, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        if (ACTION_REFRESH.equals(action)) {
            // ↻ fetches again, even a month fetched a moment ago.
            android.content.SharedPreferences.Editor e = WidgetData.prefs(context).edit();
            for (String k : WidgetData.prefs(context).getAll().keySet()) if (k.startsWith("at_cache_month_")) e.remove(k);
            e.apply();
            refreshAll(context);
            return;
        }
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
        if (id < 0) return;
        if (Widgets.ACTION_COLOR.equals(action)) Widgets.nextColor(context, id);
        else if (Widgets.ACTION_FONT.equals(action)) Widgets.nextScale(context, id);
        else if (Widgets.ACTION_KIND.equals(action)) Widgets.nextKind(context, id);
        else if (ACTION_SHIFT.equals(action)) {
            int by = intent.getIntExtra("by", 0);
            String key = "month_offset_" + id;
            WidgetData.prefs(context).edit().putInt(key, by == 0 ? 0 : WidgetData.prefs(context).getInt(key, 0) + by)
                    .remove("mday_" + id).apply();
        } else if (ACTION_PICK.equals(action)) {
            String date = intent.getStringExtra("date");
            if (date == null) return;
            WidgetData.prefs(context).edit().putString("mday_" + id, date).apply();
        } else return;
        redraw(context, AppWidgetManager.getInstance(context), id);
    }

    private static void redraw(Context context, AppWidgetManager manager, int id) {
        manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.grid);
        manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.upcoming);
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, MonthWidgetProvider.class));
        if (ids == null) return;
        for (int id : ids) redraw(context, manager, id);
    }

    /** The month the widget shows: this month moved by its ‹ › offset, as YYYY-MM. */
    static String monthOf(Context context, int widgetId) {
        Calendar c = Calendar.getInstance();
        c.set(Calendar.DAY_OF_MONTH, 1);
        c.add(Calendar.MONTH, WidgetData.prefs(context).getInt("month_offset_" + widgetId, 0));
        return String.format(Locale.US, "%04d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1);
    }

    /** What both lists of the widget fetch (one request serves them both). */
    static String path(Context context, int id) {
        return "/month?month=" + monthOf(context, id) + "&weekStart=" + WidgetData.weekStart(context)
                + Widgets.colorParam(context, id) + Widgets.kindParam(context, id);
    }

    static String cacheKey(Context context, int id) {
        return "cache_month_" + id + "_" + monthOf(context, id);
    }

    /** The picked day: the one tapped, else today in this month, else the month's 1st. */
    static String dayOf(Context context, int id) {
        String month = monthOf(context, id);
        String picked = WidgetData.prefs(context).getString("mday_" + id, null);
        if (picked != null && picked.startsWith(month)) return picked;
        String today = TodayWidgetProvider.key(Calendar.getInstance());
        return today.startsWith(month) ? today : month + "-01";
    }

    /** The picked day's items (the list under the month). */
    static String dayPath(Context context, int id) {
        String color = Widgets.colorPref(context, id);
        return "/agenda?day=" + dayOf(context, id) + "&weekStart=" + WidgetData.weekStart(context)
                + "&color=" + (color == null ? "app" : color) + Widgets.kindParam(context, id);
    }

    static String dayCacheKey(int id) {
        return "cache_mday_" + id;
    }

    /** The grid's template: a tapped day's fill-in carries its date. */
    private static PendingIntent pickTemplate(Context context, int id) {
        Intent i = new Intent(context, MonthWidgetProvider.class).setAction(ACTION_PICK)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        return PendingIntent.getBroadcast(context, 7000 + id, i, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.mutable());
    }

    private static PendingIntent shift(Context context, int widgetId, int by) {
        Intent i = new Intent(context, MonthWidgetProvider.class).setAction(ACTION_SHIFT)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId).putExtra("by", by);
        return PendingIntent.getBroadcast(context, widgetId * 4 + by + 1, i, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable());
    }

    private static Intent service(Context context, Class<?> cls, int id) {
        Intent svc = new Intent(context, cls);
        svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        return svc;
    }

    private static RemoteViews build(Context context, int id) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_month);
        Widgets.applyBg(context, v, id);
        String month = monthOf(context, id);
        Intent refresh = new Intent(context, MonthWidgetProvider.class).setAction(ACTION_REFRESH);
        Widgets.bindHeader(context, v, MonthWidgetProvider.class, id, Integer.parseInt(month.substring(5)) + "월",
                shift(context, id, -1), shift(context, id, 1), shift(context, id, 0),
                PendingIntent.getBroadcast(context, 21, refresh, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        int ws = WidgetData.weekStart(context);
        for (int k = 0; k < 7; k++) {
            int dow = (k + ws) % 7;
            v.setTextViewText(HEADS[k], NAMES[dow]);
            v.setTextColor(HEADS[k], dow == 0 ? 0xffef4444 : dow == 6 ? 0xff3b82f6 : context.getColor(R.color.widget_muted));
        }
        boolean connected = WidgetData.token(context) != null;
        v.setTextViewText(R.id.empty, connected ? "" : context.getString(R.string.widget_not_connected));
        v.setOnClickPendingIntent(R.id.empty, connected ? Widgets.openApp(context, 22) : Widgets.connect(context, 24));
        v.setOnClickPendingIntent(R.id.up_empty, connected ? Widgets.openApp(context, 22) : Widgets.connect(context, 24));
        String day = dayOf(context, id);
        Calendar d = Calendar.getInstance();
        d.set(Integer.parseInt(day.substring(0, 4)), Integer.parseInt(day.substring(5, 7)) - 1, Integer.parseInt(day.substring(8)));
        v.setTextViewText(R.id.day_title, (d.get(Calendar.MONTH) + 1) + "월 " + d.get(Calendar.DAY_OF_MONTH) + "일 ("
                + NAMES[d.get(Calendar.DAY_OF_WEEK) - 1] + ")");
        v.setOnClickPendingIntent(R.id.day_title, Widgets.openPath(context, 26 + id * 2, "/calendar?date=" + day));

        v.setRemoteAdapter(R.id.grid, service(context, MonthWidgetService.class, id));
        v.setEmptyView(R.id.grid, R.id.empty);
        v.setPendingIntentTemplate(R.id.grid, pickTemplate(context, id));
        v.setRemoteAdapter(R.id.upcoming, service(context, UpcomingWidgetService.class, id));
        v.setEmptyView(R.id.upcoming, R.id.up_empty);
        v.setPendingIntentTemplate(R.id.upcoming, Widgets.openTemplate(context, 25));
        float scale = Widgets.scale(context, id);
        Widgets.size(v, R.id.day_title, 13, scale);
        for (int h : HEADS) Widgets.size(v, h, 10, scale);
        return v;
    }
}
