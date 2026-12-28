package com.goaltodohabit.app;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** The month widget's 42 day cells. */
public class MonthWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        String month = intent.getStringExtra("month");
        return new Factory(getApplicationContext(), month);
    }

    static final class Cell {
        String date;
        int day, total, handled;
        boolean inMonth, today, holiday;
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private final String month;
        private List<Cell> cells = new ArrayList<>();

        Factory(Context context, String month) {
            this.context = context;
            this.month = month;
        }

        @Override public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            String body = WidgetData.fetch(context, "/month?month=" + month + "&weekStart=" + WidgetData.weekStart(context),
                    "cache_month_" + month);
            List<Cell> out = new ArrayList<>();
            if (body != null) {
                try {
                    JSONArray days = new JSONObject(body).getJSONArray("days");
                    for (int i = 0; i < days.length(); i++) {
                        JSONObject d = days.getJSONObject(i);
                        Cell c = new Cell();
                        c.date = d.optString("date");
                        c.day = d.optInt("day");
                        c.total = d.optInt("total");
                        c.handled = d.optInt("handled");
                        c.inMonth = d.optBoolean("inMonth");
                        c.today = d.optBoolean("today");
                        c.holiday = !d.optString("holiday").isEmpty();
                        out.add(c);
                    }
                } catch (Exception ignored) {
                    // a bad copy shows as empty
                }
            }
            cells = out;
        }

        @Override public void onDestroy() { cells.clear(); }

        @Override public int getCount() { return cells.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_month_cell);
            if (position >= cells.size()) return v;
            Cell c = cells.get(position);
            int dow = position % 7;
            int weekday = (dow + WidgetData.weekStart(context)) % 7;
            v.setTextViewText(R.id.day, String.valueOf(c.day));
            int color = c.holiday || weekday == 0 ? 0xffef4444 : weekday == 6 ? 0xff3b82f6 : context.getColor(R.color.widget_fg);
            v.setTextColor(R.id.day, c.inMonth ? color : (color & 0x00ffffff) | 0x55000000);
            v.setInt(R.id.day, "setBackgroundResource", c.today ? R.drawable.widget_today_bg : 0);
            if (c.today) v.setTextColor(R.id.day, 0xffffffff);
            // A dot per item, up to 3 (a plus after that); handled ones fill in.
            StringBuilder dots = new StringBuilder();
            int shown = Math.min(c.total, 3);
            for (int k = 0; k < shown; k++) dots.append(k < c.handled ? "●" : "○");
            if (c.total > 3) dots.append("+");
            v.setTextViewText(R.id.dots, dots.toString());
            v.setTextColor(R.id.dots, context.getColor(R.color.widget_accent));
            v.setOnClickFillInIntent(R.id.cell, Widgets.openDay(c.date));
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
