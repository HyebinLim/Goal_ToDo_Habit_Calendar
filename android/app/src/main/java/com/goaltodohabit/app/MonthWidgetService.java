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
        int id = intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 0);
        return new Factory(getApplicationContext(), month, id);
    }

    static final class Cell {
        final List<String> titles = new ArrayList<>();
        final List<Boolean> dones = new ArrayList<>();
        final List<Integer> colors = new ArrayList<>();
        String date;
        int day, total, handled;
        boolean inMonth, today, holiday;
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private final String month;
        private final int widgetId;
        private List<Cell> cells = new ArrayList<>();
        private int cellHeight = 40;

        Factory(Context context, String month, int widgetId) {
            this.context = context;
            this.month = month;
            this.widgetId = widgetId;
        }

        /** Cell layouts by height (dp); the tallest that fits is used. */
        private static final int[] HEIGHTS = {40, 52, 64, 80, 100, 124, 150};
        private static final int[] LAYOUTS = {
            R.layout.widget_month_cell_40, R.layout.widget_month_cell_52, R.layout.widget_month_cell_64,
            R.layout.widget_month_cell_80, R.layout.widget_month_cell_100, R.layout.widget_month_cell_124,
            R.layout.widget_month_cell_150,
        };

        private int layout() {
            int pick = 0;
            for (int k = 0; k < HEIGHTS.length; k++) if (HEIGHTS[k] <= cellHeight) pick = k;
            return LAYOUTS[pick];
        }

        /** Six rows share the widget's height under the month and weekday lines. */
        private int cellHeightDp() {
            android.os.Bundle o = android.appwidget.AppWidgetManager.getInstance(context).getAppWidgetOptions(widgetId);
            int h = o == null ? 0 : o.getInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
            if (h <= 0) return 40;
            return Math.max(34, (h - 70) / 6);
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
                        JSONArray items = d.optJSONArray("items");
                        if (items != null) for (int k = 0; k < items.length(); k++) {
                            JSONObject it = items.getJSONObject(k);
                            c.titles.add(it.optString("title"));
                            c.dones.add(it.optBoolean("done"));
                            int color;
                            try {
                                color = android.graphics.Color.parseColor(it.optString("color", "#6366f1"));
                            } catch (IllegalArgumentException e) {
                                color = 0xff6366f1;
                            }
                            c.colors.add(color);
                        }
                        out.add(c);
                    }
                } catch (Exception ignored) {
                    // a bad copy shows as empty
                }
            }
            cells = out;
            int h = cellHeightDp();
            int pick = HEIGHTS[0];
            for (int k : HEIGHTS) if (k <= h) pick = k;
            cellHeight = pick;
        }

        @Override public void onDestroy() { cells.clear(); }

        @Override public int getCount() { return cells.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews v = new RemoteViews(context.getPackageName(), layout());
            if (position >= cells.size()) return v;
            Cell c = cells.get(position);
            int dow = position % 7;
            int weekday = (dow + WidgetData.weekStart(context)) % 7;
            v.setTextViewText(R.id.day, String.valueOf(c.day));
            int color = c.holiday || weekday == 0 ? 0xffef4444 : weekday == 6 ? 0xff3b82f6 : context.getColor(R.color.widget_fg);
            v.setTextColor(R.id.day, c.inMonth ? color : (color & 0x00ffffff) | 0x55000000);
            v.setInt(R.id.day, "setBackgroundResource", c.today ? R.drawable.widget_today_bg : 0);
            if (c.today) v.setTextColor(R.id.day, 0xffffffff);
            // As many titles as fit the cell, then how many more. Each open title sits on a
            // light wash of its goal's colour, like the app's calendar; done ones are struck and grey.
            float scale = Widgets.scale(context, widgetId);
            float lineDp = 9 * scale * 1.3f;
            int fit = Math.max(1, (int) ((cellHeight - 24) / lineDp));
            android.text.SpannableStringBuilder sb = new android.text.SpannableStringBuilder();
            int n = c.titles.size();
            int shown = n > fit ? fit - 1 : n;
            for (int k = 0; k < shown; k++) {
                if (sb.length() > 0) sb.append("\n");
                int start = sb.length();
                sb.append(c.titles.get(k));
                int end = sb.length();
                int color = c.colors.get(k);
                if (c.dones.get(k)) {
                    sb.setSpan(new android.text.style.StrikethroughSpan(), start, end, 0);
                    sb.setSpan(new android.text.style.ForegroundColorSpan(context.getColor(R.color.widget_muted)), start, end, 0);
                } else {
                    sb.setSpan(new android.text.style.BackgroundColorSpan((color & 0x00ffffff) | 0x40000000), start, end, 0);
                    sb.setSpan(new android.text.style.ForegroundColorSpan(color), start, end, 0);
                }
            }
            if (n > shown) {
                if (sb.length() > 0) sb.append("\n");
                int start = sb.length();
                sb.append("+").append(String.valueOf(n - shown));
                sb.setSpan(new android.text.style.ForegroundColorSpan(context.getColor(R.color.widget_muted)), start, sb.length(), 0);
            }
            v.setTextViewText(R.id.titles, sb);
            v.setInt(R.id.titles, "setMaxLines", fit);
            Widgets.size(v, R.id.titles, 9, scale);
            Widgets.size(v, R.id.day, 12, scale);
            if (!c.inMonth) v.setTextColor(R.id.titles, context.getColor(R.color.widget_muted));
            v.setOnClickFillInIntent(R.id.cell, Widgets.openDay(c.date));
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return HEIGHTS.length; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
