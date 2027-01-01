package com.goaltodohabit.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import java.util.Calendar;
import java.util.Locale;

/** Home-screen widget 월간: the month on top (a tap picks a day, ‹ › change the month), that day's week as a timeline below. */
public class MonthWidgetProvider extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.goaltodohabit.app.MONTH_REFRESH";
    static final String ACTION_SHIFT = "com.goaltodohabit.app.MONTH_SHIFT";
    static final String ACTION_PICK = "com.goaltodohabit.app.MONTH_PICK";
    static final String ACTION_FOLD = "com.goaltodohabit.app.MONTH_FOLD";
    private static final int[] HEADS = {R.id.wd0, R.id.wd1, R.id.wd2, R.id.wd3, R.id.wd4, R.id.wd5, R.id.wd6};
    private static final String[] NAMES = {"일", "월", "화", "수", "목", "금", "토"};
    private static final int[] WCOLS = {R.id.wcol0, R.id.wcol1, R.id.wcol2, R.id.wcol3, R.id.wcol4, R.id.wcol5, R.id.wcol6};

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) redraw(context, manager, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, android.os.Bundle options) {
        redraw(context, manager, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        if (ACTION_REFRESH.equals(action)) {
            // ↻ fetches again, even a month fetched a moment ago.
            android.content.SharedPreferences.Editor e = WidgetData.prefs(context).edit();
            for (String k : WidgetData.prefs(context).getAll().keySet()) if (k.startsWith("at_cache_month_")) e.remove(k);
            e.apply();
            refreshAll(context);
            return;
        }
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
        if (id < 0) return;
        if (Widgets.ACTION_COLOR.equals(action)) Widgets.nextColor(context, id);
        else if (Widgets.ACTION_FONT.equals(action)) Widgets.nextScale(context, id);
        else if (Widgets.ACTION_KIND.equals(action)) {
            Widgets.nextKind(context, id);
            WidgetData.prefs(context).edit().remove("at_" + cacheKey(context, id)).apply();
        } else if (ACTION_FOLD.equals(action)) {
            WidgetData.prefs(context).edit().putBoolean("mfold_" + id, !folded(context, id)).apply();
        } else if (ACTION_SHIFT.equals(action) && folded(context, id) && intent.getIntExtra("by", 0) != 0) {
            // Folded: ‹ › move a week.
            moveTo(context, id, addDays(dayOf(context, id), 7 * intent.getIntExtra("by", 0)));
        } else if (ACTION_SHIFT.equals(action)) {
            int by = intent.getIntExtra("by", 0);
            String key = "month_offset_" + id;
            WidgetData.prefs(context).edit().putInt(key, by == 0 ? 0 : WidgetData.prefs(context).getInt(key, 0) + by)
                    .remove("mday_" + id).apply();
        } else if (ACTION_PICK.equals(action)) {
            String date = intent.getStringExtra("date");
            if (date == null) return;
            WidgetData.prefs(context).edit().putString("mday_" + id, date).apply();
        } else return;
        redraw(context, AppWidgetManager.getInstance(context), id);
    }

    /** Folded: only the picked day's week of the month shows, and the timeline takes the room. */
    static boolean folded(Context context, int id) {
        return WidgetData.prefs(context).getBoolean("mfold_" + id, false);
    }

    private static String addDays(String date, int n) {
        Calendar c = Calendar.getInstance();
        c.set(Integer.parseInt(date.substring(0, 4)), Integer.parseInt(date.substring(5, 7)) - 1, Integer.parseInt(date.substring(8)));
        c.add(Calendar.DAY_OF_MONTH, n);
        return TodayWidgetProvider.key(c);
    }

    /** Picks a day, showing its month. */
    private static void moveTo(Context context, int id, String date) {
        Calendar now = Calendar.getInstance();
        int months = (Integer.parseInt(date.substring(0, 4)) - now.get(Calendar.YEAR)) * 12
                + Integer.parseInt(date.substring(5, 7)) - 1 - now.get(Calendar.MONTH);
        WidgetData.prefs(context).edit().putInt("month_offset_" + id, months).putString("mday_" + id, date).apply();
    }

    private static int layout(Context context, int id) {
        return folded(context, id) ? R.layout.widget_month_folded : R.layout.widget_month;
    }

    private static void redraw(Context context, AppWidgetManager manager, int id) {
        manager.updateAppWidget(id, build(context, id));
        manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.grid);
        manager.notifyAppWidgetViewDataChanged(new int[] {id}, R.id.weeks);
        drawWeekAsync(context, id);
    }

    /** The timeline under the month: fetched and drawn off the main thread, then put in place. */
    private static void drawWeekAsync(Context context, int id) {
        final Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                if (WidgetData.token(app) == null) return;
                String week = dayOf(app, id);
                String path = "/timeline?week=" + week + "&weekStart=" + WidgetData.weekStart(app) + Widgets.kindParam(app, id);
                String body = WidgetData.fetch(app, path, "cache_mtl_" + id);
                AppWidgetManager manager = AppWidgetManager.getInstance(app);
                android.os.Bundle o = manager.getAppWidgetOptions(id);
                int wDp = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
                int hDp = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
                if (wDp <= 0) wDp = 300;
                if (hDp <= 0) hDp = 330;
                // The timeline's share (1.5 of 2.5) of what is left under the header and weekday names;
                // folded, all of it but the one row of dates.
                int tlDp = folded(app, id) ? hDp - 24 - 32 - 6 - 14 - 32 - 4 : (int) ((hDp - 24 - 32 - 6 - 14 - 4) * 1.5f / 2.5f);
                android.graphics.Bitmap bmp = WeekCalendarWidgetProvider.draw(app, body, wDp - 24, Math.max(40, tlDp),
                        Widgets.scale(app, id), true, week);
                if (bmp == null) return;
                RemoteViews v = new RemoteViews(app.getPackageName(), layout(app, id));
                v.setImageViewBitmap(R.id.week_tl, bmp);
                manager.partiallyUpdateAppWidget(id, v);
            } catch (Exception ignored) {
                // drawn again on the next refresh
            }
        }).start();
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, MonthWidgetProvider.class));
        if (ids == null) return;
        for (int id : ids) redraw(context, manager, id);
    }

    /** The month the widget shows: this month moved by its ‹ › offset, as YYYY-MM. */
    static String monthOf(Context context, int widgetId) {
        Calendar c = Calendar.getInstance();
        c.set(Calendar.DAY_OF_MONTH, 1);
        c.add(Calendar.MONTH, WidgetData.prefs(context).getInt("month_offset_" + widgetId, 0));
        return String.format(Locale.US, "%04d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1);
    }

    /** What both lists of the widget fetch (one request serves them both). */
    static String path(Context context, int id) {
        return "/month?month=" + monthOf(context, id) + "&weekStart=" + WidgetData.weekStart(context)
                + Widgets.colorParam(context, id) + Widgets.kindParam(context, id);
    }

    static String cacheKey(Context context, int id) {
        return "cache_month_" + id + "_" + monthOf(context, id);
    }

    /** The picked day: the one tapped, else today in this month, else the month's 1st. */
    static String dayOf(Context context, int id) {
        String month = monthOf(context, id);
        String picked = WidgetData.prefs(context).getString("mday_" + id, null);
        if (picked != null && picked.startsWith(month)) return picked;
        String today = TodayWidgetProvider.key(Calendar.getInstance());
        return today.startsWith(month) ? today : month + "-01";
    }

    /** The grid's template: a tapped day's fill-in carries its date. */
    private static PendingIntent pickTemplate(Context context, int id) {
        Intent i = new Intent(context, MonthWidgetProvider.class).setAction(ACTION_PICK)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        return PendingIntent.getBroadcast(context, 7000 + id, i, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.mutable());
    }

    private static PendingIntent shift(Context context, int widgetId, int by) {
        Intent i = new Intent(context, MonthWidgetProvider.class).setAction(ACTION_SHIFT)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId).putExtra("by", by);
        return PendingIntent.getBroadcast(context, widgetId * 4 + by + 1, i, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable());
    }

    private static Intent service(Context context, Class<?> cls, int id, boolean weeks) {
        Intent svc = new Intent(context, cls);
        svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("weeks", weeks);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        return svc;
    }

    private static RemoteViews build(Context context, int id) {
        RemoteViews v = new RemoteViews(context.getPackageName(), layout(context, id));
        Widgets.applyBg(context, v, id);
        String month = monthOf(context, id);
        Intent refresh = new Intent(context, MonthWidgetProvider.class).setAction(ACTION_REFRESH);
        Widgets.bindHeader(context, v, MonthWidgetProvider.class, id, Integer.parseInt(month.substring(5)) + "월",
                shift(context, id, -1), shift(context, id, 1), shift(context, id, 0),
                PendingIntent.getBroadcast(context, 21, refresh, PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        // The 탭별/목표별 slot holds the fold button here.
        v.setViewVisibility(R.id.btn_color, android.view.View.VISIBLE);
        v.setTextViewText(R.id.btn_color, folded(context, id) ? "▼" : "▲");
        v.setTextViewTextSize(R.id.btn_color, android.util.TypedValue.COMPLEX_UNIT_SP, 15);
        Intent fold = new Intent(context, MonthWidgetProvider.class).setAction(ACTION_FOLD).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        v.setOnClickPendingIntent(R.id.btn_color, PendingIntent.getBroadcast(context, 7600 + id, fold,
                PendingIntent.FLAG_UPDATE_CURRENT | Widgets.immutable()));
        int ws = WidgetData.weekStart(context);
        for (int k = 0; k < 7; k++) {
            int dow = (k + ws) % 7;
            v.setTextViewText(HEADS[k], NAMES[dow]);
            v.setTextColor(HEADS[k], dow == 0 ? 0xffef4444 : dow == 6 ? 0xff3b82f6 : context.getColor(R.color.widget_muted));
        }
        boolean connected = WidgetData.token(context) != null;
        v.setTextViewText(R.id.empty, connected ? "" : context.getString(R.string.widget_not_connected));
        v.setOnClickPendingIntent(R.id.empty, connected ? Widgets.openApp(context, 22) : Widgets.connect(context, 24));
        // The week's columns: a tap opens that day in the app.
        Calendar first = Calendar.getInstance();
        String day = dayOf(context, id);
        first.set(Integer.parseInt(day.substring(0, 4)), Integer.parseInt(day.substring(5, 7)) - 1, Integer.parseInt(day.substring(8)));
        first.add(Calendar.DAY_OF_MONTH, -((first.get(Calendar.DAY_OF_WEEK) - 1 - ws + 7) % 7));
        for (int k = 0; k < 7; k++) {
            Calendar d = (Calendar) first.clone();
            d.add(Calendar.DAY_OF_MONTH, k);
            String dk = TodayWidgetProvider.key(d);
            v.setOnClickPendingIntent(WCOLS[k], Widgets.openPath(context, 7400 + id * 8 + k, "/calendar?date=" + dk));
        }

        v.setRemoteAdapter(R.id.grid, service(context, MonthWidgetService.class, id, false));
        v.setRemoteAdapter(R.id.weeks, service(context, MonthWidgetService.class, id, true));
        v.setEmptyView(R.id.grid, R.id.empty);
        v.setPendingIntentTemplate(R.id.grid, pickTemplate(context, id));
        float scale = Widgets.scale(context, id);
        for (int h : HEADS) Widgets.size(v, h, 10, scale);
        return v;
    }
}
