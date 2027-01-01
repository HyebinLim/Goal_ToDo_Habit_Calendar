package com.goaltodohabit.app;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import java.util.ArrayList;
import java.util.List;

/** The month widget's list: the picked day's items by section, each with its color bar and time. */
public class UpcomingWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(), intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 0));
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private final int widgetId;
        private List<DayRows.Row> rows = new ArrayList<>();

        Factory(Context context, int widgetId) {
            this.context = context;
            this.widgetId = widgetId;
        }

        @Override public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            rows = DayRows.parse(WidgetData.fetch(context, MonthWidgetProvider.dayPath(context, widgetId), MonthWidgetProvider.dayCacheKey(widgetId)));
        }

        @Override public void onDestroy() { rows.clear(); }

        @Override public int getCount() { return rows.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position >= rows.size()) return new RemoteViews(context.getPackageName(), R.layout.widget_up_item);
            DayRows.Row r = rows.get(position);
            float scale = Widgets.scale(context, widgetId);
            if (r.head != null) return DayRows.header(context, r, scale);
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_up_item);
            boolean handled = r.done || r.failed;
            v.setInt(R.id.bar, "setBackgroundColor", handled ? (r.color & 0x00ffffff) | 0x55000000 : r.color);
            v.setTextViewText(R.id.time, r.time);
            v.setViewVisibility(R.id.time, r.time.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
            Widgets.bindTitle(context, v, r.title, handled);
            Widgets.size(v, R.id.time, 12, scale);
            Widgets.size(v, R.id.title, 14, scale);
            v.setOnClickFillInIntent(R.id.item, Widgets.openDay(r.date));
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
