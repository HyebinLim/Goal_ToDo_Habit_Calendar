package com.goaltodohabit.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.TextView;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Downloads the newest test build and hands it to Android's installer ("업데이트" there). */
public class UpdateActivity extends Activity {
    private TextView text;
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        text = new TextView(this);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        text.setPadding(pad, pad, pad, pad);
        text.setGravity(Gravity.CENTER);
        text.setTextSize(16);
        text.setText("새 버전을 받는 중…");
        setContentView(text);
        setFinishOnTouchOutside(false);

        // Android 8+: this app needs leave once to install updates.
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            text.setText("업데이트를 설치하려면 이 앱의 '알 수 없는 앱 설치'를 허용해 주세요.\n허용한 뒤 알림을 다시 눌러 주세요.");
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            main.postDelayed(this::finish, 4000);
            return;
        }
        new Thread(this::download).start();
    }

    private void download() {
        File dir = new File(getCacheDir(), "update");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        File apk = new File(dir, "goal-todo-habit.apk");
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(Updates.BASE + "goal-todo-habit.apk").openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setInstanceFollowRedirects(true);
            if (conn.getResponseCode() != 200) throw new Exception("HTTP " + conn.getResponseCode());
            int total = conn.getContentLength();
            try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                byte[] buf = new byte[64 * 1024];
                long got = 0;
                int n, shown = -1;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    got += n;
                    if (total > 0) {
                        int pct = (int) (got * 100 / total);
                        if (pct != shown) {
                            shown = pct;
                            main.post(() -> text.setText("새 버전을 받는 중… " + pct + "%"));
                        }
                    }
                }
            }
            main.post(() -> {
                Uri uri = FileProvider.getUriForFile(this, "com.goaltodohabit.app.fileprovider", apk);
                Intent install = new Intent(Intent.ACTION_VIEW)
                        .setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(install);
                finish();
            });
        } catch (Exception e) {
            main.post(() -> {
                text.setText("받지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.");
                main.postDelayed(this::finish, 3000);
            });
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
