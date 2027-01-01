package com.goaltodohabit.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/** Home-screen widget: today's todos and habits, refreshed every 30 minutes, on ↻ and when the app opens. */
public class TodayWidgetProvider extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.goaltodohabit.app.WIDGET_REFRESH";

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

    /** Redraws every widget and has the list fetched again. */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, TodayWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.list);
    }

    /** The header after a fetch (called by the list once it has the new data). */
    static void updateHeader(Context context, WidgetData.Today today) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, TodayWidgetProvider.class));
        if (ids == null) return;
        for (int id : ids) {
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_today);
            header(context, v, today);
            manager.partiallyUpdateAppWidget(id, v);
        }
    }

    private static void header(Context context, RemoteViews v, WidgetData.Today today) {
        boolean connected = WidgetData.token(context) != null;
        v.setTextViewText(R.id.header_title, today != null && !today.label.isEmpty() ? "오늘 · " + today.label : context.getString(R.string.widget_name));
        v.setTextViewText(R.id.header_count, today != null && today.total > 0 ? today.done + "/" + today.total : "");
        int total = today != null ? today.total : 0;
        v.setProgressBar(R.id.progress_bar, Math.max(1, total), today != null ? Math.min(today.done, total) : 0, false);
        v.setViewVisibility(R.id.progress_bar, total > 0 ? android.view.View.VISIBLE : android.view.View.GONE);
        String error = WidgetData.error(context);
        v.setTextViewText(R.id.empty,
                !connected ? context.getString(R.string.widget_not_connected)
                        : today == null && error != null ? context.getString(R.string.widget_failed) + " (" + error + ")"
                        : context.getString(R.string.widget_empty));
    }

    private static RemoteViews build(Context context, int widgetId) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_today);
        Widgets.applyBg(context, v);
        header(context, v, WidgetData.cached(context));

        Intent svc = new Intent(context, TodayWidgetService.class);
        svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        v.setRemoteAdapter(R.id.list, svc);
        v.setEmptyView(R.id.list, R.id.empty);

        int immutable = Widgets.immutable();

        Intent refresh = new Intent(context, TodayWidgetProvider.class).setAction(ACTION_REFRESH);
        v.setOnClickPendingIntent(R.id.btn_refresh,
                PendingIntent.getBroadcast(context, 1, refresh, PendingIntent.FLAG_UPDATE_CURRENT | immutable));
        v.setOnClickPendingIntent(R.id.btn_font, Widgets.fontButton(context, TodayWidgetProvider.class, widgetId));
        float scale = Widgets.scale(context, widgetId);
        Widgets.size(v, R.id.header_title, 16, scale);
        Widgets.size(v, R.id.header_count, 13, scale);
        Widgets.size(v, R.id.empty, 13, scale);

        // The header and empty text open the app; a row opens it too (filled in per row).
        Intent open = new Intent(context, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent openApp = PendingIntent.getActivity(context, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | immutable);
        v.setOnClickPendingIntent(R.id.header_title, openApp);
        v.setOnClickPendingIntent(R.id.empty, openApp);
        v.setPendingIntentTemplate(R.id.list, Widgets.clickTemplate(context, 3));
        return v;
    }
}
