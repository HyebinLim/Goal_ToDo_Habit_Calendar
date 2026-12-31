package com.goaltodohabit.app;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** The week widget's rows: a line per day, then that day's items. */
public class WeekWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(), intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 0));
    }

    static final class Row {
        boolean day;
        String id, checkDay, date, label, title, time;
        boolean red, done, failed;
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
            String body = WidgetData.fetch(context, "/week", "cache_week");
            List<Row> out = new ArrayList<>();
            boolean parsed = false;
            if (body != null) {
                try {
                    JSONArray days = new JSONObject(body).getJSONArray("days");
                    for (int i = 0; i < days.length(); i++) {
                        JSONObject d = days.getJSONObject(i);
                        JSONArray items = d.optJSONArray("items");
                        if (items == null || items.length() == 0) continue;
                        Row h = new Row();
                        h.day = true;
                        h.date = d.optString("date");
                        h.label = d.optString("label");
                        h.red = d.optBoolean("red");
                        out.add(h);
                        for (int k = 0; k < items.length(); k++) {
                            JSONObject it = items.getJSONObject(k);
                            Row r = new Row();
                            r.date = h.date;
                            r.id = it.optString("id", "");
                            r.checkDay = it.optString("day", h.date);
                            r.title = it.optString("title");
                            r.time = it.optString("time");
                            r.done = it.optBoolean("done");
                            r.failed = it.optBoolean("failed");
                            try {
                                r.color = android.graphics.Color.parseColor(it.optString("color", "#6366f1"));
                            } catch (IllegalArgumentException e) {
                                r.color = 0xff6366f1;
                            }
                            out.add(r);
                        }
                    }
                    parsed = true;
                } catch (Exception ignored) {
                    // a bad copy shows as empty
                }
            }
            rows = out;
            WeekWidgetProvider.updateEmpty(context, !parsed && WidgetData.token(context) != null);
        }

        @Override public void onDestroy() { rows.clear(); }

        @Override public int getCount() { return rows.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position >= rows.size()) return new RemoteViews(context.getPackageName(), R.layout.widget_item);
            Row r = rows.get(position);
            if (r.day) {
                RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_week_day);
                v.setTextViewText(R.id.day_label, r.label);
                v.setTextColor(R.id.day_label, r.red ? 0xffef4444 : context.getColor(R.color.widget_accent));
                v.setOnClickFillInIntent(R.id.day_label, Widgets.openFill(r.date));
                Widgets.size(v, R.id.day_label, 14, Widgets.scale(context, widgetId));
                return v;
            }
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_item);
            boolean handled = r.done || r.failed;
            v.setTextViewText(R.id.dot, r.done ? "●" : r.failed ? "✕" : "○");
            v.setTextColor(R.id.dot, r.color);
            v.setTextViewText(R.id.time, r.time);
            Widgets.bindTitle(context, v, r.title, handled);
            Widgets.sizeRow(v, Widgets.scale(context, widgetId));
            v.setTextViewText(R.id.progress, "");
            v.setOnClickFillInIntent(R.id.item, Widgets.openFill(r.date));
            if (!r.id.isEmpty()) v.setOnClickFillInIntent(R.id.dot, Widgets.toggleFill(r.id, r.checkDay));
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
