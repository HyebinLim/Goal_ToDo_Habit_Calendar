package com.goaltodohabit.app;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/** gthcwidget://setup?token=... from the app's settings: keeps the widget's secret address. */
public class WidgetSetupActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri uri = getIntent() != null ? getIntent().getData() : null;
        String token = uri != null ? uri.getQueryParameter("token") : null;
        if (token != null && token.matches("[a-fA-F0-9]{32,128}")) {
            WidgetData.saveToken(this, token, "0".equals(uri.getQueryParameter("weekStart")) ? 0 : 1);
            Widgets.refreshAll(this);
            Toast.makeText(this, R.string.widget_connected, Toast.LENGTH_SHORT).show();
        }
        finish();
    }
}
