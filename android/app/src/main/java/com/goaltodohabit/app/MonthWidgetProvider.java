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

/** Home-screen widget: a month calendar, with how many items each day has; ‹ › change the month. */
public class MonthWidgetProvider extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.goaltodohabit.app.MONTH_REFRESH";
    static final String ACTION_SHIFT = "com.goaltodohabit.app.MONTH_SHIFT";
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
        if (Widgets.ACTION_FONT.equals(intent.getAction()) || Widgets.ACTION_COLOR.equals(intent.getAction())) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
            if (id < 0) return;
            if (Widgets.ACTION_COLOR.equals(intent.getAction())) Widgets.nextColor(context, id);
            else Widgets.nextScale(context, id);
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            manager.updateAppWidget(id, build(context, id));
            manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.grid);
            return;
        }
        if (ACTION_SHIFT.equals(intent.getAction())) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
            int by = intent.getIntExtra("by", 0);
            if (id < 0) return;
            String key = "month_offset_" + id;
            int offset = by == 0 ? 0 : WidgetData.prefs(context).getInt(key, 0) + by;
            WidgetData.prefs(context).edit().putInt(key, offset).apply();
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            manager.updateAppWidget(id, build(context, id));
            manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.grid);
        }
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, MonthWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.grid);
    }

    /** The month the widget shows: this month moved by its ‹ › offset, as YYYY-MM. */
    static String monthOf(Context context, int widgetId) {
        Calendar c = Calendar.getInstance();
        c.set(Calendar.DAY_OF_MONTH, 1);
        c.add(Calendar.MONTH, WidgetData.prefs(context).getInt("month_offset_" + widgetId, 0));
        return String.format(Locale.US, "%04d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1);
    }

    private static PendingIntent shift(Context context, int widgetId, int by) {
        Intent i = new Intent(context, MonthWidgetProvider.class).setAction(ACTION_SHIFT)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId).putExtra("by", by);
        return PendingIntent.getBroadcast(context, widgetId * 4 + by + 1, i, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable());
    }

    private static RemoteViews build(Context context, int widgetId) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_month);
        Widgets.applyBg(context, v);
        String month = monthOf(context, widgetId);
        v.setTextViewText(R.id.header_title, Integer.parseInt(month.substring(0, 4)) + "년 " + Integer.parseInt(month.substring(5)) + "월");
        int ws = WidgetData.weekStart(context);
        for (int k = 0; k < 7; k++) {
            int dow = (k + ws) % 7;
            v.setTextViewText(HEADS[k], NAMES[dow]);
            v.setTextColor(HEADS[k], dow == 0 ? 0xffef4444 : dow == 6 ? 0xff3b82f6 : context.getColor(R.color.widget_muted));
        }
        v.setTextViewText(R.id.empty, WidgetData.token(context) == null ? context.getString(R.string.widget_not_connected) : "");

        Intent svc = new Intent(context, MonthWidgetService.class);
        svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        svc.putExtra("month", month);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        v.setRemoteAdapter(R.id.grid, svc);
        v.setEmptyView(R.id.grid, R.id.empty);

        v.setOnClickPendingIntent(R.id.btn_prev, shift(context, widgetId, -1));
        v.setOnClickPendingIntent(R.id.btn_font, Widgets.fontButton(context, MonthWidgetProvider.class, widgetId));
        v.setTextViewText(R.id.btn_color, Widgets.colorLabel(context, widgetId));
        v.setOnClickPendingIntent(R.id.btn_color, Widgets.colorButton(context, MonthWidgetProvider.class, widgetId));
        float scale = Widgets.scale(context, widgetId);
        Widgets.size(v, R.id.header_title, 16, scale);
        for (int h : HEADS) Widgets.size(v, h, 11, scale);
        v.setOnClickPendingIntent(R.id.btn_next, shift(context, widgetId, 1));
        // The month's name: back to this month.
        v.setOnClickPendingIntent(R.id.header_title, shift(context, widgetId, 0));
        Intent refresh = new Intent(context, MonthWidgetProvider.class).setAction(ACTION_REFRESH);
        v.setOnClickPendingIntent(R.id.btn_refresh,
                PendingIntent.getBroadcast(context, 21, refresh, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        v.setOnClickPendingIntent(R.id.empty, Widgets.openApp(context, 22));
        v.setPendingIntentTemplate(R.id.grid, Widgets.openTemplate(context, 23));
        return v;
    }
}
