package com.goaltodohabit.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;

/**
 * Taps in the 오늘 / 이번 주 widgets: a row opens the app (on its day), the circle checks the item
 * right there, without opening the app. Shows nothing itself.
 */
public class WidgetClickActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Intent in = getIntent();
        String what = in.getStringExtra("do");
        if ("toggle".equals(what)) {
            final String id = in.getStringExtra("id");
            final String date = in.getStringExtra("date");
            final android.content.Context app = getApplicationContext();
            if (id != null && date != null && !id.isEmpty() && !date.isEmpty()) {
                // Shown checked at once; the server's answer then redraws everything.
                if (WidgetData.flipCached(app, id, date)) Widgets.redrawLists(app);
                new Thread(() -> {
                    boolean ok = WidgetData.toggle(app, id, date);
                    Widgets.refreshAll(app);
                    if (!ok) new android.os.Handler(android.os.Looper.getMainLooper()).post(() ->
                            Toast.makeText(app, "저장하지 못했어요. 인터넷 연결을 확인해 주세요.", Toast.LENGTH_SHORT).show());
                }).start();
            }
        } else {
            String date = in.getStringExtra("date");
            Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (date != null) open.setAction(Intent.ACTION_VIEW).setData(Widgets.openDay(date).getData());
            startActivity(open);
        }
        finish();
    }
}
