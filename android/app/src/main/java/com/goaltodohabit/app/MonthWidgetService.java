package com.goaltodohabit.app;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * The month widget's 42 day cells (the date and up to three dots; a tap picks the day), or with
 * "weeks" the week numbers beside them (W1…), one a row at the cells' height.
 */
public class MonthWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(), intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 0),
                intent.getBooleanExtra("weeks", false));
    }

    static final class Cell {
        String date;
        int day;
        boolean inMonth, today, red;
        final List<Integer> dots = new ArrayList<>();
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private final int widgetId;
        private List<Cell> cells = new ArrayList<>();
        private String picked = "";
        /** The week number of the first row shown (folded: the picked day's row). */
        private int firstWeek = 1;
        private int cellDp = 24;
        private int layout = R.layout.widget_mcell_24;

        private final boolean weeks;

        Factory(Context context, int widgetId, boolean weeks) {
            this.context = context;
            this.widgetId = widgetId;
            this.weeks = weeks;
        }

        /** Cell layouts by height (dp); the tallest that fits six rows is used. */
        private static final int[] HEIGHTS = {14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80};
        private static final int[] LAYOUTS = {
            R.layout.widget_mcell_14,
            R.layout.widget_mcell_16,
            R.layout.widget_mcell_18,
            R.layout.widget_mcell_20,
            R.layout.widget_mcell_22,
            R.layout.widget_mcell_24,
            R.layout.widget_mcell_26,
            R.layout.widget_mcell_28,
            R.layout.widget_mcell_30,
            R.layout.widget_mcell_32,
            R.layout.widget_mcell_34,
            R.layout.widget_mcell_36,
            R.layout.widget_mcell_38,
            R.layout.widget_mcell_40,
            R.layout.widget_mcell_42,
            R.layout.widget_mcell_44,
            R.layout.widget_mcell_46,
            R.layout.widget_mcell_48,
            R.layout.widget_mcell_50,
            R.layout.widget_mcell_52,
            R.layout.widget_mcell_54,
            R.layout.widget_mcell_56,
            R.layout.widget_mcell_58,
            R.layout.widget_mcell_60,
            R.layout.widget_mcell_62,
            R.layout.widget_mcell_64,
            R.layout.widget_mcell_66,
            R.layout.widget_mcell_68,
            R.layout.widget_mcell_70,
            R.layout.widget_mcell_72,
            R.layout.widget_mcell_74,
            R.layout.widget_mcell_76,
            R.layout.widget_mcell_78,
            R.layout.widget_mcell_80
        };

        /** Six rows share the calendar's part (1 of 2.5) under the header and the weekday names. */
        private int pickLayout() {
            android.os.Bundle o = android.appwidget.AppWidgetManager.getInstance(context).getAppWidgetOptions(widgetId);
            int h = o == null ? 0 : o.getInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
            int cell = h <= 0 ? 24 : (int) ((h - 24 - 32 - 6 - 14 - 5) / 2.5f) / 6;
            int pick = 0;
            for (int k = 0; k < HEIGHTS.length; k++) if (HEIGHTS[k] <= cell) pick = k;
            cellDp = HEIGHTS[pick];
            return LAYOUTS[pick];
        }

        @Override public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            // Picking a day redraws the grid: the month fetched a minute ago is still good for that.
            String body = WidgetData.fetchShared(context, MonthWidgetProvider.path(context, widgetId), MonthWidgetProvider.cacheKey(context, widgetId), 60000);
            if (body != null && Widgets.colorPref(context, widgetId) == null) Widgets.sawColor(context, body);
            List<Cell> out = new ArrayList<>();
            if (body != null) {
                try {
                    JSONArray days = new JSONObject(body).getJSONArray("days");
                    for (int i = 0; i < days.length(); i++) {
                        JSONObject d = days.getJSONObject(i);
                        Cell c = new Cell();
                        c.date = d.optString("date");
                        c.day = d.optInt("day");
                        c.inMonth = d.optBoolean("inMonth");
                        c.today = d.optBoolean("today");
                        c.red = d.optBoolean("red") || !d.optString("holiday").isEmpty();
                        JSONArray ds = d.optJSONArray("dots");
                        for (int k = 0; ds != null && k < ds.length(); k++) c.dots.add(Widgets.parseColor(ds.getString(k), 0xff6366f1));
                        out.add(c);
                    }
                } catch (Exception ignored) {
                    // a bad copy shows as empty
                }
            }
            picked = MonthWidgetProvider.dayOf(context, widgetId);
            layout = pickLayout();
            if (MonthWidgetProvider.folded(context, widgetId)) {
                // Folded: only the picked day's row, at a fixed height.
                int at = 0;
                for (int i = 0; i < out.size(); i++) if (out.get(i).date.equals(picked)) at = i / 7 * 7;
                out = at + 7 <= out.size() ? new ArrayList<>(out.subList(at, at + 7)) : out;
                firstWeek = at / 7 + 1;
                cellDp = 32;
                layout = R.layout.widget_mcell_32;
            }
            if (!MonthWidgetProvider.folded(context, widgetId)) firstWeek = 1;
            cells = out;
        }

        @Override public void onDestroy() { cells.clear(); }

        @Override public int getCount() { return weeks ? cells.size() / 7 : cells.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews v = new RemoteViews(context.getPackageName(), layout);
            float scale0 = Widgets.scale(context, widgetId);
            if (weeks) {
                // The week of the month.
                v.setViewVisibility(R.id.day, android.view.View.GONE);
                v.setViewVisibility(R.id.dots, android.view.View.GONE);
                v.setViewVisibility(R.id.wk, android.view.View.VISIBLE);
                v.setTextViewText(R.id.wk, "W" + (firstWeek + position));
                v.setTextViewTextSize(R.id.wk, android.util.TypedValue.COMPLEX_UNIT_SP, 10 * scale0);
                return v;
            }
            if (position >= cells.size()) return v;
            Cell c = cells.get(position);
            int weekday = (position % 7 + WidgetData.weekStart(context)) % 7;
            int color = c.red ? 0xffef4444 : weekday == 6 ? 0xff3b82f6 : context.getColor(R.color.widget_fg);
            v.setTextViewText(R.id.day, String.valueOf(c.day));
            v.setTextColor(R.id.day, c.today ? 0xffffffff : c.inMonth ? color : (color & 0x00ffffff) | 0x55000000);
            v.setInt(R.id.day, "setBackgroundResource", c.today ? R.drawable.widget_today_bg
                    : c.date.equals(picked) ? R.drawable.widget_sel_ring : 0);
            v.setTextViewText(R.id.dots, c.dots.isEmpty() ? " " : Widgets.dots(c.dots));
            float scale = Widgets.scale(context, widgetId);
            // 14sp, as far as the cell's box allows.
            float box = Math.max(14, Math.min(cellDp - 8, 30));
            v.setTextViewTextSize(R.id.day, android.util.TypedValue.COMPLEX_UNIT_DIP, Math.min(14f * scale, box * 0.72f));
            v.setOnClickFillInIntent(R.id.cell, new Intent().putExtra("date", c.date));
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return HEIGHTS.length; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
