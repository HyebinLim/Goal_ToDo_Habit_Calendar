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
        String week = intent.getStringExtra("week");
        int id = intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 0);
        return new Factory(getApplicationContext(), month, week, id);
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
        /** The one-week calendar: the week's first day (null for the month calendar). */
        private final String week;
        private final int widgetId;
        private List<Cell> cells = new ArrayList<>();
        private int cellHeight = 40;

        Factory(Context context, String month, String week, int widgetId) {
            this.context = context;
            this.month = month;
            this.week = week;
            this.widgetId = widgetId;
        }

        /** Cell layouts by height (dp), every 4dp; the tallest that fits is used. */
        private static final int[] HEIGHTS = {36, 40, 44, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144, 148, 152, 156, 160, 164, 168, 172, 176, 180, 184, 188, 192, 196, 200, 204, 208, 212, 216, 220, 224, 228, 232, 236, 240, 248, 256, 264, 272, 280, 288, 296, 304, 312, 320, 328, 336, 344, 352, 360, 368, 376, 384, 392, 400, 408, 416, 424, 432, 440, 448, 456, 464, 472, 480};
        private static final int[] LAYOUTS = {
            R.layout.widget_month_cell_36,
            R.layout.widget_month_cell_40,
            R.layout.widget_month_cell_44,
            R.layout.widget_month_cell_48,
            R.layout.widget_month_cell_52,
            R.layout.widget_month_cell_56,
            R.layout.widget_month_cell_60,
            R.layout.widget_month_cell_64,
            R.layout.widget_month_cell_68,
            R.layout.widget_month_cell_72,
            R.layout.widget_month_cell_76,
            R.layout.widget_month_cell_80,
            R.layout.widget_month_cell_84,
            R.layout.widget_month_cell_88,
            R.layout.widget_month_cell_92,
            R.layout.widget_month_cell_96,
            R.layout.widget_month_cell_100,
            R.layout.widget_month_cell_104,
            R.layout.widget_month_cell_108,
            R.layout.widget_month_cell_112,
            R.layout.widget_month_cell_116,
            R.layout.widget_month_cell_120,
            R.layout.widget_month_cell_124,
            R.layout.widget_month_cell_128,
            R.layout.widget_month_cell_132,
            R.layout.widget_month_cell_136,
            R.layout.widget_month_cell_140,
            R.layout.widget_month_cell_144,
            R.layout.widget_month_cell_148,
            R.layout.widget_month_cell_152,
            R.layout.widget_month_cell_156,
            R.layout.widget_month_cell_160,
            R.layout.widget_month_cell_164,
            R.layout.widget_month_cell_168,
            R.layout.widget_month_cell_172,
            R.layout.widget_month_cell_176,
            R.layout.widget_month_cell_180,
            R.layout.widget_month_cell_184,
            R.layout.widget_month_cell_188,
            R.layout.widget_month_cell_192,
            R.layout.widget_month_cell_196,
            R.layout.widget_month_cell_200,
            R.layout.widget_month_cell_204,
            R.layout.widget_month_cell_208,
            R.layout.widget_month_cell_212,
            R.layout.widget_month_cell_216,
            R.layout.widget_month_cell_220,
            R.layout.widget_month_cell_224,
            R.layout.widget_month_cell_228,
            R.layout.widget_month_cell_232,
            R.layout.widget_month_cell_236,
            R.layout.widget_month_cell_240,
            R.layout.widget_month_cell_248,
            R.layout.widget_month_cell_256,
            R.layout.widget_month_cell_264,
            R.layout.widget_month_cell_272,
            R.layout.widget_month_cell_280,
            R.layout.widget_month_cell_288,
            R.layout.widget_month_cell_296,
            R.layout.widget_month_cell_304,
            R.layout.widget_month_cell_312,
            R.layout.widget_month_cell_320,
            R.layout.widget_month_cell_328,
            R.layout.widget_month_cell_336,
            R.layout.widget_month_cell_344,
            R.layout.widget_month_cell_352,
            R.layout.widget_month_cell_360,
            R.layout.widget_month_cell_368,
            R.layout.widget_month_cell_376,
            R.layout.widget_month_cell_384,
            R.layout.widget_month_cell_392,
            R.layout.widget_month_cell_400,
            R.layout.widget_month_cell_408,
            R.layout.widget_month_cell_416,
            R.layout.widget_month_cell_424,
            R.layout.widget_month_cell_432,
            R.layout.widget_month_cell_440,
            R.layout.widget_month_cell_448,
            R.layout.widget_month_cell_456,
            R.layout.widget_month_cell_464,
            R.layout.widget_month_cell_472,
            R.layout.widget_month_cell_480,
        };

        private int layout() {
            int pick = 0;
            for (int k = 0; k < HEIGHTS.length; k++) if (HEIGHTS[k] <= cellHeight) pick = k;
            return LAYOUTS[pick];
        }

        /** A cell's width in px: the widget's width (portrait) over 7 columns. */
        private int cellWidthPx() {
            android.os.Bundle o = android.appwidget.AppWidgetManager.getInstance(context).getAppWidgetOptions(widgetId);
            int w = o == null ? 0 : o.getInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
            if (w <= 0) w = 300;
            float d = context.getResources().getDisplayMetrics().density;
            return (int) (((w - 20) / 7f - 3) * d);
        }

        /** Six rows share the widget's height under the month and weekday lines. */
        private int cellHeightDp() {
            android.os.Bundle o = android.appwidget.AppWidgetManager.getInstance(context).getAppWidgetOptions(widgetId);
            int h = o == null ? 0 : o.getInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
            if (h <= 0) return 40;
            return Math.max(36, (h - 66) / (week != null ? 1 : 6));
        }

        @Override public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            String body = week != null
                    ? WidgetData.fetch(context, "/month?week=" + week + "&weekStart=" + WidgetData.weekStart(context), "cache_week_" + week)
                    : WidgetData.fetch(context, "/month?month=" + month + "&weekStart=" + WidgetData.weekStart(context)
                            + Widgets.colorParam(context, widgetId), "cache_month_" + month + Widgets.colorParam(context, widgetId));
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
            // One line per title, cut to the cell's width, as many lines as the cell's height holds.
            android.text.TextPaint paint = new android.text.TextPaint();
            paint.setTextSize(android.util.TypedValue.applyDimension(android.util.TypedValue.COMPLEX_UNIT_SP, 9 * scale,
                    context.getResources().getDisplayMetrics()));
            float d = context.getResources().getDisplayMetrics().density;
            int fit = Math.max(1, (int) (((cellHeight - 24) * d) / paint.getFontSpacing()));
            int width = cellWidthPx();
            android.text.SpannableStringBuilder sb = new android.text.SpannableStringBuilder();
            int n = c.titles.size();
            int shown = n > fit ? fit - 1 : n;
            for (int k = 0; k < shown; k++) {
                if (sb.length() > 0) sb.append("\n");
                int start = sb.length();
                sb.append(android.text.TextUtils.ellipsize(c.titles.get(k), paint, width, android.text.TextUtils.TruncateAt.END));
                int end = sb.length();
                int tint = c.colors.get(k);
                if (c.dones.get(k)) {
                    sb.setSpan(new android.text.style.StrikethroughSpan(), start, end, 0);
                    sb.setSpan(new android.text.style.ForegroundColorSpan(context.getColor(R.color.widget_muted)), start, end, 0);
                } else {
                    sb.setSpan(new android.text.style.BackgroundColorSpan((tint & 0x00ffffff) | 0x40000000), start, end, 0);
                    sb.setSpan(new android.text.style.ForegroundColorSpan(tint), start, end, 0);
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
