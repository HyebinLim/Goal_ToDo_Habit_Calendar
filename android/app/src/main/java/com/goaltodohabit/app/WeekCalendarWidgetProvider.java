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

/** Home-screen widget: one week as a calendar, each day's items; ‹ › change the week. */
public class WeekCalendarWidgetProvider extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.goaltodohabit.app.WEEKCAL_REFRESH";
    static final String ACTION_SHIFT = "com.goaltodohabit.app.WEEKCAL_SHIFT";
    private static final int[] HEADS = {R.id.wd0, R.id.wd1, R.id.wd2, R.id.wd3, R.id.wd4, R.id.wd5, R.id.wd6};
    private static final String[] NAMES = {"일", "월", "화", "수", "목", "금", "토"};

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.grid);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, android.os.Bundle options) {
        manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.grid);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_REFRESH.equals(intent.getAction())) refreshAll(context);
        if (Widgets.ACTION_FONT.equals(intent.getAction())) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
            if (id < 0) return;
            Widgets.nextScale(context, id);
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            manager.updateAppWidget(id, build(context, id));
            manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.grid);
            return;
        }
        if (ACTION_SHIFT.equals(intent.getAction())) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
            int by = intent.getIntExtra("by", 0);
            if (id < 0) return;
            String key = "weekcal_offset_" + id;
            int offset = by == 0 ? 0 : WidgetData.prefs(context).getInt(key, 0) + by;
            WidgetData.prefs(context).edit().putInt(key, offset).apply();
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            manager.updateAppWidget(id, build(context, id));
            manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.grid);
        }
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, WeekCalendarWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.grid);
    }

    /** The week the widget shows: this week moved by its ‹ › offset; its first day as YYYY-MM-DD. */
    static Calendar weekOf(Context context, int widgetId) {
        Calendar c = Calendar.getInstance();
        int ws = WidgetData.weekStart(context);
        int back = (c.get(Calendar.DAY_OF_WEEK) - 1 - ws + 7) % 7;
        c.add(Calendar.DAY_OF_MONTH, -back);
        c.add(Calendar.DAY_OF_MONTH, 7 * WidgetData.prefs(context).getInt("weekcal_offset_" + widgetId, 0));
        return c;
    }

    private static String key(Calendar c) {
        return String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    private static PendingIntent shift(Context context, int widgetId, int by) {
        Intent i = new Intent(context, WeekCalendarWidgetProvider.class).setAction(ACTION_SHIFT)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId).putExtra("by", by);
        return PendingIntent.getBroadcast(context, 5000 + widgetId * 4 + by + 1, i, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable());
    }

    private static RemoteViews build(Context context, int widgetId) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_month);
        Calendar start = weekOf(context, widgetId);
        String week = key(start);
        Calendar end = (Calendar) start.clone();
        end.add(Calendar.DAY_OF_MONTH, 6);
        v.setTextViewText(R.id.header_title, (start.get(Calendar.MONTH) + 1) + "/" + start.get(Calendar.DAY_OF_MONTH)
                + " ~ " + (end.get(Calendar.MONTH) + 1) + "/" + end.get(Calendar.DAY_OF_MONTH));
        int ws = WidgetData.weekStart(context);
        for (int k = 0; k < 7; k++) {
            int dow = (k + ws) % 7;
            v.setTextViewText(HEADS[k], NAMES[dow]);
            v.setTextColor(HEADS[k], dow == 0 ? 0xffef4444 : dow == 6 ? 0xff3b82f6 : context.getColor(R.color.widget_muted));
        }
        v.setTextViewText(R.id.empty, WidgetData.token(context) == null ? context.getString(R.string.widget_not_connected) : "");

        Intent svc = new Intent(context, MonthWidgetService.class);
        svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        svc.putExtra("week", week);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        v.setRemoteAdapter(R.id.grid, svc);
        v.setEmptyView(R.id.grid, R.id.empty);

        v.setOnClickPendingIntent(R.id.btn_prev, shift(context, widgetId, -1));
        v.setOnClickPendingIntent(R.id.btn_font, Widgets.fontButton(context, WeekCalendarWidgetProvider.class, widgetId));
        float scale = Widgets.scale(context, widgetId);
        Widgets.size(v, R.id.header_title, 15, scale);
        for (int h : HEADS) Widgets.size(v, h, 11, scale);
        v.setOnClickPendingIntent(R.id.btn_next, shift(context, widgetId, 1));
        // The dates: back to this week.
        v.setOnClickPendingIntent(R.id.header_title, shift(context, widgetId, 0));
        Intent refresh = new Intent(context, WeekCalendarWidgetProvider.class).setAction(ACTION_REFRESH);
        v.setOnClickPendingIntent(R.id.btn_refresh,
                PendingIntent.getBroadcast(context, 31, refresh, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        v.setOnClickPendingIntent(R.id.empty, Widgets.openApp(context, 32));
        v.setPendingIntentTemplate(R.id.grid, Widgets.openTemplate(context, 33));
        return v;
    }
}
