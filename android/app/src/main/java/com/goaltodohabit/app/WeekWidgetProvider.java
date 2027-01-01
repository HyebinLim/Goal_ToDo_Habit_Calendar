package com.goaltodohabit.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/** Home-screen widget: today and the next 6 days, each day's todos and habits. */
public class WeekWidgetProvider extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.goaltodohabit.app.WEEK_REFRESH";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.list);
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
            manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.list);
        }
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, WeekWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.list);
    }

    /** The empty-list text after a fetch. */
    static void updateEmpty(Context context, boolean failed) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, WeekWidgetProvider.class));
        if (ids == null) return;
        for (int id : ids) {
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_week);
            v.setTextViewText(R.id.empty, emptyText(context, failed));
            manager.partiallyUpdateAppWidget(id, v);
        }
    }

    private static String emptyText(Context context, boolean failed) {
        if (WidgetData.token(context) == null) return context.getString(R.string.widget_not_connected);
        if (failed) {
            String e = WidgetData.prefs(context).getString("error_cache_week", null);
            return context.getString(R.string.widget_failed) + (e != null ? " (" + e + ")" : "");
        }
        return context.getString(R.string.widget_week_empty);
    }

    private static RemoteViews build(Context context, int widgetId) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_week);
        Widgets.applyBg(context, v);
        v.setTextViewText(R.id.empty, emptyText(context, false));
        Intent svc = new Intent(context, WeekWidgetService.class);
        svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        v.setRemoteAdapter(R.id.list, svc);
        v.setEmptyView(R.id.list, R.id.empty);

        Intent refresh = new Intent(context, WeekWidgetProvider.class).setAction(ACTION_REFRESH);
        v.setOnClickPendingIntent(R.id.btn_refresh,
                PendingIntent.getBroadcast(context, 11, refresh, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        v.setOnClickPendingIntent(R.id.header_title, Widgets.openApp(context, 12));
        v.setOnClickPendingIntent(R.id.btn_font, Widgets.fontButton(context, WeekWidgetProvider.class, widgetId));
        float scale = Widgets.scale(context, widgetId);
        Widgets.size(v, R.id.header_title, 16, scale);
        Widgets.size(v, R.id.empty, 13, scale);
        v.setOnClickPendingIntent(R.id.empty, Widgets.openApp(context, 12));
        v.setPendingIntentTemplate(R.id.list, Widgets.clickTemplate(context, 13));
        return v;
    }
}
