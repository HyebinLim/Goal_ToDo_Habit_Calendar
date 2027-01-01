package com.goaltodohabit.app;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** The month widget's 다가오는 일정: a date chip, then that day's open items with their times. */
public class UpcomingWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(), intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 0));
    }

    static final class Row {
        boolean head;
        String date, text, time;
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
            String body = WidgetData.fetchShared(context, MonthWidgetProvider.path(context, widgetId), MonthWidgetProvider.cacheKey(context, widgetId));
            List<Row> out = new ArrayList<>();
            if (body != null) {
                try {
                    JSONArray up = new JSONObject(body).optJSONArray("upcoming");
                    String last = null;
                    for (int i = 0; up != null && i < up.length(); i++) {
                        JSONObject u = up.getJSONObject(i);
                        String date = u.optString("date");
                        if (!date.equals(last)) {
                            Row h = new Row();
                            h.head = true;
                            h.date = date;
                            h.text = u.optString("head");
                            out.add(h);
                            last = date;
                        }
                        Row r = new Row();
                        r.date = date;
                        r.text = u.optString("title");
                        r.time = u.optString("time");
                        r.color = Widgets.parseColor(u.optString("color"), 0xff6366f1);
                        out.add(r);
                    }
                } catch (Exception ignored) {
                    // a bad copy shows as empty
                }
            }
            rows = out;
        }

        @Override public void onDestroy() { rows.clear(); }

        @Override public int getCount() { return rows.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position >= rows.size()) return new RemoteViews(context.getPackageName(), R.layout.widget_up_item);
            Row r = rows.get(position);
            float scale = Widgets.scale(context, widgetId);
            if (r.head) {
                RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_up_head);
                v.setTextViewText(R.id.head, r.text);
                Widgets.size(v, R.id.head, 10, scale);
                v.setOnClickFillInIntent(R.id.item, Widgets.openDay(r.date));
                return v;
            }
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_up_item);
            v.setInt(R.id.bar, "setBackgroundColor", r.color);
            v.setTextViewText(R.id.title, r.text);
            v.setTextViewText(R.id.time, r.time);
            Widgets.size(v, R.id.title, 13, scale);
            Widgets.size(v, R.id.time, 11, scale);
            v.setOnClickFillInIntent(R.id.item, Widgets.openDay(r.date));
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
