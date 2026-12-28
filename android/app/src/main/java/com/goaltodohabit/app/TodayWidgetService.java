package com.goaltodohabit.app;

import android.content.Context;
import android.content.Intent;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StrikethroughSpan;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import java.util.ArrayList;
import java.util.List;

/** The widget's rows. */
public class TodayWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private List<WidgetData.Row> rows = new ArrayList<>();

        Factory(Context context) {
            this.context = context;
        }

        @Override public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            // Runs off the main thread: the network is fine here.
            WidgetData.Today today = WidgetData.load(context);
            rows = today == null ? new ArrayList<>() : today.rows;
            TodayWidgetProvider.updateHeader(context, today);
        }

        @Override public void onDestroy() { rows.clear(); }

        @Override public int getCount() { return rows.size(); }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_item);
            if (position >= rows.size()) return v;
            WidgetData.Row r = rows.get(position);
            boolean handled = r.done || r.failed;
            v.setTextViewText(R.id.dot, r.done ? "●" : r.failed ? "✕" : "○");
            v.setTextColor(R.id.dot, r.color);
            v.setTextViewText(R.id.time, r.time);
            if (handled) {
                // Done or failed: struck through and grayed, like in the app.
                SpannableString title = new SpannableString(r.title);
                title.setSpan(new StrikethroughSpan(), 0, title.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                v.setTextViewText(R.id.title, title);
                v.setTextColor(R.id.title, context.getColor(R.color.widget_muted));
            } else {
                v.setTextViewText(R.id.title, r.title);
                v.setTextColor(R.id.title, context.getColor(R.color.widget_fg));
            }
            v.setTextViewText(R.id.progress, r.progress);
            v.setOnClickFillInIntent(R.id.item, new Intent());
            return v;
        }

        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return false; }
    }
}
