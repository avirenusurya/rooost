# rooost v2: feature ideas

Status: **steps 1–3 of the build order are built** (A1, A3, A4, A8, B1, B8). Everything else is still a brainstorm. See "Build notes" at the end. This builds on the skills, XP and goals system (`gamification-plan.md`).

**The thesis:** don't make rooost louder, make it easier to come back to. Research on gamification finds small positive effects (Hamari et al. 2014; Sailer & Homner 2020). Expected rewards can crowd out real interest (Deci, Koestner & Ryan 1999). Broken streaks make people quit (Silverman & Barasch 2023). So every idea here aims at one of three things:

1. **Less friction** to log something.
2. **Forgiveness** after a bad day or week.
3. **Insight** you couldn't get without the data.

Citations are from memory and weren't checked while writing this. Verify a paper before quoting its numbers.

Each idea has a size: **S** ≈ a day, **M** ≈ 2–4 days, **L** ≈ a week or more. Each also lists the decisions and edge cases that matter most. The full edge-case pass happens when an idea is picked for building, as in the gamification plan.

---

## A. Simple tracking: log anything in seconds

Today you can only track time by running a timer on a card. A lot of life doesn't fit that: a run you forgot to time, 8 glasses of water, how you slept. These ideas widen what can be tracked without adding cards for everything.

### A1. Add time after the fact (S)
Log "45 min on *Design homepage* yesterday" without having run a timer. Today there is only `deleteSession`, so nothing can be added after the fact.
- This adds a new action, `addSession`, that writes the same `Session` a timer would. Stats, XP and goals then work with no changes.
- **Overlaps.** A manual session that overlaps a real one is allowed, but you're warned ("overlaps 30 min you already tracked"). Day totals then don't double-count the overlap.
- **Limits.** No future times. At most 24 h per day per session. A session that crosses midnight is split like any other.
- **Editing.** Tapping a session in the day log edits its start and end. That's undoable, and the session keeps its id.

### A2. Quick log bar (M)
A command line on `/` or `L`:
- `30m run #health`
- `+1 book`
- `water 3`
- `2h design homepage yesterday`

It parses a duration, a count, a #tag or skill, a card title (fuzzy matched) and a day word.
- The parse result is shown live before Enter ("45 min → *Design homepage* · Craft · today"), so nothing is guessed silently.
- An unknown card name offers to "create a card in Done" or "log to skill only" (see A3).
- A count with a goal name (`+5 km`) goes to that manual goal's entries.
- **Hard rule:** the parser is a pure function, `parseLog(text, workspace, now)`, with its own tests. It's the easiest place for bugs to hide.

### A3. Card-less time (S)
Allow time logged against a **skill or tag only**, with no card: "30 min of guitar". This becomes a `Session` with `cardId: null` and a snapshot title.
- XP counts. Goals that count by skill or tag count it. Goals that count by linked cards don't.
- Heatmap and day log show it under a "No card" heading.
- **Import and validation.** `readSession` must accept a `null` cardId, and older apps reject it. Bump `FORMAT_VERSION` to 5.

### A4. Habits / check-ins (M)
Tiles for recurring things that aren't tasks: *Meditate*, *Read 10 pages*, *Water ×8*, *No sugar*. Each habit has:
- A **kind**: yes/no, count (with a daily target), or number (weight, sleep hours).
- A **schedule**: daily, weekdays, or N times a week.
- An optional skill. Hitting the daily target earns a small, fixed XP, at most 5 XP per habit per day, so it can't outweigh real work.
- One tap logs it. Long-press, or a second tap, undoes it.

Decisions:
- **Stored as events.** Check-ins are stored as `{ habitId, day, value, at }` and never as a running total, the same rule as sessions.
- **A missed day is never shown as "failed".** It's simply empty. Consistency is measured weekly (see B1).
- **Archiving vs deleting.** Archiving keeps the history. Deleting asks first, is undoable, and removes the XP.
- **Logging past days.** You can log the past 7 days. Older days are read-only, which stops someone quietly rewriting a streak.
- **Day boundary.** A check-in belongs to the local day it was made for, not the day it was entered.

### A5. Daily mood and energy (S)
A one-tap 1–5 "How was today?" plus an optional energy score. It's shown on the You page and colours the day log.
- The value of this comes from **C1 patterns**, like "you rate days with 3h+ of Craft higher".
- It's optional and never nags: one gentle prompt, at most once a day, only when you stop your last timer after 5pm.

### A6. Focus rating on stop (S)
After a session over 15 min, show an optional "How focused? 1–5" (three taps, skippable). This lets charts show **quality**, not just hours, so hours don't become the only thing worth chasing (Goodhart's law).
- Stored on the session as `focus?`. A session with no rating is left out of focus charts, never counted as 0.

### A7. Pomodoro / interval mode on the timer (S)
Optional intervals for the card timer: 25/5 or 50/10, with a quiet chime and a break countdown.
- A break pauses nothing and logs nothing. Time on the card is still the real session.
- Evidence for fixed-length breaks is mixed (Biwer et al. 2023 found self-chosen breaks about as good), so this stays an option, never the default.

### A8. Idle and forgotten-timer guard (S)
This extends the existing stale-timer dialog. If the tab was hidden or the computer slept for more than 20 min while a timer ran, then on return it asks: "Keep the 47 min, or keep only up to when you left?"
- It uses the `visibilitychange` and `pagehide` timestamps already used for saving. No new permissions are needed.

### A9. Quantities on cards (S)
A card can carry a number and unit ("5 km", "30 pages"). When it's finished, the number flows into manual goals with the same unit (instead of a flat `perCard`).
- If the units don't match exactly, nothing flows to that goal, and the card sheet says so.

### A10. Recurring cards (M)
"Every Monday", "1st of the month", "3 days after done". When a recurring card is finished, a fresh copy is created in the first column with its due date moved forward.
- The finished copy stays as history (XP, archive). The new one gets a new id.
- Deleting the template asks "stop repeating?"
- Copies are made only when a card is finished, never in the background, so sync can't create duplicates.

---

## B. Consistency: make it easy to come back

### B1. Forgiving weekly streaks with rest tokens (S)
- **Research:** a small allowance for slips helps people persist (Sharif & Shu 2017, "emergency reserves"). In Lally et al. (2010), habits took a median of ~66 days to form, and missing one day didn't change the outcome.
- **Replaces** the strict daily streak in `stats.ts` with weekly consistency: "active on 4 of 7 days" per skill, habit or overall. The weekly target is set per item (default 3).
- You earn 1 rest token every 2 good weeks, holding at most 3. A missed week uses a token automatically, and the streak continues.
- **Copy:** never "streak lost". When the streak does reset, show "Fresh start: your best was 9 weeks."
- **Edge cases:**
  - It's calculated from sessions and check-ins, never stored, so undo, import and sync stay correct.
  - Tokens are calculated too: replaying history gives the same result.
  - The current week is never counted as missed until it ends.

### B2. "Never miss twice" nudge (S)
A missed day isn't mentioned at all. When yesterday was also empty, a calm line appears at the top of the board: "Yesterday was quiet. 10 minutes on anything counts today." No red, no counts.

### B3. Fresh-start moments (S)
- **Research:** people are more likely to start on goals at time boundaries like Mondays, a new month or a birthday (Dai, Milkman & Riis 2014).
- On a Monday, the 1st of a month, a new quarter, or a birthday you've set, show one optional card. Example: "New month. *Run 500 km* is 62% there. Pick 3 cards for this month." The picked cards get a "this month" pin.
- It shows once per boundary per device, and is dismissed forever by a "don't show these" toggle.

### B4. When/where plans on cards (S)
- **Research:** implementation intentions (Gollwitzer & Sheeran 2006 meta-analysis, a medium-to-large effect).
- An optional **When?** field ("after lunch, at desk"). Cards with a plan for today appear in a **Today** strip above the board.
- The field is free text. Only a time-of-day word, if present, is used to sort the strip.

### B5. Next step on stop (S)
- **Research:** a concrete plan for an unfinished goal stops it nagging at you (Masicampo & Baumeister 2011).
- When you stop a timer on a card that isn't done, an optional "Next step:" note is saved to the card, shown on its face, and cleared when the card is finished.
- If you leave it blank, nothing happens. No second prompt.

### B6. End-of-day reflection (S)
- **Research:** a few minutes of written reflection improved performance in a field study (Di Stefano et al. 2014). Small wins drive motivation (Amabile & Kramer 2011, "progress principle").
- When you stop your last timer after 5pm, a "What moved forward today?" box appears, pre-filled with the cards you finished and the hours per skill. One line is enough.
- It's saved to the day log, appears in the yearly review, and is searchable.
- It combines with A5 into one prompt, never two.

### B7. Temptation bundling note (S)
- **Research:** Milkman, Minson & Volpp 2014.
- A per-skill or per-tag note, e.g. "podcast only during Admin". It's shown as a small line when a timer starts on a matching card. That's all it does.

### B8. Quiet hours and rest days (S)
Mark days off (weekends, holidays). They never count against weekly consistency, pace or streaks, and goal pace skips them.
- Pace then uses working days, not calendar days.

---

## C. Goals and progress that feel closer

### C1. Halfway framing (S)
- **Research:** early on, seeing what you've done motivates more. Past the middle, seeing what's left motivates more (Koo & Fishbach 2012). People speed up near a goal (Kivetz et al. 2006).
- Goal text switches from "18 done" to "12 to go" past 50%. The last 10% of the bar gets a subtle highlight.

### C2. Milestones (S)
A yearly goal is automatically split into quarterly (or monthly) checkpoints, each with its own small banner. "Q2: 125 of 125 km ✓" feels closer than "500 by December".
- Checkpoints are worked out from the goal's window (from `startDay`), not stored. A goal created mid-quarter gets a shorter first checkpoint.

### C3. WOOP on goals (S)
- **Research:** mental contrasting with if-then plans (Oettingen).
- Two optional fields in the goal dialog: "What's most likely to get in the way?" and "If that happens, I will…". When a goal falls behind pace, the detail view shows **your own** if-then plan instead of a generic warning.

### C4. Estimates with your personal factor (M)
- **Research:** people consistently underestimate task length, the planning fallacy (Buehler, Griffin & Ross 1994).
- An optional estimate on a card ("≈2h"). After 10 finished cards with estimates in a skill or tag, rooost shows "You usually take 1.6× your estimate on Design cards". New estimates on matching cards then show a "realistic" number next to them.
- The factor uses the median, not the mean, so one 10× card doesn't skew it. Cards with no tracked time are left out.

### C5. Self-set commitments (S)
- **Research:** self-imposed deadlines beat having none (Ariely & Wertenbroch 2002).
- "Commit" a checkpoint or a card's due date. A committed date can't be moved for 24 h, which leaves room for honest mistakes. The yearly review shows commitments kept versus moved.

### C6. Goal templates (S)
Starter goals with sensible targets: "Read 12 books", "Run 300 km", "Ship 50 tasks", "100 hours of a skill". Each pre-fills metric, unit and sources.

---

## D. Insight: things only your data can tell you

### D1. Personal patterns (M)
Three plain sentences on the You page, refreshed weekly. For example:
- "Your focused work peaks 9–11am."
- "Tuesdays are your most productive day."
- "Writing cards take 2× longer after 8pm."
- "Days with a check-in for *Walk* have higher mood." (needs A4 and A5)

This is the "discovery" stage of personal informatics (Li, Dey & Forlizzi 2010).
- **Thresholds.** A pattern is shown only with enough data (≥ 4 weeks and ≥ 20 sessions in each group being compared) and a real difference (≥ 25%).
- **Wording.** It says "tends to", never "causes".
- **Limit.** At most 3 at a time.

### D2. Balance vs values (S)
Once a quarter, you rank how much each skill matters to you. A chart puts that next to where the time actually went: "Health is #1 for you but got 6% of your time." Goals that fit your values get more effort (Sheldon & Elliot 1999).

### D3. Year wrapped (M)
A December review built from what exists:
- top skills
- longest focus session
- best week
- goals met and missed
- your reflection lines
- level-ups

It's a sequence of full-screen cards, and the last one can be exported as an image. It's built from the "2026 in review" already there.

### D4. Weekly review (S)
Every Sunday or Monday, an optional 5-step flow:
1. What got done.
2. Hours per skill compared with last week.
3. Goals on or behind pace.
4. Pick the top 3 for next week.
5. One-line reflection.

It reuses B3's card and C1's text.

### D5. Time-of-day heatmap (S)
A 7×24 grid of when you actually work. It's a pure function of sessions and fits next to the yearly heatmap.

### D6. CSV export (S)
Sessions, check-ins and finished cards as CSV, for spreadsheets. This is alongside the JSON backup, not instead of it.

---

## E. Low-friction extras

- **E1. Keyboard-first (S).** Shortcuts: `T` start/stop the timer on the focused card, `L` quick log, `H` habits, `G` goals.
- **E2. Pin a card to the tab title (S).** The browser tab shows "⏱ 0:42 Design homepage" while a timer runs. It's partly there already. Make it consistent.
- **E3. Installable PWA plus offline (M).** Adds a manifest and a service worker. The data already lives in localStorage, so offline mostly works already. Main risk: a stale cached app version. Show "new version, reload".
- **E4. Home-screen quick actions (S, needs E3).** "Start last timer", "Quick log", "Check in".
- **E5. Calendar export (M).** A read-only `.ics` of due dates and committed checkpoints.

---

## Deliberately not building

- **Leaderboards or social comparison.** They reward showing up and comparing, not the work.
- **Loot boxes and random rewards.** They hook people, and they go against the calm brand.
- **Punishing copy.** No "streak lost!", no red "behind pace!" alarms. These are what make people quit after a bad week.
- **XP for opening the app or for habits beyond the small cap.** Real work must stay the main source.
- **Notifications that pull you back to the app.** Prompts appear only inside the app, after you take an action.

---

## Data model additions (if all are built)

```
Session   += cardId: string | null (A3), focus?: 1..5 (A6), manual?: true (A1)
Card      += when?: string (B4), nextStep?: string (B5), estimateSecs?: number (C4),
             quantity?: { value, unit } (A9), repeat?: RepeatRule (A10), commitDue?: true (C5)
Goal      += obstacle?, ifThen? (C3), committed checkpoints (C5)
Workspace += habits: Habit[], checkIns: CheckIn[] (A4),
             days: Record<YYYY-MM-DD, { mood?, energy?, note?, rest? }> (A5, B6, B8)
Skill     += bundleNote? (B7), importance? per quarter (D2)
```

Every addition follows the three-place rule in `CLAUDE.md`: update the type, add a default in `withCurrentFields`, and validate it in `transfer.ts`. A3 and A4 bump `FORMAT_VERSION` to 5. All streaks, tokens, patterns and factors are **calculated, never stored**.

## Recommended build order

| # | What | Why first | Size |
|---|---|---|---|
| 1 | **A1 Add time after the fact** + **A8 idle guard** | Fixes the biggest gap in tracking: forgotten timers | S+S |
| 2 | **B1 Forgiving weekly streaks** + **B8 rest days** | Biggest effect on coming back; replaces the strict streak | S+S |
| 3 | **A4 Habits** + **A3 card-less time** | Opens tracking to everything that isn't a task | M+S |
| 4 | **A2 Quick log bar** | One box to log time, counts and habits | M |
| 5 | **B5 Next step** + **B6 reflection** + **A5 mood** | One gentle end-of-session or end-of-day prompt | S |
| 6 | **C1 halfway framing** + **C2 milestones** + **C3 WOOP** | Goals feel closer and talk back with your own plan | S |
| 7 | **D4 Weekly review** + **B3 fresh starts** | Turns the data into a ritual | S+S |
| 8 | **C4 estimates**, **D1 patterns**, **D5 time-of-day** | Insight, once there's enough data | M |
| 9 | **D3 Year wrapped**, **E3 PWA**, rest of E | Polish and reach | M |

Steps 1–3 alone make rooost a general life tracker rather than only a task board, without making it louder.

## Build notes (steps 1–3)

Built: A1 (add time after the fact, plus edit), A3 (card-less time), A4 (habits), A8 (forgotten-timer check), B1 (weekly streaks with rest tokens), B8 (rest days). The backup format is now **v5**. Tests are in `src/board/tracking.test.ts`.

Differences from the plan above:
- **A1 overlaps:** you're warned, but overlapping time counts twice in day totals. Merging overlaps everywhere wasn't worth the risk, and the warning makes it a deliberate choice.
- **A1 entry points:** the card's right-click menu ("Log time…"), the board's ··· menu, and "Log time" in the You page's day log. Click a logged entry to edit or delete it. The card sheet has no button yet.
- **A3 storage:** card-less time uses `boardId: 'free'` and a made-up `cardId`, not `null`, so older app versions still read it and no session field changed type.
- **A4 habit days:** each habit can be filled in for the last 7 days through the day picker at the top of the panel. Older days are read-only. Count habits use +1/−1 taps, and a day never goes below 0.
- **A8 detection:** this uses a once-a-minute heartbeat, not page visibility. Working in another app with the timer running is normal and must never trigger it. Only a sleep or a closed tab does.
- **B1 header:** the old daily streak is gone everywhere. The page header now shows the weekly streak.
- **B8 goal pace:** rest days count only toward weekly consistency. Goal pace still uses calendar days. Changing that also means changing the pace chart, so it waits for a goal-focused step.
