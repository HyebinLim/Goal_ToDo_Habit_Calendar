package com.goaltodohabit.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Today's list from /api/widget/<token>, with the last good copy kept for when offline. */
final class WidgetData {
    private static final String PREFS = "widget";

    static final class Row {
        String id, title, time, progress, section, date;
        boolean done, failed, habit;
        int color;
    }

    static final class Today {
        String label = "";
        String date = "";
        int done, total;
        List<Row> rows = new ArrayList<>();
        /** Ids of everything still to do today (null from an older server). */
        java.util.Set<String> pending;
    }

    private WidgetData() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void saveToken(Context c, String token, int weekStart) {
        prefs(c).edit().putString("token", token).putInt("week_start", weekStart)
                .remove("cache").remove("cache_week").remove("cache_month").apply();
    }

    /** Why the last fetch failed (shown in the widget), or null. */
    static String error(Context c) {
        return prefs(c).getString("error_cache", null);
    }

    static String token(Context c) {
        return prefs(c).getString("token", null);
    }

    /** 0: weeks start on Sunday, 1: Monday (as set in the app when the widget was connected). */
    static int weekStart(Context c) {
        return prefs(c).getInt("week_start", 1);
    }

    /**
     * GET /api/widget/<token><path> (network; not on the main thread). The body, or the last good
     * copy under `cacheKey` when it fails; the failure is kept under "error_<cacheKey>".
     */
    static String fetch(Context c, String path, String cacheKey) {
        String token = token(c);
        if (token == null) return null;
        // Just redrawn from the copy edited on the phone (a circle was tapped): no network this time.
        if (prefs(c).getBoolean("local_" + cacheKey, false)) {
            prefs(c).edit().remove("local_" + cacheKey).apply();
            return prefs(c).getString(cacheKey, null);
        }
        HttpURLConnection conn = null;
        String error = null;
        try {
            conn = (HttpURLConnection) new URL(BuildConfig.APP_ORIGIN + "/api/widget/" + token + path).openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setUseCaches(false);
            int code = conn.getResponseCode();
            String type = conn.getContentType();
            if (code != 200) error = "HTTP " + code;
            else if (type == null || !type.contains("json")) error = "응답 형식";
            else {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader r = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = r.readLine()) != null) sb.append(line);
                }
                String body = sb.toString();
                prefs(c).edit().putString(cacheKey, body).remove("error_" + cacheKey).apply();
                Widgets.sawOpacity(c, body);
                return body;
            }
        } catch (Exception e) {
            error = e.getClass().getSimpleName();
        } finally {
            if (conn != null) conn.disconnect();
        }
        prefs(c).edit().putString("error_" + cacheKey, error).apply();
        return prefs(c).getString(cacheKey, null);
    }

    /** POST /api/widget/<token>/done: checks (or unchecks) an item on a day. True when saved. */
    static boolean toggle(Context c, String itemId, String date) {
        String token = token(c);
        if (token == null) return false;
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(BuildConfig.APP_ORIGIN + "/api/widget/" + token + "/done").openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            JSONObject b = new JSONObject();
            b.put("itemId", itemId);
            b.put("date", date);
            conn.getOutputStream().write(b.toString().getBytes(StandardCharsets.UTF_8));
            return conn.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /** Fetches today's list (network; not on the main thread). Falls back to the cached copy. */
    static Today load(Context c) {
        if (token(c) == null) return null;
        String body = fetch(c, "", "cache");
        Today today = body == null ? null : parse(body);
        NotificationSweep.run(c, today);
        return today;
    }

    /**
     * A circle was tapped: marks the item done (or not) in the copies the 오늘 and 이번 주 lists
     * draw from, so they show it at once, before the server has answered. False when it can't be
     * shown that simply (an item checked several times a day): then the lists wait for the server.
     */
    static boolean flipCached(Context c, String id, String date) {
        boolean flipped = false;
        SharedPreferences.Editor e = prefs(c).edit();
        try {
            String body = prefs(c).getString("cache", null);
            if (body != null) {
                JSONObject o = new JSONObject(body);
                JSONArray items = o.optJSONArray("items");
                for (int i = 0; items != null && i < items.length(); i++) {
                    JSONObject it = items.getJSONObject(i);
                    if (!id.equals(it.optString("id")) || !date.equals(it.optString("date"))) continue;
                    if (!it.optString("progress").isEmpty()) return false;
                    boolean done = !it.optBoolean("done");
                    it.put("done", done).put("failed", false);
                    o.put("done", Math.max(0, o.optInt("done") + (done ? 1 : -1)));
                    flipped = true;
                }
                if (flipped) e.putString("cache", o.toString()).putBoolean("local_cache", true);
            }
            String week = prefs(c).getString("cache_week", null);
            if (week != null) {
                JSONObject o = new JSONObject(week);
                JSONArray days = o.optJSONArray("days");
                boolean any = false;
                for (int d = 0; days != null && d < days.length(); d++) {
                    JSONArray items = days.getJSONObject(d).optJSONArray("items");
                    for (int i = 0; items != null && i < items.length(); i++) {
                        JSONObject it = items.getJSONObject(i);
                        if (!id.equals(it.optString("id")) || !date.equals(it.optString("day"))) continue;
                        it.put("done", !it.optBoolean("done")).put("failed", false);
                        any = true;
                    }
                }
                if (any) e.putString("cache_week", o.toString()).putBoolean("local_cache_week", true);
                flipped |= any;
            }
        } catch (Exception ignored) {
            return false;
        }
        e.apply();
        return flipped;
    }

    /** The last fetched copy, without the network. */
    static Today cached(Context c) {
        String body = prefs(c).getString("cache", null);
        return body == null ? null : parse(body);
    }

    private static Today parse(String body) {
        Today t = new Today();
        try {
            JSONObject o = new JSONObject(body);
            t.label = o.optString("label");
            t.date = o.optString("date");
            t.done = o.optInt("done");
            t.total = o.optInt("total");
            JSONArray pend = o.optJSONArray("pending");
            if (pend != null) {
                t.pending = new java.util.HashSet<>();
                for (int i = 0; i < pend.length(); i++) t.pending.add(pend.getString(i));
            }
            JSONArray items = o.optJSONArray("items");
            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.getJSONObject(i);
                    Row r = new Row();
                    r.id = it.optString("id");
                    r.date = it.optString("date", "");
                    r.title = it.optString("title");
                    r.time = it.optString("time");
                    r.progress = it.optString("progress");
                    r.section = it.optString("section", "allday");
                    r.done = it.optBoolean("done");
                    r.failed = it.optBoolean("failed");
                    r.habit = "habit".equals(it.optString("kind"));
                    try {
                        r.color = android.graphics.Color.parseColor(it.optString("color", "#6366f1"));
                    } catch (IllegalArgumentException e) {
                        r.color = 0xff6366f1;
                    }
                    t.rows.add(r);
                }
            }
        } catch (Exception ignored) {
            // a bad copy shows as empty
        }
        return t;
    }
}
