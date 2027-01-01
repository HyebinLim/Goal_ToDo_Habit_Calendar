package com.goaltodohabit.app;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** The 오늘 widget's rows: the picked day's todos and habits. */
public class TodayWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(), intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 0));
    }

    static final class Row {
        String id, date, title, sub;
        boolean done, failed;
        int color;
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private final int widgetId;
        private List<Row> rows = new ArrayList<>();

        Factory(Context context, int widgetId) {
            this.context = context;
            this.widgetId = widgetId;
        }

        @Override public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            // Off the main thread: the network is fine here.
            String body = WidgetData.fetch(context, TodayWidgetProvider.path(context, widgetId), TodayWidgetProvider.cacheKey(widgetId));
            List<Row> out = new ArrayList<>();
            if (body != null) {
                try {
                    JSONObject o = new JSONObject(body);
                    JSONArray items = o.optJSONArray("items");
                    for (int i = 0; items != null && i < items.length(); i++) {
                        JSONObject it = items.getJSONObject(i);
                        Row r = new Row();
                        r.id = it.optString("id");
                        r.date = it.optString("date");
                        r.title = it.optString("title");
                        r.sub = it.optString("sub");
                        r.done = it.optBoolean("done");
                        r.failed = it.optBoolean("failed");
                        r.color = Widgets.parseColor(it.optString("color"), 0xff6366f1);
                        out.add(r);
                    }
                    // What is still to do today: reminders for anything else leave the notification shade.
                    WidgetData.Today t = new WidgetData.Today();
                    t.date = o.optString("today");
                    JSONArray pend = o.optJSONArray("pending");
                    if (pend != null) {
                        t.pending = new java.util.HashSet<>();
                        for (int i = 0; i < pend.length(); i++) t.pending.add(pend.getString(i));
                        NotificationSweep.run(context, t);
                    }
                } catch (Exception ignored) {
                    // a bad copy shows as empty
                }
            }
            rows = out;
            TodayWidgetProvider.updateStrip(context, widgetId);
        }

        @Override public void onDestroy() { rows.clear(); }

        @Override public int getCount() { return rows.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_agenda_item);
            if (position >= rows.size()) return v;
            Row r = rows.get(position);
            boolean handled = r.done || r.failed;
            float scale = Widgets.scale(context, widgetId);
            v.setTextViewText(R.id.dot, r.done ? "●" : r.failed ? "✕" : "○");
            v.setTextColor(R.id.dot, r.color);
            Widgets.bindTitle(context, v, r.title, handled);
            v.setTextViewText(R.id.sub, r.sub);
            v.setViewVisibility(R.id.sub, r.sub.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
            Widgets.size(v, R.id.dot, 20, scale);
            Widgets.size(v, R.id.title, 15, scale);
            Widgets.size(v, R.id.sub, 12, scale);
            v.setOnClickFillInIntent(R.id.item, Widgets.openFill(r.date));
            if (!r.id.isEmpty() && !r.date.isEmpty()) v.setOnClickFillInIntent(R.id.dot, Widgets.toggleFill(r.id, r.date));
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
