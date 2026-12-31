package com.goaltodohabit.app;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import java.util.ArrayList;
import java.util.List;

/** The widget's rows. */
public class TodayWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(), intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 0));
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private final int widgetId;
        private List<WidgetData.Row> rows = new ArrayList<>();

        Factory(Context context, int widgetId) {
            this.context = context;
            this.widgetId = widgetId;
        }

        @Override public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            // Runs off the main thread: the network is fine here.
            WidgetData.Today today = WidgetData.load(context);
            // A heading row (id null, title = section name) before each 오전 · 오후 · 저녁 · 종일 group.
            List<WidgetData.Row> out = new ArrayList<>();
            String last = null;
            if (today != null) for (WidgetData.Row r : today.rows) {
                if (!r.section.equals(last)) {
                    WidgetData.Row h = new WidgetData.Row();
                    h.title = sectionName(r.section);
                    h.section = r.section;
                    out.add(h);
                    last = r.section;
                }
                out.add(r);
            }
            rows = out;
            TodayWidgetProvider.updateHeader(context, today);
        }

        @Override public void onDestroy() { rows.clear(); }

        @Override public int getCount() { return rows.size(); }

        private static String sectionName(String key) {
            switch (key) {
                case "am": return "오전";
                case "pm": return "오후";
                case "eve": return "저녁";
                default: return "종일 · 시간 미지정";
            }
        }

        /** The section the clock is in now. */
        private static String nowSection() {
            int h = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY);
            return h < 12 ? "am" : h < 18 ? "pm" : "eve";
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < rows.size() && rows.get(position).id == null) {
                WidgetData.Row h = rows.get(position);
                RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_week_day);
                boolean now = h.section.equals(nowSection());
                v.setTextViewText(R.id.day_label, now ? h.title + " · 지금" : h.title);
                v.setTextColor(R.id.day_label, context.getColor(now ? R.color.widget_accent : R.color.widget_muted));
                Widgets.size(v, R.id.day_label, 14, Widgets.scale(context, widgetId));
                v.setOnClickFillInIntent(R.id.day_label, Widgets.openFill(null));
                return v;
            }
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_item);
            if (position >= rows.size()) return v;
            WidgetData.Row r = rows.get(position);
            boolean handled = r.done || r.failed;
            v.setTextViewText(R.id.dot, r.done ? "●" : r.failed ? "✕" : "○");
            v.setTextColor(R.id.dot, r.color);
            v.setTextViewText(R.id.time, r.time);
            Widgets.bindTitle(context, v, r.title, handled);
            Widgets.sizeRow(v, Widgets.scale(context, widgetId));
            v.setTextViewText(R.id.progress, r.progress);
            v.setOnClickFillInIntent(R.id.item, Widgets.openFill(null));
            if (r.id != null && !r.id.isEmpty() && r.date != null && !r.date.isEmpty())
                v.setOnClickFillInIntent(R.id.dot, Widgets.toggleFill(r.id, r.date));
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
