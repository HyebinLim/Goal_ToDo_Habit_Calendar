# 목표 · 할 일 · 습관 (Goal · Todo · Habit · Calendar)

A clean, minimal Korean-language productivity PWA: goals, todos, habits, and a timeline calendar,
synced in real time between your phone and PC.

**Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · Supabase (Google Auth + PostgreSQL + Realtime) · PWA

## Features
- **오늘** – every todo & habit due today, sorted by **시간순** or **목표별**, progress bar, overdue (밀린 할 일) section
- **할 일 / 습관** – group by date or **목표별**, goal filter chips, streaks and 7-day habit dots
- **목표** – color tag, description, target date (D-day), progress from linked todos & habits
- **캘린더** – 전체 / Todo만 / Habit만 filter, Day/Week timeline with time blocks (tap or drag a slot to create, drag a block to move, drag its bottom edge to resize), Month overview
- **설정** – Google account & sign-out, notification permission, theme / default views, Android install guide
- For every item: circular checkbox with strikethrough, links to any number of goals (pick goals in the item editor, or tick todos & habits in bulk in the goal editor), recurrence (none / custom weekdays / every N days / every N weeks on chosen weekdays / every N months on the same date, the nth weekday or the last weekday; N from 1), an optional daily count target (e.g. 3번 채우면 완료), postpone (내일로 미루기 or a date you pick; a recurring item moves only that one occurrence), one or more reminder times a day (Web Notifications API + an in-app alert); notifications carry ✅ 완료 / ❌ 실패 buttons, and tapping one opens a sheet to postpone to a chosen date. Any day can also be marked 실패 (failed), shown as ❌ in the habit tracker and the calendar feed, optional start ~ end time
- **Local demo mode** – if no Supabase keys are set, the app runs with data saved in that browser only

## 1. Supabase setup
1. Create a project at <https://supabase.com>.
2. **SQL Editor → New query →** paste all of [`supabase/schema.sql`](supabase/schema.sql) → **Run**. This creates the tables, Row Level Security policies, and Realtime publication.
3. **Google login**
   - In Google Cloud Console → APIs & Services → Credentials, create an **OAuth client ID** (Web application).
     - Authorized redirect URI: `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`
   - In Supabase → **Authentication → Sign In / Providers → Google**, turn it on and paste the Client ID and Secret.
4. In Supabase → **Authentication → URL Configuration**:
   - Site URL: your production URL (e.g. `https://your-app.vercel.app`)
   - Redirect URLs: `http://localhost:3000/auth/callback` and `https://your-app.vercel.app/auth/callback`
5. Copy the keys: **Project Settings → API** → Project URL and the `anon` (or publishable) key.

## 2. Run locally
```bash
cp .env.example .env.local   # then fill in the two values
npm install
npm run dev                  # http://localhost:3000
```

## 3. Deploy (GitHub → Vercel)
```bash
git add . && git commit -m "Initial app" && git push
```
1. At <https://vercel.com/new>, import the GitHub repo (the framework is detected as Next.js).
2. Add the **Environment Variables** `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, then click **Deploy**.
3. Add the Vercel URL to Supabase's Site URL / Redirect URLs (step 1.4).

## 4. Install as an app
- **Android (Chrome):** open the site → ⋮ menu → **홈 화면에 추가 / 앱 설치**
- **PC (Chrome/Edge):** click the install icon in the address bar
- The in-app **설정 → 앱 설치** section has the same guide plus an install button.

## Google Calendar sync (Android widget)
설정 → **구글 캘린더 연동 · 위젯** → *구독 주소 만들기* creates a private iCal feed (`/api/calendar/<token>.ics`) with all todos & habits. Recurring items are sent as repeat rules (RRULE), so they show for their whole lifetime with no date range limit; ✅ completion marks cover the last 365 days. Subscribe to it in Google Calendar and use Google Calendar's Android widgets. The feed is read-only, and Google refreshes subscribed calendars only every few hours.

## Notes
- Reminders fire while the app or tab is open or running in the background. A missed reminder still fires if you open the app within 15 minutes. True server push with the app fully closed would need Web Push (VAPID) and a scheduled job. That is not included.
- Notification buttons: Chrome shows at most two buttons, so 연기 is reached by tapping the notification itself. When signed in, 완료 / 실패 are saved via `/api/reminder-action` even if the app window is gone.
- Icons can be regenerated with `node scripts/generate-icons.mjs` (requires Playwright).

## Project layout
```
src/app/(app)/        오늘(/), todos, habits, goals, calendar, settings pages
src/app/login         Google sign-in (or local demo mode)
src/app/auth/callback OAuth code exchange
src/proxy.ts          Session refresh + auth guard (Next 16 "proxy", formerly middleware)
src/components/       AppShell, ItemModal, GoalModal, ItemRow, providers (data/realtime, settings, toasts)
src/lib/              recurrence engine, date utils, Supabase/local repositories, PWA helpers
public/               manifest.json, sw.js, icons/
supabase/schema.sql   Database schema + RLS + realtime
```
