/* Service worker: offline app shell + notification clicks. */
const CACHE = "gthc-v12";
const SHELL = ["/", "/manifest.json", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Never cache auth or cross-origin (Supabase) traffic.
  if (url.origin !== self.location.origin || url.pathname.startsWith("/auth")) return;

  // Static build assets: cache-first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
            return res;
          }),
      ),
    );
    return;
  }

  // Pages: network-first, fall back to cache when offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("/"))),
    );
  }
});

/* ---------------------------------------------------------------------
 * Closing reminders in the OS notification shade. Done here, in the worker, as well as in
 * the page, because on Android a page's own getNotifications() / close() can miss them.
 * Reminder tags: `todo-<id>-<date>` / `habit-<id>-<date>` (older: `<id>|<date>|<HH:MM>`).
 * ------------------------------------------------------------------- */
function reminderOf(n) {
  const r = n.data && n.data.reminder;
  if (r && r.itemId) return { itemId: r.itemId, date: r.date || null };
  const m = /^(?:todo|habit)-(.+)-(\d{4}-\d{2}-\d{2})$/.exec(n.tag || "");
  if (m) return { itemId: m[1], date: m[2] };
  const old = (n.tag || "").split("|");
  return old.length === 3 ? { itemId: old[0], date: old[1] } : null;
}

/** close(r) decides for each reminder in the shade. */
function closeReminders(close) {
  return self.registration.getNotifications().then((list) => {
    for (const n of list) {
      const r = reminderOf(n);
      if (r && close(r)) n.close();
    }
  });
}

self.addEventListener("message", (event) => {
  const msg = event.data || {};
  // An item was handled in the app (완료 / 실패 / 스킵 / 미루기 / 삭제).
  if (msg.type === "close-item") event.waitUntil(closeReminders((r) => r.itemId === msg.itemId));
  // The app opened or came back: keep only today's reminders for items still to do.
  if (msg.type === "sync-reminders") {
    const open = new Set(msg.open || []);
    event.waitUntil(
      closeReminders((r) => !r.date || r.date < msg.today || (r.date === msg.today && !open.has(r.itemId))),
    );
  }
});

/* ---------------------------------------------------------------------
 * Push: reminders sent by the server, so they arrive with the app closed.
 * ------------------------------------------------------------------- */
self.addEventListener("push", (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { title: event.data ? event.data.text() : "알림" };
  }
  // The item was handled (on any device): clear its reminders, show nothing new.
  if (msg.dismiss) {
    event.waitUntil(closeReminders((r) => r.itemId === msg.dismiss.itemId));
    return;
  }
  const options = {
    body: msg.body || "",
    tag: msg.tag,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    data: { url: msg.url || "/", reminder: msg.reminder },
  };
  if (msg.reminder) {
    // The day's later reminder replaces the earlier one (same tag) and still rings.
    options.renotify = true;
    options.actions = msg.reminder.buttons || [
      { action: "done", title: "✅ 완료" },
      { action: "fail", title: "❌ 실패" },
    ];
  }
  event.waitUntil(self.registration.showNotification(msg.title || "알림", options));
});

/* ---------------------------------------------------------------------
 * Notification clicks
 *  - "done" / "fail" buttons: record it right away (server API when signed
 *    in with Supabase, otherwise via the open app), without opening the app.
 *  - "postpone" button or tapping the notification: open the app with a
 *    sheet to pick the new date (완료 / 실패 are offered there too).
 * ------------------------------------------------------------------- */
function appUrl(params) {
  const u = new URL("/", self.location.origin);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.href;
}

async function windows() {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true });
}

/** Ask an open app window to handle it; otherwise open the app with URL params. */
async function handOff(msg, focus) {
  const list = await windows();
  if (list.length) {
    for (const c of list) c.postMessage(msg);
    if (focus) {
      const c = list.find((x) => x.focused) || list[0];
      if ("focus" in c) return c.focus();
    }
    return;
  }
  return self.clients.openWindow(
    appUrl({ ra: msg.action, item: msg.itemId, date: msg.date, origin: msg.origin }),
  );
}

async function record(r, action) {
  const status = action === "done" ? "done" : action === "postpone" ? "postpone" : "failed";
  if (r.mode === "supabase") {
    try {
      const res = await fetch("/api/reminder-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        redirect: "error",
        // Server-sent reminders carry a signed token, so no login cookie is needed.
        body: JSON.stringify({ itemId: r.itemId, date: r.date, origin: r.origin, status, uid: r.uid, token: r.token, last: r.last === true }),
      });
      if (res.ok) {
        // Open windows refresh (realtime usually does this too).
        for (const c of await windows()) c.postMessage({ type: "gthc-sync" });
        return;
      }
    } catch {
      /* offline or signed out: fall back to the app */
    }
  }
  // Done/fail don't need the app in front; it only opens if no window exists.
  return handOff({ type: "gthc-reminder", action, ...r }, false);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const r = data.reminder;
  if (r && (event.action === "done" || event.action === "fail" || event.action === "postpone")) {
    // Handled from the shade: this item's other reminders go too.
    event.waitUntil(Promise.all([record(r, event.action), closeReminders((x) => x.itemId === r.itemId)]));
    return;
  }
  if (r) {
    event.waitUntil(handOff({ type: "gthc-reminder", action: "open", ...r }, true));
    return;
  }
  const target = new URL(data.url || "/", self.location.origin).href;
  event.waitUntil(
    windows().then(async (list) => {
      for (const client of list) {
        if ("focus" in client) {
          const c = await client.focus();
          // e.g. the 목표 점검 push opens /goals?checkin=1 in the open app.
          if (target !== new URL("/", self.location.origin).href && "navigate" in c) await c.navigate(target);
          return c;
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
