# rooost: context for agents

rooost is a calm Kanban board with a time tracker on every card, plus a "You" page that shows where the time went: a yearly heatmap, time per tag, deadlines and a calendar. It is a client-only single-page app: **React 19 + TypeScript + Vite + dnd-kit**, with optional **Supabase** cloud sync. It is live at https://rooost.vercel.app/. Read `README.md` for the features from a user's point of view.

## Commands

`npm run build` (tsc + vite) and `npm test` (vitest) are the only checks.

- **Vitest tests cover only the pure logic** in `src/board/*.test.ts` (builders in `testWorkspace.ts`). There is no linter or formatter config. Run both `npm run build` and `npm test` to check a change. tsconfig is `strict`, with `noUnusedLocals` and `noUnusedParameters`, so unused imports break the build.
- The code style seen in the files is Prettier-like: 2-space indent, single quotes, trailing commas and lines up to about 110 characters.
- Git: this is a fork. Changes reach the live site when the upstream owner pulls them, and the Supabase project belongs to upstream, so database changes go in `supabase/*.sql` for them to run.
- Add `?sample` to the URL to load a filled-in demo workspace that is never saved and has cloud sync turned off.

## Data model (`src/board/types.ts`)

Read `src/board/types.ts` for the types. `Workspace` holds `labels, boards, sessions, timer, skills, goals, finishedArchive`.

**Skills, XP and goals** (full spec and edge-case decisions: `docs/gamification-plan.md`):
- **XP and goal progress are never stored.** `xp.ts` and `goals.ts` work them out from cards, sessions and `finishedArchive`. Only links, skills, goals and `celebratedLevel`/`celebrated` are saved.
- **Live data wins over snapshots.** A card's current skills, tags and goals count while it exists, and the snapshot on the session or archive record counts once it's deleted.
- **Effective skills = the card's own `skillIds` ∪ skills linked from its tags** (`SkillIndex`). Archived skills keep their XP; deleted ones drop out.
- **`finishedArchive`** is written in `workspaceReducer` (`archiveFinished`) whenever a card that was in Done disappears. A card leaving Done just stops counting.
- **Celebrations only follow local actions.** `useWorkspace` bumps `generation` on every `replaceAll`, and the next check only sets the baseline. Bookkeeping goes through `dispatchQuiet`, so an open Undo offer stays.

**Logged time, habits and weekly streaks** (ideas and status: `docs/feature-ideas-v2.md`):
- **Hand-entered time is an ordinary `Session`** with `manual: true` (`manual.ts`, actions `addSession` / `updateSession`). Card-less time has `free: true`, `boardId: 'free'` (`FREE_BOARD_ID`) and a made-up `cardId: 'free-<id>'` that matches no card. It behaves like a deleted card's session, so older app versions can still read it. Never use an empty or null cardId.
- **Habits** keep one `CheckIn` per tap or entry, never a running total (`habits.ts`). A day's value is the sum of its check-ins, or the latest one for number habits. A met day is a `'habit'` `WorkEvent` worth `HABIT_XP` (5). Habit events are not tasks: code that branches on `event.kind` must not treat "not time" as "task".
- **Weekly consistency** (`consistency.ts`) is worked out from active days (any `WorkEvent` day) and `workspace.rest`. Nothing is stored, including rest tokens. The current week is never "missed".
- **The away prompt** (`useAway.ts`) compares a `rooost.lastSeen` heartbeat with the running timer. It must stay disabled until the workspace has loaded, or the first heartbeat hides the gap.

**Profile, journal and year plan** (`profile.ts`, `yearPlan.ts`, `ProfilePage.tsx`; plan in `docs/social-plan.md`):
- **`workspace.journal` and the rest of the profile are private.** Circles see only your profile name and emoji, and the widget summary has neither.
- **There is one daily entry per day,** found with `entryForDay`, where the latest `updatedAt` wins. Written days count as active days for the weekly streak (`journalDays`).
- **`planYear` is pure and reuses things by name** (`sameName`, archived skills included). It reports anything past a limit as `'limit'` and never drops it silently. It's applied as one `applyYearPlan` action, so a single undo takes it all back.
- **The view slider has 3 positions** (`.views` at 300% width). The small Timeline/Calendar slider overrides it back to 2.

**Circles** (`social.ts`, `socialCloud.ts`, `useCircles.ts`, `CirclesPanel.tsx`, `CircleDialog.tsx`, `supabase/social.sql`):
- **The database enforces the rules,** not the app: RLS plus SECURITY DEFINER functions (`ensure_profile`, `create_circle`, `invite_by_code`, `accept_invite`, `leave_circle`). Joining always needs the invitee to accept. `invite_by_code` answers 'sent' for unknown codes, so codes can't be probed.
- **Only numbers leave the device:** your name and emoji, this week's `WeekStats` (only with `share_stats` on), and your contribution to each shared goal. Never card titles, the journal or the bio.
- **Which skills count toward a shared goal** is kept in `workspace.circleLinks` (synced, not exported), so every device publishes the same number. No skills means all your work counts.
- **Nothing loads until the Profile tab is first shown,** and nothing is published during the sample or preview.
- **The weekly board ranks active days, then XP, for the current Monday only.** Only places 1–3 get a number; nobody is shown as last (`rankWeek`).
- **Realtime channel names must be unique per subscription** (`circle-<id>-<uid>`). Chat and Notes swap faster than an old channel closes.

**Widgets** (`?widget` page, `widget.ts`, `widgetCloud.ts`, `useWidgets.ts`, `supabase/widget.sql`):
- **Widgets never write the workspace.** The app writes a small `WidgetSummary` to `widget_summaries`. Widgets read it with `widget_feed(token)` and ask for changes with `widget_submit(token, action)`, which go into `widget_inbox`.
- **The app applies the inbox itself.** It deletes the rows it's taking (so two tabs can't both apply one), checks each with `readWidgetAction` (inbox rows are untrusted), turns it into ordinary actions with `planWidgetAction`, and dispatches them.
- **Applying a request twice must do nothing.** The request id becomes the card or check-in id. A request older than the running timer must never stop or replace it.
- **Tokens are 32 random bytes in the URL fragment (`/?widget#t=…`).** Only their SHA-256 is stored. Widgets can add and change things, never delete.
- **Adding a widget action** means updating the `WidgetAction` type, `readWidgetAction`, `planWidgetAction`, `withPending`, and the allowed list in `widget_submit` in `widget.sql`.
- **The SQL runs on the upstream owner's Supabase project.** If it isn't there yet, the app shows "not set up" (`WidgetsNotSetUp`).

Rules that hold everywhere:
- **Cards live in `board.cards`. Their order and column come from `column.cardIds`.** Each card id must sit in exactly one column. The validators in `repository.ts` and `transfer.ts` enforce this.
- **The Done column** is the column with `done: true`. Older data falls back to the last column (`doneColumnOf`), and `withDoneColumn` writes the mark into the data. It cannot be deleted. New columns are added in front of it.
- `doneAt` is set when a card enters Done and removed when it leaves (`markFinished` in reducer.ts, which runs for every action that has an `at`). The You page uses it to show "finished today".
- **Sessions copy titles and labelIds**, so history survives deleting a card or board. Time per card comes from adding up sessions (`secondsByCard`). Cards do not store their own time.
- Sessions shorter than `MIN_SESSION_SECONDS` (10) are dropped. Starting a timer stops the one already running. A timer stops itself when its card reaches Done or is deleted (an effect in useWorkspace.ts).
- Dates are **local** `YYYY-MM-DD` strings (`dates.ts`), never UTC ISO strings. Times are epoch milliseconds.
- Ids come from `uid()`, which uses `crypto.randomUUID`.

## State and data flow

1. `App` calls `useWorkspace(localRepository)`, which gives `{ workspace, dispatch, dispatchWithUndo, toast, ... }`.
2. **Every change goes through an action in `reducer.ts`.** Changes to one board are wrapped like this: `dispatch({ type: 'board', boardId, action })`. In App this is the `boardDispatch` callback.
3. Timestamps are passed in through the action (`at: Date.now()`), so the reducers stay pure. The same applies to new ids (`sessionId: uid()`).
4. `dispatchWithUndo(action, message)` saves the whole previous workspace in the toast. Undo puts that snapshot back with `replaceAll`. Use it for destructive actions.
5. Saving: the workspace is written to localStorage key `rooost.workspace.v1`, 250 ms after the last change, and again on `pagehide`. Saving pauses during the sample preview and while `savingPaused` is set.
6. Contexts provided in App: `TimerContext`, `LabelsContext`, `ContextMenuContext`. Components read these instead of receiving props passed down through many levels.
7. The view that is not shown (boards or you) is wrapped in a memo called `WhenShown`, so it skips re-rendering.

**To add a feature that changes data:**
1. Add an action type to `BoardAction` or `WorkspaceAction`.
2. Handle it in `changeBoard` or `workspaceReducer` without mutating anything.
3. If the action needs the time, include `at` in it.
4. Dispatch it from App or a component.
5. If you add a field to the model, update **three places**:
   - the type in `types.ts`
   - `withCurrentFields` in `repository.ts`, to fill in the new field when older data is loaded
   - `readCard`, `readBoard` or `readSession` in `transfer.ts`, to validate imports. Bump `FORMAT_VERSION` if the change breaks old files (it's 6 now).

## Persistence and sync

- **localStorage keys:**
  - `rooost.workspace.v1` (the data)
  - `rooost.workspace.unreadable` (keeps data that failed to parse)
  - `rooost.workspace.before-sync` (a backup made before "use cloud" replaces local data)
  - `rooost.sync.v1` (`{ userId, version, dirty }`)
  - `rooost.theme`, `rooost.onboarded`, `rooost.planView`, `rooost.gamify`, `rooost.lastSeen`
  - Older keys `rooost.board.v1` and `roost.board.v1` are migrated when the app loads.
- **Supabase** (`cloud.ts`, `supabase/schema.sql`): one row per user in `workspaces(user_id, data jsonb, version, updated_at)`, protected by RLS.
  - Sign-in uses an email one-time code (`signInWithOtp` + `verifyOtp`), protected by a Turnstile captcha.
  - Writes use optimistic concurrency: `update ... where version = expected`. If no row is updated, someone else saved first, which counts as a conflict.
  - The URL, publishable key and Turnstile key are hard-coded fallbacks, and the env vars `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_TURNSTILE_SITE_KEY` override them. In dev the Turnstile key is Cloudflare's test key, which always passes.
  - `@supabase/supabase-js` is **dynamically imported** so it stays out of the first download. Keep it that way.
- **`useCloudSync`:**
  - `reconcile()` runs on sign-in, on window focus or visibilitychange, and when the browser comes back online.
  - If there is no remote row, it inserts the local workspace.
  - The first time a device links to an account: if local data is empty it takes the remote copy. If both copies are the same it just links. Otherwise it shows a `first-link` choice.
  - When the remote version is newer and there are local changes not yet sent, it shows a `conflict` choice: merge (`mergeImport`), use the remote copy, or keep the local one.
  - Local changes are pushed 1.2 s after they happen.
  - `activeBoardId` is kept per device and is never taken from the remote copy.
- **Import** (`mergeImport`) only ever adds data:
  - Boards whose ids clash get new ids.
  - Duplicate titles get " (copy)".
  - Sessions that already exist are skipped.
  - Tags with the same name are merged into one.
  - An empty starting board is replaced.

## UI conventions

- Plain CSS classes, BEM-like (`column--skeleton`, `cal-chip`, `tl-bar`). Use the CSS variables, not literal colours, and check that both themes look right.
- Board colours: `green purple blue orange pink teal`. Tag colours: `yellow orange red pink purple blue teal green`.
- Drag and drop uses dnd-kit `useSortable` for cards, columns, board tabs and tags. BoardView takes a snapshot when a drag starts and puts it back with `{ type: 'replace' }` if the drag is cancelled.
- Dialogs use the native `<dialog>`. Keyboard shortcuts are ignored while a `dialog[open]` exists or while the user is typing.
- Shortcuts:
  - `N`: new card
  - `/`: search
  - `Space` on a card: pick it up and move it with the arrow keys (dnd-kit keyboard sensor)
  - `Enter` on a card: open it
- Right-click menus are built in `App.tsx` (`cardMenu` etc.) and drawn by `ContextMenu.tsx`.
- Stale timer: 3 h after the last check (`checkedAt`), `StaleTimerDialog` asks "still working?". `keepTimer` resets the check.
- On a first visit a sample workspace is shown along with `Tour`, then your own workspace comes back (`beginPreview` and `endPreview`).
- Layout responds to `useIsPhone()` and the narrow-screen CSS at the end of styles.css.
- Comments and UI text are written in plain, friendly English, and comments explain *why*. Follow the same tone.

## Gotchas

- `App.tsx` is large and holds most UI state and handlers. Search it before adding new state somewhere else.
- `findCard` searches every board. Card ids are unique across the whole workspace, and moving a card to another board keeps its id, so its sessions stay linked.
- Do not store derived totals. Work them out from `sessions` with `stats.ts`. `withRunningTimer` adds the running timer as a live session.
- `useNow(intervalMs)` drives the ticking clocks. Pass `null` to stop it.
- `localStorage` access is wrapped in try/catch everywhere because storage can be blocked. Keep doing that.
- Cloud data is limited to under 5 MB by a database check, and imports are limited to 4 MB.
