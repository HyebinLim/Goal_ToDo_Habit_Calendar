package com.goaltodohabit.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

/**
 * Opens when a widget is placed on the home screen (and from the widget's 설정 on Android 12+):
 * how see-through its background is. Kept per widget.
 */
public class WidgetConfigActivity extends Activity {
    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private int value;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Bundle extras = getIntent() != null ? getIntent().getExtras() : null;
        if (extras != null) widgetId = extras.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        // Closed without 완료: the widget isn't placed (Android's rule for a first placement).
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }
        value = Widgets.opacity(this, widgetId);

        int pad = dp(20);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(pad, pad, pad, dp(12));
        root.setMinimumWidth(dp(300));

        TextView title = new TextView(this);
        title.setText("위젯 배경 불투명도");
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(title.getTypeface(), android.graphics.Typeface.BOLD);
        root.addView(title);

        // A preview of the widget's background over a checkered stand-in for the wallpaper.
        FrameLayout preview = new FrameLayout(this);
        preview.setBackgroundColor(0xff9ca3af);
        LinearLayout.LayoutParams pl = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(84));
        pl.topMargin = dp(16);
        root.addView(preview, pl);
        final ImageView bg = new ImageView(this);
        bg.setImageResource(R.drawable.widget_bg);
        bg.setScaleType(ImageView.ScaleType.FIT_XY);
        FrameLayout.LayoutParams bl = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        bl.setMargins(dp(12), dp(12), dp(12), dp(12));
        preview.addView(bg, bl);
        TextView sample = new TextView(this);
        sample.setText("미리보기");
        sample.setTextColor(getColor(R.color.widget_fg));
        sample.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        sample.setTypeface(sample.getTypeface(), android.graphics.Typeface.BOLD);
        sample.setGravity(Gravity.CENTER);
        preview.addView(sample, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams rl = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        rl.topMargin = dp(12);
        root.addView(row, rl);
        final SeekBar bar = new SeekBar(this);
        bar.setMax(20);
        bar.setProgress(value / 5);
        row.addView(bar, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        final TextView pct = new TextView(this);
        pct.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        pct.setGravity(Gravity.END);
        row.addView(pct, new LinearLayout.LayoutParams(dp(48), LinearLayout.LayoutParams.WRAP_CONTENT));

        Runnable show = () -> {
            pct.setText(value + "%");
            bg.setImageAlpha(Math.round(value * 2.55f));
        };
        show.run();
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int p, boolean fromUser) {
                value = p * 5;
                show.run();
            }
            @Override public void onStartTrackingTouch(SeekBar s) {}
            @Override public void onStopTrackingTouch(SeekBar s) {}
        });

        Button done = new Button(this);
        done.setText("완료");
        LinearLayout.LayoutParams dl = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        dl.gravity = Gravity.END;
        dl.topMargin = dp(8);
        root.addView(done, dl);
        done.setOnClickListener(x -> {
            WidgetData.prefs(this).edit().putInt("opacity_" + widgetId, value).apply();
            Widgets.refreshAll(getApplicationContext());
            setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
            finish();
        });
        setContentView(root);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
