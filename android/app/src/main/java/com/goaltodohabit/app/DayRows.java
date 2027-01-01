package com.goaltodohabit.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** A day's items from /agenda as list rows, with a header before each section (오전 · 오후 · 저녁 · 종일). */
final class DayRows {
    private DayRows() {}

    static final class Row {
        /** A section header's label; null for an item. */
        String head;
        boolean now;
        String id, date, title, time;
        boolean done, failed;
        int color;
    }

    static String label(String section) {
        switch (section) {
            case "am": return "오전";
            case "pm": return "오후";
            case "eve": return "저녁";
            default: return "종일 · 시간 미지정";
        }
    }

    static List<Row> parse(String body) {
        List<Row> out = new ArrayList<>();
        if (body == null) return out;
        try {
            JSONObject o = new JSONObject(body);
            String nowSection = o.optString("nowSection");
            JSONArray items = o.optJSONArray("items");
            String last = null;
            for (int i = 0; items != null && i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String section = it.optString("section", "allday");
                if (!section.equals(last)) {
                    Row h = new Row();
                    h.head = label(section);
                    h.now = section.equals(nowSection);
                    h.date = it.optString("date");
                    out.add(h);
                    last = section;
                }
                Row r = new Row();
                r.id = it.optString("id");
                r.date = it.optString("date");
                r.title = it.optString("title");
                r.time = it.optString("time");
                r.done = it.optBoolean("done");
                r.failed = it.optBoolean("failed");
                r.color = Widgets.parseColor(it.optString("color"), 0xff6366f1);
                out.add(r);
            }
        } catch (Exception ignored) {
            out.clear();
        }
        return out;
    }

    /** A section header row. */
    static android.widget.RemoteViews header(android.content.Context c, Row r, float scale) {
        android.widget.RemoteViews v = new android.widget.RemoteViews(c.getPackageName(), R.layout.widget_section);
        v.setTextViewText(R.id.head, r.head);
        v.setViewVisibility(R.id.now, r.now ? android.view.View.VISIBLE : android.view.View.GONE);
        Widgets.size(v, R.id.head, 11, scale);
        Widgets.size(v, R.id.now, 10, scale);
        v.setOnClickFillInIntent(R.id.item, Widgets.openFill(r.date));
        return v;
    }
}
