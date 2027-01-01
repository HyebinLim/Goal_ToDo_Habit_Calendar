package com.goaltodohabit.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Bundle;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.TextUtils;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;

/**
 * Home-screen widget: one week as in the app's week calendar, hours down the side and each
 * timed item a block over its hours, drawn into a picture (a widget can't place views freely).
 * ‹ › change the week; a tap on a day opens it in the app.
 */
public class WeekCalendarWidgetProvider extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.goaltodohabit.app.WEEKCAL_REFRESH";
    static final String ACTION_SHIFT = "com.goaltodohabit.app.WEEKCAL_SHIFT";
    private static final int[] COLS = {R.id.col0, R.id.col1, R.id.col2, R.id.col3, R.id.col4, R.id.col5, R.id.col6};
    private static final String[] NAMES = {"일", "월", "화", "수", "목", "금", "토"};

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        renderAsync(context, ids);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        renderAsync(context, new int[] {id});
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
        if (ACTION_REFRESH.equals(action)) refreshAll(context);
        else if (ACTION_SHIFT.equals(action) && id >= 0) {
            int by = intent.getIntExtra("by", 0);
            String key = "weekcal_offset_" + id;
            int offset = by == 0 ? 0 : WidgetData.prefs(context).getInt(key, 0) + by;
            WidgetData.prefs(context).edit().putInt(key, offset).apply();
            renderAsync(context, new int[] {id});
        } else if (Widgets.ACTION_FONT.equals(action) && id >= 0) {
            Widgets.nextScale(context, id);
            renderAsync(context, new int[] {id});
        } else if (Widgets.ACTION_COLOR.equals(action) && id >= 0) {
            Widgets.nextColor(context, id);
            renderAsync(context, new int[] {id});
        } else if (Widgets.ACTION_KIND.equals(action) && id >= 0) {
            Widgets.nextKind(context, id);
            renderAsync(context, new int[] {id});
        }
    }

    static void refreshAll(Context context) {
        int[] ids = AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, WeekCalendarWidgetProvider.class));
        if (ids != null && ids.length > 0) renderAsync(context, ids);
    }

    /** Draws off the main thread (it fetches the week first). */
    private static void renderAsync(Context context, int[] ids) {
        final Context app = context.getApplicationContext();
        new Thread(() -> {
            AppWidgetManager manager = AppWidgetManager.getInstance(app);
            for (int id : ids) {
                try {
                    manager.updateAppWidget(id, build(app, manager, id));
                } catch (Exception ignored) {
                    // try again on the next refresh
                }
            }
        }).start();
    }

    /** The week the widget shows: this week moved by its ‹ › offset. */
    static Calendar weekOf(Context context, int widgetId) {
        Calendar c = Calendar.getInstance();
        int ws = WidgetData.weekStart(context);
        int back = (c.get(Calendar.DAY_OF_WEEK) - 1 - ws + 7) % 7;
        c.add(Calendar.DAY_OF_MONTH, -back);
        c.add(Calendar.DAY_OF_MONTH, 7 * WidgetData.prefs(context).getInt("weekcal_offset_" + widgetId, 0));
        return c;
    }

    private static String key(Calendar c) {
        return String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    private static PendingIntent shift(Context context, int widgetId, int by) {
        Intent i = new Intent(context, WeekCalendarWidgetProvider.class).setAction(ACTION_SHIFT)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId).putExtra("by", by);
        return PendingIntent.getBroadcast(context, 5000 + widgetId * 4 + by + 1, i, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable());
    }

    private static RemoteViews build(Context context, AppWidgetManager manager, int widgetId) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_weekcal);
        Widgets.applyBg(context, v, widgetId);
        Calendar start = weekOf(context, widgetId);
        String week = key(start);
        Calendar end = (Calendar) start.clone();
        end.add(Calendar.DAY_OF_MONTH, 6);
        float scale = Widgets.scale(context, widgetId);
        Intent refresh = new Intent(context, WeekCalendarWidgetProvider.class).setAction(ACTION_REFRESH);
        Widgets.bindHeader(context, v, WeekCalendarWidgetProvider.class, widgetId,
                (start.get(Calendar.MONTH) + 1) + "/" + start.get(Calendar.DAY_OF_MONTH) + " – " + (end.get(Calendar.MONTH) + 1) + "/" + end.get(Calendar.DAY_OF_MONTH),
                shift(context, widgetId, -1), shift(context, widgetId, 1), shift(context, widgetId, 0),
                PendingIntent.getBroadcast(context, 31, refresh, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        for (int k = 0; k < 7; k++) {
            Calendar d = (Calendar) start.clone();
            d.add(Calendar.DAY_OF_MONTH, k);
            Intent open = new Intent(context, MainActivity.class).setAction(Intent.ACTION_VIEW)
                    .setData(Widgets.openDay(key(d)).getData()).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            v.setOnClickPendingIntent(COLS[k],
                    PendingIntent.getActivity(context, 6000 + widgetId * 8 + k, open, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        }

        if (WidgetData.token(context) == null) {
            v.setViewVisibility(R.id.empty, View.VISIBLE);
            v.setTextViewText(R.id.empty, context.getString(R.string.widget_not_connected));
            v.setOnClickPendingIntent(R.id.empty, Widgets.connect(context, 32));
            return v;
        }
        String color = Widgets.colorParam(context, widgetId) + Widgets.kindParam(context, widgetId);
        String body = WidgetData.fetch(context, "/timeline?week=" + week + "&weekStart=" + WidgetData.weekStart(context) + color,
                "cache_tl_" + week + color);
        if (body != null && Widgets.colorPref(context, widgetId) == null) Widgets.sawColor(context, body);
        v.setViewVisibility(R.id.btn_color, android.view.View.GONE);
        v.setTextViewText(R.id.btn_kind, Widgets.kindLabel(context, widgetId));
        Bundle o = manager.getAppWidgetOptions(widgetId);
        int wDp = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int hDp = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        if (wDp <= 0) wDp = 300;
        if (hDp <= 0) hDp = 300;
        Bitmap bmp = draw(context, body, wDp - 24, hDp - 24 - 34, scale, false, null);
        if (bmp == null) {
            v.setViewVisibility(R.id.empty, View.VISIBLE);
            String e = WidgetData.prefs(context).getString("error_cache_tl_" + week + color, null);
            v.setTextViewText(R.id.empty, context.getString(R.string.widget_failed) + (e != null ? " (" + e + ")" : ""));
        } else {
            v.setViewVisibility(R.id.empty, View.GONE);
            v.setImageViewBitmap(R.id.timeline, bmp);
        }
        return v;
    }

    private static final class Block {
        String title;
        int start, end, color, level;
        float left, width;
        boolean done;
    }

    private static final class Bar {
        String title;
        int color;
        boolean done, first;
    }

    /**
     * The week, drawn: weekdays (and dates) on top, all-day bars, then the hours with each day's
     * blocks. The hours run from the week's earliest block to its latest (at least 4 hours).
     * compact (under the month widget): weekdays only, no bars, the selected day's column tinted.
     */
    static Bitmap draw(Context c, String body, int wDp, int hDp, float scale, boolean compact, String selected) {
        if (body == null) return null;
        List<List<Block>> days = new ArrayList<>();
        List<List<Bar>> bars = new ArrayList<>();
        int[] dayNum = new int[7];
        int[] dow = new int[7];
        boolean[] today = new boolean[7];
        boolean[] holiday = new boolean[7];
        boolean[] nowHere = new boolean[7];
        boolean[] sel = new boolean[7];
        int[] untimed = new int[7];
        int now, from, to;
        try {
            JSONObject root = new JSONObject(body);
            now = root.optInt("now", -1);
            from = root.optInt("from", 5 * 60);
            to = root.optInt("to", 26 * 60);
            JSONArray arr = root.getJSONArray("days");
            for (int k = 0; k < 7 && k < arr.length(); k++) {
                JSONObject d = arr.getJSONObject(k);
                dayNum[k] = d.optInt("day");
                dow[k] = d.optInt("dow");
                today[k] = d.optBoolean("today");
                nowHere[k] = d.optBoolean("nowHere", today[k]);
                sel[k] = selected != null && selected.equals(d.optString("date"));
                untimed[k] = d.optInt("untimed");
                holiday[k] = !d.optString("holiday").isEmpty();
                List<Block> list = new ArrayList<>();
                JSONArray bl = d.optJSONArray("blocks");
                if (bl != null) for (int i = 0; i < bl.length(); i++) {
                    JSONObject b = bl.getJSONObject(i);
                    Block x = new Block();
                    x.title = b.optString("title");
                    x.start = b.optInt("start");
                    x.end = Math.max(x.start + 15, b.optInt("end"));
                    x.color = parse(b.optString("color"));
                    x.done = b.optBoolean("done");
                    list.add(x);
                }
                days.add(list);
                List<Bar> bs = new ArrayList<>();
                JSONArray ad = d.optJSONArray("allDay");
                if (ad != null) for (int i = 0; i < ad.length(); i++) {
                    JSONObject b = ad.getJSONObject(i);
                    Bar x = new Bar();
                    x.title = b.optString("title");
                    x.color = parse(b.optString("color"));
                    x.done = b.optBoolean("done");
                    x.first = b.optBoolean("start") || k == 0;
                    bs.add(x);
                }
                bars.add(bs);
            }
        } catch (Exception e) {
            return null;
        }
        while (days.size() < 7) {
            days.add(new ArrayList<>());
            bars.add(new ArrayList<>());
        }
        // Only the hours the week's blocks use: whole hours, at least 4 of them.
        int minS = Integer.MAX_VALUE, maxE = Integer.MIN_VALUE;
        for (List<Block> list : days) for (Block b : list) {
            minS = Math.min(minS, b.start);
            maxE = Math.max(maxE, b.end);
        }
        boolean anyBlock = minS != Integer.MAX_VALUE;
        if (anyBlock) {
            int f = Math.max(from, minS / 60 * 60);
            int t = Math.min(to, (maxE + 59) / 60 * 60);
            if (t - f < 240) t = Math.min(to, f + 240);
            if (t - f < 240) f = Math.max(from, t - 240);
            from = f;
            to = t;
        }

        float d = c.getResources().getDisplayMetrics().density;
        float sd = c.getResources().getDisplayMetrics().scaledDensity;
        // Keep the picture within what a widget may carry.
        float px = d;
        while (wDp * px * hDp * px * 4 > 6_000_000f && px > 1) px -= 0.25f;
        int W = (int) (wDp * px);
        int H = (int) (hDp * px);
        float k = px / d; // drawing scale relative to the screen
        Bitmap bmp = Bitmap.createBitmap(Math.max(1, W), Math.max(1, H), Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);

        int fg = c.getColor(R.color.widget_fg);
        int muted = c.getColor(R.color.widget_muted);
        int accent = c.getColor(R.color.widget_accent);
        int bg = c.getColor(R.color.widget_bg) | 0xff000000;
        boolean night = (c.getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                == android.content.res.Configuration.UI_MODE_NIGHT_YES;

        float gutter = c.getResources().getDimension(R.dimen.timeline_gutter) * k;
        float colW = (W - gutter) / 7f;
        TextPaint small = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        small.setTextSize(10 * scale * sd * k);
        TextPaint dateP = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        dateP.setTextSize(13 * scale * sd * k);
        dateP.setFakeBoldText(true);
        dateP.setTextAlign(Paint.Align.CENTER);
        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);

        // Weekdays (with how many items have no time: "월 +2"), and the dates unless compact.
        float headH = compact ? small.getFontSpacing() + 4 * d : small.getFontSpacing() + dateP.getFontSpacing() + 6 * d;
        TextPaint countP = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        countP.setTextSize(small.getTextSize() * 0.85f);
        countP.setColor(muted);
        small.setTextAlign(Paint.Align.LEFT);
        for (int i = 0; i < 7; i++) {
            float cx = gutter + colW * i + colW / 2;
            if (sel[i]) {
                fill.setColor((accent & 0x00ffffff) | 0x1f000000);
                cv.drawRoundRect(new RectF(gutter + colW * i + 1 * d, 0, gutter + colW * (i + 1) - 1 * d, H), 4 * d, 4 * d, fill);
            }
            int col = holiday[i] || dow[i] == 0 ? 0xffef4444 : dow[i] == 6 ? 0xff3b82f6 : fg;
            small.setColor(today[i] || sel[i] ? accent : (holiday[i] || dow[i] == 0 ? 0xffef4444 : dow[i] == 6 ? 0xff3b82f6 : muted));
            small.setFakeBoldText(sel[i] || today[i]);
            String name = NAMES[dow[i]];
            String extra = untimed[i] > 0 ? " +" + untimed[i] : "";
            float wName = small.measureText(name);
            float wExtra = extra.isEmpty() ? 0 : countP.measureText(extra);
            float x = cx - (wName + wExtra) / 2;
            cv.drawText(name, x, small.getTextSize() + 1 * d, small);
            if (!extra.isEmpty()) cv.drawText(extra, x + wName, small.getTextSize() + 1 * d, countP);
            small.setFakeBoldText(false);
            if (compact) continue;
            float dy = small.getFontSpacing() + dateP.getTextSize() + 2 * d;
            if (today[i]) {
                fill.setColor(accent);
                cv.drawCircle(cx, dy - dateP.getTextSize() * 0.36f, dateP.getTextSize() * 0.78f, fill);
                dateP.setColor(Color.WHITE);
            } else dateP.setColor(col);
            cv.drawText(String.valueOf(dayNum[i]), cx, dy, dateP);
        }
        float y = headH;

        // All-day bars (todos over several days), up to 2 rows.
        int barRows = 0;
        if (!compact) for (List<Bar> bs : bars) barRows = Math.max(barRows, Math.min(2, bs.size()));
        float barH = (small.getFontSpacing() + 3 * d);
        small.setTextAlign(Paint.Align.LEFT);
        for (int i = 0; i < 7; i++) {
            List<Bar> bs = bars.get(i);
            for (int r = 0; r < Math.min(barRows, bs.size()); r++) {
                Bar b = bs.get(r);
                RectF rect = new RectF(gutter + colW * i, y + barH * r + 1 * d, gutter + colW * (i + 1), y + barH * (r + 1));
                fill.setColor(blend(b.color, bg, b.done ? 0.88f : night ? 0.6f : 0.8f));
                cv.drawRoundRect(rect, 4 * d, 4 * d, fill);
                if (b.first) {
                    small.setColor(b.done ? muted : night ? blend(b.color, Color.WHITE, 0.55f) : blend(b.color, Color.BLACK, 0.45f));
                    small.setStrikeThruText(b.done);
                    CharSequence t = TextUtils.ellipsize(b.title, small, colW * 2 - 4 * d, TextUtils.TruncateAt.END);
                    cv.save();
                    cv.clipRect(rect.left, rect.top, W, rect.bottom);
                    cv.drawText(t, 0, t.length(), rect.left + 2 * d, rect.bottom - 2.5f * d, small);
                    cv.restore();
                    small.setStrikeThruText(false);
                }
            }
        }
        y += barH * barRows + (barRows > 0 ? 2 * d : 0);

        float top = y;
        if (!anyBlock) {
            small.setColor(muted);
            small.setTextAlign(Paint.Align.CENTER);
            cv.drawText("시간이 정해진 일정이 없어요", gutter + (W - gutter) / 2f, top + (H - top) / 2f, small);
            return bmp;
        }
        float hourPx = (H - top) / ((to - from) / 60f);
        // No grid lines: each day is a softly rounded tile (today's a little stronger).
        for (int i = 0; i < 7; i++) {
            fill.setColor(today[i] ? (accent & 0x00ffffff) | 0x14000000 : (fg & 0x00ffffff) | (night ? 0x0f000000 : 0x0a000000));
            cv.drawRoundRect(new RectF(gutter + colW * i + 1.5f * d, top, gutter + colW * (i + 1) - 1.5f * d, H), 6 * d, 6 * d, fill);
        }
        small.setColor((muted & 0x00ffffff) | 0xb0000000);
        small.setTextAlign(Paint.Align.RIGHT);
        for (int h = from; h <= to; h += 60) {
            float yy = top + (h - from) / 60f * hourPx;
            // Every hour when there is room, else every 2nd / 3rd.
            int every = hourPx > small.getFontSpacing() * 1.1f ? 1 : hourPx * 2 > small.getFontSpacing() * 1.1f ? 2 : 3;
            if (h < to && ((h / 60) % every == 0)) cv.drawText(String.valueOf((h / 60) % 24), gutter - 3 * d, yy + small.getTextSize(), small);
        }

        // Each day's blocks; overlapping ones share the column side by side.
        TextPaint bt = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        bt.setTextSize(11 * scale * sd * k);
        bt.setFakeBoldText(true);
        for (int i = 0; i < 7; i++) {
            List<Block> list = days.get(i);
            layoutColumns(list);
            for (Block b : list) {
                float x0 = gutter + colW * i + colW * b.left + 2.5f * d;
                float x1 = gutter + colW * i + colW * (b.left + b.width) - 2.5f * d;
                float y0 = top + (b.start - from) / 60f * hourPx + 1 * d;
                float y1 = top + (b.end - from) / 60f * hourPx - 1 * d;
                RectF box = new RectF(x0, y0, x1, y1);
                // A block lying over another gets an outline in the widget's color, as in the app.
                if (b.level > 0) {
                    fill.setColor(bg);
                    cv.drawRoundRect(new RectF(x0 - 1.2f * d, y0 - 1.2f * d, x1 + 1.2f * d, y1 + 1.2f * d), 6 * d, 6 * d, fill);
                }
                // A soft tint of the item's color with a solid stripe on the left; still opaque so
                // the ones under it stay hidden. Done ones fade further.
                fill.setColor(blend(b.color, bg, b.done ? 0.88f : night ? 0.6f : 0.8f));
                cv.drawRoundRect(box, 5 * d, 5 * d, fill);
                cv.save();
                cv.clipRect(x0, y0, x0 + 3 * d, y1);
                fill.setColor(b.done ? blend(b.color, bg, 0.6f) : b.color);
                cv.drawRoundRect(box, 5 * d, 5 * d, fill);
                cv.restore();
                x0 += 3 * d;
                float tw = x1 - x0 - 3 * d;
                float th = y1 - y0 - 2 * d;
                if (tw < 4 * d || th < bt.getTextSize() * 0.8f) continue;
                bt.setColor(b.done ? muted : night ? blend(b.color, Color.WHITE, 0.55f) : blend(b.color, Color.BLACK, 0.45f));
                bt.setStrikeThruText(b.done);
                // As many lines as the block holds (a little tighter than usual).
                int lines = Math.max(1, (int) (th / (bt.getFontSpacing() * 0.92f)));
                StaticLayout sl = StaticLayout.Builder.obtain(b.title, 0, b.title.length(), bt, (int) tw)
                        .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                        .setIncludePad(false)
                        .setLineSpacing(0, 0.92f)
                        .setMaxLines(lines)
                        .setEllipsize(TextUtils.TruncateAt.END)
                        .build();
                cv.save();
                cv.clipRect(x0, y0, x1, y1);
                cv.translate(x0 + 1.5f * d, y0 + 1 * d);
                sl.draw(cv);
                cv.restore();
            }
            // The time now, on today's column.
            if (nowHere[i] && now >= from && now <= to) {
                float yy = top + (now - from) / 60f * hourPx;
                Paint red = new Paint(Paint.ANTI_ALIAS_FLAG);
                red.setColor(0xffef4444);
                red.setStrokeWidth(1.5f * d);
                cv.drawLine(gutter + colW * i, yy, gutter + colW * (i + 1), yy, red);
                cv.drawCircle(gutter + colW * i, yy, 3 * d, red);
            }
        }
        return bmp;
    }

    /** Blocks starting this close together sit side by side; a later one lies over, indented. */
    private static final int SIDE_BY_SIDE_MIN = 30;
    private static final float INDENT = 0.14f;

    /**
     * As the app's calendar: blocks starting within 30 minutes of each other share the width;
     * a block starting later is drawn over the earlier ones, indented one step per level.
     * The list ends up in drawing order (blocks sorted by start).
     */
    private static void layoutColumns(List<Block> list) {
        List<Block> out = new ArrayList<>();
        int i = 0;
        while (i < list.size()) {
            Block head = list.get(i);
            int n = 1;
            while (i + n < list.size() && list.get(i + n).start - head.start < SIDE_BY_SIDE_MIN) n++;
            int level = 0;
            boolean any = false;
            for (Block p : out) if (p.end > head.start) { level = Math.max(level, p.level + 1); any = true; }
            if (!any) level = 0;
            float left = Math.min(level * INDENT, 0.6f);
            float share = (1 - left) / n;
            for (int k = 0; k < n; k++) {
                Block e = list.get(i + k);
                e.level = level;
                e.left = left + k * share;
                e.width = share;
                out.add(e);
            }
            i += n;
        }
    }

    /** `a` mixed toward `b` by t (0 = a, 1 = b). */
    private static int blend(int a, int b, float t) {
        int r = (int) (Color.red(a) + (Color.red(b) - Color.red(a)) * t);
        int g = (int) (Color.green(a) + (Color.green(b) - Color.green(a)) * t);
        int bl = (int) (Color.blue(a) + (Color.blue(b) - Color.blue(a)) * t);
        return Color.rgb(r, g, bl);
    }

    private static int parse(String color) {
        try {
            return Color.parseColor(color);
        } catch (Exception e) {
            return 0xff6366f1;
        }
    }
}
