package com.goaltodohabit.app;

import android.app.NotificationManager;
import android.content.Context;
import android.service.notification.StatusBarNotification;

import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Clears reminders in the notification shade that are no longer pending: the item was done,
 * failed, moved to another day or deleted (in the app, on another device, or by the midnight
 * auto-fail), or the reminder is from an earlier day. Runs when the app is opened or left, when
 * the 오늘 widget refreshes, and every 15 minutes or so in the background (SweepJob).
 *
 * The web app closes them itself, but in this app Chrome hands its notifications to us to show,
 * and closing them from the web page doesn't always reach Android. These are our own
 * notifications, so the app can always take them down. Chrome's tag for them ends in the web
 * app's own tag: "...#1todo-<item id>-<YYYY-MM-DD>" (or habit-).
 */
final class NotificationSweep {
    private static final Pattern TAG = Pattern.compile("(?:todo|habit)-([0-9a-fA-F-]{36})-(\\d{4}-\\d{2}-\\d{2})$");

    private NotificationSweep() {}

    static void run(Context c, WidgetData.Today today) {
        if (today == null || today.date.isEmpty()) return;
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Set<String> handled = new HashSet<>();
            for (WidgetData.Row r : today.rows) if (r.done || r.failed) handled.add(r.id);
            for (StatusBarNotification n : nm.getActiveNotifications()) {
                String tag = n.getTag();
                if (tag == null) continue;
                Matcher m = TAG.matcher(tag);
                if (!m.find()) continue;
                String id = m.group(1);
                String date = m.group(2);
                boolean stale = today.pending != null ? !today.pending.contains(id) : handled.contains(id);
                if (date.compareTo(today.date) < 0 || (date.equals(today.date) && stale)) {
                    nm.cancel(tag, n.getId());
                }
            }
        } catch (Exception ignored) {
            // nothing to clear here
        }
    }

    /** Fetches today's list off the main thread and clears what is no longer pending. */
    static void runAsync(Context c) {
        final Context app = c.getApplicationContext();
        new Thread(() -> WidgetData.load(app)).start();
    }
}
