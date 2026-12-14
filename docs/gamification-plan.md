# Skills & XP: the gamification plan

Status: **built (v1 + charts + yearly goals).** Every edge case below comes with a decision. See "Build notes" at the end for where the build differs from this spec.

## 1. The idea in one paragraph

You create a few **skills**: the areas of your life you want to grow, such as *Health*, *Career*, *Craft* or *Mind*. You link cards to skills. When you **finish** a linked card, or **track time** on it, that skill gains **XP**, and enough XP takes the skill up a **level**. The You page shows each skill growing over time. It stays calm: Progress charts show how things are going week by week, and **yearly goals** ("Run 500 km", "200 h of Spanish") fill up as linked work counts toward them. XP never decays, nothing punishes you, and the game layer can be switched off.

## 2. Guiding principles (they settle most edge cases)

1. **XP is worked out from the data, never stored.** It comes from cards, sessions and a small archive. This is the same way hours already work (`stats.ts`). Undo, sync, import and deletes stay correct without extra bookkeeping.
2. **History survives deletion.** Finished cards and sessions keep a snapshot of their skills, the same way sessions already keep `boardTitle`, `cardTitle` and `labelIds`.
3. **Live data wins over snapshots.** While a card exists, its *current* skills count, including for its past sessions. Once it is deleted, the snapshot counts. Tag totals already work this way (`labelsByCard.get(id) ?? session.labelIds`).
4. **Undoing an action takes its XP back.** If a card leaves Done, its completion XP goes away. This means dragging a card back and forth earns nothing.
5. **No punishment.** No decay, no lost streaks and no red. This is a calm app.
6. **An honest tool, not an anti-cheat system.** The only cheater is yourself, so the guards are light and only block accidental inflation.

## 3. Features: v1 (MVP)

### F1. Skills
- A skill is `{ id, name, color, icon?, tagIds, archived?, celebratedLevel }`.
- There are at most **12 active skills** (the same limit as tags). Names are 1–24 characters and **unique ignoring case**. The colour comes from `LABEL_COLORS`, and the icon is one optional emoji.
- The new **Skills manager** works like `TagManager`: create, rename, recolour, set an icon, reorder by dragging, archive and delete. It opens from the ··· menu and from the You page.
- **Starter picks:** the first time the manager opens, it offers chips (Health, Mind, Career, Craft, Relationships, Money). Nothing is created until you tap one. Skills are **not** added to existing workspaces automatically.

### F2. Linking cards to skills
- `card.skillIds`: you pick **up to 3** skills on a card yourself.
- **Tag → skill auto-link:** a skill can list tags (`skill.tagIds`). Any card that has one of those tags also counts toward that skill. This also counts **past** work, because sessions already store `labelIds`.
- **Effective skills of a card** = its explicit `skillIds` ∪ the skills linked from its tags. Duplicates and archived/deleted skill ids are removed. The limit of 3 applies only to the explicit picks.
- **Board default skills** (`board.defaultSkillIds`): these are **copied onto new cards** when the card is created. The link is not live, so changing the board default later does not change existing cards.
- Ways to link:
  - In the CardSheet, a skill picker. Skills that come from tags show as faded chips labelled "via Study" and can't be removed there.
  - A right-click "Skills ▸" submenu.
  - The skill icons on the card face, if icons are set (at most 3).

### F3. XP rules
| Source | XP | Notes |
|---|---|---|
| Tracked time | **1 XP per minute** (fractional, from `seconds/60`) | Every session counts, and the 10 s minimum already exists |
| Finishing a card | **10 XP** base | Counts while the card sits in Done |
| Checklist on a finished card | **+2 XP per ticked item, max +20** | Measured on the card as it is now (live) |

- **Splitting:** when a card has N effective skills, its XP is **divided evenly** among them. This differs on purpose from tags, which count fully toward each one: otherwise linking every skill would multiply XP. XP is stored as a float and shown rounded down.
- **Unlinked work** still counts toward **overall XP**, just not toward any skill. The You page shows a small hint, "12h of work isn't linked to a skill", that opens the manager.
- **The running timer** shows *pending* XP live as a lighter section of the bar. It becomes real XP when the timer stops.

### F4. Levels
- To reach skill level L you need a total of `50 · L · (L+1)` XP: level 1 = 100, level 2 = 300, level 5 = 1 500, level 10 = 5 500 (about 90 h), and level 20 = 21 000.
- **Overall level** uses `150 · L · (L+1)` on total XP, including unlinked work.
- A level is worked out from XP, so it can **go down** if you unlink cards or delete sessions. That is honest and simply happens quietly.
- **Level-up moment:** a celebration plays only when a level goes **above `skill.celebratedLevel`**, and then `celebratedLevel` is raised. It never plays twice for the same level.

### F5. Feedback when you finish a card
- When a card enters Done, a small **"+24 XP · Health"** floater appears near the card. It is separate from the undo toast and never replaces it.
- Level-up uses an aria-live toast, "Health reached level 4", with a gentle animation. With `prefers-reduced-motion` there is no animation.
- When several levels are gained at once, one toast names the highest level reached.

### F6. You page: the Skills section
- The overall level and XP bar go in the header.
- Each skill gets a tile: icon, name, level, a progress bar to the next level (plus the pending live segment), total hours, tasks finished, and **this week's XP**.
- Archived skills sit in a collapsed "Archived" group.
- The unlinked-work hint (F3).

### F7. Off switch
- "Show skills & XP" is on by default and can be turned off. When it is off, all gamification UI is hidden, but linking data is still kept and XP is still calculated, so turning it back on loses nothing.
- **Decision:** the setting is stored per device in localStorage (`rooost.gamify`), like the theme.

### F8. Sample and tour
- The `?sample` workspace and the tour get 3–4 skills with some history, and the tour gets one step about skills.

### F9. Progress charts ("How's it going")
A new **Progress** section on the You page, under the skill tiles. It answers four questions:

| Chart | Question | Form |
|---|---|---|
| **XP per week, by skill** | "Am I putting in the work lately?" | Stacked bars, last 12 weeks (Monday-start, `mondayOf`). The current week shows its pending timer XP as a lighter segment. |
| **Growth over time** | "How far has each skill come?" | Cumulative XP lines, one per skill. Ranges: 3 months / 12 months / All. Level thresholds show as faint horizontal guides. |
| **Balance this month** | "Am I neglecting something?" | Horizontal bars of each skill's share of this month's XP, with last month as a thin marker. A radar chart was rejected because it is hard to read and to compare. |
| **Comparisons** | "Better or worse than before?" | One line of text: "This week 6h 20m · +18% vs last week · 14 tasks this month (11 last month)". The wording stays neutral: no red, no arrows pointing down in alarm. |

- **Built as hand-written SVG,** like `Heatmap` and `Timeline`. No chart library, which keeps the bundle small. Read the `dataviz` skill before building.
- Clicking a skill tile or legend entry **focuses** that skill: the other series fade out. Press Escape or click again to go back.
- Every chart gets a hidden text summary for screen readers and a "Show as table" toggle.
- All chart data comes from pure functions in `xp.ts` (`xpByWeek`, `cumulativeXp`, `shareByMonth`), so it can be tested.

### F10. Yearly goals and what counts toward them
A goal is something you want to reach **this calendar year**, such as "Run 500 km", "Finish 24 books", "200 hours of Spanish" or "Ship 6 side projects". Your work **counts toward** it.

**Goal shape:** title, year, **start day**, **metric**, target, optional unit, and **sources** (what counts).

**A goal runs from its start day to Dec 31.** The start day is the day you create the goal, and you can move it earlier, but not before Jan 1. Only work dated in that window counts, and pace is measured over the same window, so nothing is counted that the pace doesn't expect.

| Metric | Counts | Possible sources |
|---|---|---|
| `tasks` | Cards finished inside the window | Linked cards, tags, skills (any mix) |
| `hours` | Time tracked inside the window | Linked cards, tags, skills (any mix) |
| `xp` | XP earned within the year | Skills only |
| `manual` | Your own unit ("km", "books") | **Entries** you log (`{day, amount, note}`) **plus** finished cards from linked cards, tags or skills, each worth `perCard` units (default 1). "Read Dune" tagged *Reading* → +1 book. |

- **Three ways to count work, mixed freely.** A card counts if **any** of these match it:
  - **Linked cards:** a card has `goalIds` (up to 2). You set them from the CardSheet picker ("Counts toward") or the right-click menu.
  - **Tags:** every card carrying one of the goal's tags counts. "Whatever we tag it with": tag a card *Reading* and it counts toward "Read 24 books".
  - **Skills:** every card in the chosen skills counts. This uses the same effective-skills rule as XP, so tag auto-links work too.
- **Progress** is `sum of contributions dated inside the goal's year`. It can go **past 100%**, and the goal keeps counting.
- **Pace:** the expected amount by today is `target × (days passed since the start day ÷ days from the start day to Dec 31)`, counting both ends. Each goal shows one neutral line: "3 tasks ahead of pace", "On pace" or "12h to catch up". It also shows a projection: "At this rate: about 31 by Dec 31".
- **Reaching a goal:** a one-time celebration, recorded in `goal.celebrated`, so it never fires twice.
- **Where it lives:**
  - A **Goals 2026** section at the top of the You page, with one row per goal: progress bar, number, pace line.
  - Clicking a goal opens its detail: **a cumulative progress line plotted against the ideal pace line**, the contributing cards and sessions, and manual entries you can edit.
  - A Goals manager handles creating, editing, reordering, archiving and deleting.
- **The year turns over:**
  - Goals from past years become read-only under "2026 in review" (a collapsed section).
  - On Jan 1 you're offered "Set your 2027 goals" with a **Carry over** action. It copies the goal, resets progress (because progress is just the 2027-dated work) and relinks unfinished cards to the new copy.
- Goals **stay visible when the XP switch is off** (F7), because they are useful without the game. Only `xp` goals are hidden then.
- **Limit:** 10 active goals per year. Titles are 1–60 characters. The target is a number greater than 0. The unit is up to 12 characters.

## 4. Features: v1.1 and later (not in the MVP)
- **Weekly goals per skill** ("3 h of Health a week"), shown as a ring. Missing a goal shows nothing negative.
- **Quarterly goals and milestones** inside a yearly goal.
- **Skill streaks:** days in a row with XP in a skill (reuses `currentStreak`).
- **Achievements** (first finished card, 10 h in a skill, level 5, and so on), worked out from data like everything else.
- **Filter by skill or goal** on the board, and a skill filter for the heatmap and calendar on the You page.
- **On-time bonus**, which needs `card.dueSetAt` so that "set the due date to today, then finish" can't farm it.
- **A shareable "Year in review" image** (a summary of the year as a picture).

## 5. Data model changes

```ts
type Skill = {
  id: string; name: string; color: LabelColor; icon?: string;
  tagIds: string[];          // auto-link; ids may outlive the tag on purpose (see E14)
  archived?: boolean;
  celebratedLevel: number;   // highest level already celebrated
};

Card     += skillIds: string[]                 // explicit picks, max 3
Board    += defaultSkillIds?: string[]
Card     += goalIds: string[]                  // goals this card counts toward, max 2
Session  += skillIds?: string[]                // effective skills snapshot when the session ended
Session  += goalIds?: string[]                 // snapshot, same reason
Workspace+= skills: Skill[]
Workspace+= goals: Goal[]
Workspace+= finishedArchive: FinishedRecord[]  // finished cards that were deleted

type FinishedRecord = {
  cardId: string; boardId: string; cardTitle: string; boardTitle: string;
  doneAt?: number; skillIds: string[]; labelIds: string[]; goalIds: string[]; checkedItems: number;
};

type Goal = {
  id: string; year: number; title: string;
  metric: 'tasks' | 'hours' | 'xp' | 'manual';
  target: number; unit?: string;
  startDay: string;            // YYYY-MM-DD, defaults to creation day, never before Jan 1 of `year`
  sources: { cards: boolean; tagIds: string[]; skillIds: string[] }; // any mix; xp needs skillIds
  perCard?: number;            // manual only: units per finished matching card, default 1
  entries: { id: string; day: string /* YYYY-MM-DD */; amount: number; note?: string }[]; // manual only
  createdAt: number; celebrated?: boolean; archived?: boolean;
};
```

Goal progress follows the same rule as XP: **a card's live `goalIds` while it exists, and the snapshot once it's deleted.**

**The FinishedRecord archive is small on purpose.** Finished cards that still exist are read **live** from Done columns. A record is written **only when a finished card is deleted**: by `deleteCard`, `clearDone` or `deleteBoard`. Without it, Clear Done would wipe out XP. Clear Done already promises "Hours kept", and this extends the promise to XP.

### Effective skills (the only rule that matters)
```
liveCard(card)   = dedupe(card.skillIds ∪ skillsFromTags(card.labelIds)) − archived/deleted
session(s)       = card exists ? liveCard(card) : dedupe(s.skillIds ∪ skillsFromTags(s.labelIds))
archived(r)      = dedupe(r.skillIds ∪ skillsFromTags(r.labelIds))
```
Archived skills **keep** their XP and are only hidden. Deleted skills disappear from all results.

## 6. Edge cases and decisions

### Completing and un-completing
| # | Case | Decision |
|---|---|---|
| E1 | A card is dragged into Done, out again, and back in, over and over | Completion XP exists only while the card is in Done, so it counts **once**. No farming. |
| E2 | A card passes over Done during a drag, then the drag is cancelled | Live derivation follows the board. `replace` restores the snapshot, so nothing is left behind. The floater fires **only when the drag ends**, not during drag-over. |
| E3 | A finished card is moved back to In progress | It loses its 10 + checklist XP, with no toast. Its time XP stays. |
| E4 | A finished card is deleted, Done is cleared, or the board is deleted | A FinishedRecord is written, so the XP is kept. |
| E5 | …and then the user presses **Undo** | Undo restores the whole workspace snapshot, archive included, so nothing is counted twice. |
| E6 | Duplicate a finished card and finish the copy | `copyOfCard` already resets `doneAt` and checklist ticks, so the copy is a new task and earns its own XP. This is accepted. Empty copies earn only 10 XP. |
| E7 | Farming with empty cards (create, drag to Done, repeat) | Each is worth only 10 XP, about the same as 10 minutes of work. **Decision:** cards finished with **no tracked time and no ticked checklist items** give full XP for the first **10 per day**, then 0. This is shown in the floater as "+0 XP (quick-task cap)". |
| E8 | A card's skills change after it was finished | Live data wins, so its XP moves to the new skills. Snapshots only matter once a card is deleted. |
| E9 | Cards in Done from before this feature, without `doneAt` | They still count for completion XP, because XP doesn't need a date. "This week" figures use the existing approximate day from `finishedCards`, or leave the card out. |
| E10 | Cards cleared from Done before this feature | They cannot be recovered. Their **sessions** still give time XP through tag auto-links. This is stated in the release note. |

### Time and the timer
| # | Case | Decision |
|---|---|---|
| E11 | A timer is running when the card's skills change | The live rule applies. The snapshot is taken in `finishTimer` when the session ends. |
| E12 | A timer is left running overnight | The existing 3 h "still working?" dialog limits it. Deleting a session (already possible) removes its XP. No extra cap. |
| E13 | Pending XP from a running timer crosses a level threshold | **No celebration until the timer stops.** The bar shows the pending section going past full in a lighter colour. |

### Skills, tags and deleting
| # | Case | Decision |
|---|---|---|
| E14 | A tag that is auto-linked to a skill gets deleted | The skill **keeps the dangling tag id**, so past sessions and records with that tag keep counting. It no longer appears in the UI. Same idea as "titles are copied so history survives". |
| E15 | Deleting a skill | A confirm dialog says how much XP will be lost and suggests **Archive** instead. Delete removes the id from cards and boards, and `dispatchWithUndo` makes it undoable. Snapshots keep the dead id, which is filtered out. |
| E16 | Archiving a skill | It is hidden from pickers and stops getting new links. Existing links and XP are kept and shown in the Archived group. Unarchiving restores everything. |
| E17 | The 12-skill limit is reached | "New skill" is disabled with a hint to archive one. Archived skills don't count toward the limit. |
| E18 | A 4th explicit skill is picked on a card | The picker disables the other options at 3. Tag-linked skills don't count toward the limit. |
| E19 | A skill has the same name as a tag | This is allowed. They are different things. |
| E20 | A card has 0 effective skills | XP counts toward overall only, plus the unlinked hint. |
| E21 | Renaming or recolouring a skill | Applies everywhere immediately, because everything is derived. |

### Boards
| # | Case | Decision |
|---|---|---|
| E22 | A card is moved to another board | It keeps its `skillIds`. The target board's defaults are **not** applied. The live completion follows the card, as `doneAt` already does. |
| E23 | A board's default skills are changed | Only cards created after the change get the new defaults. |
| E24 | `moveCardToBoard` lands a not-finished card in a Done column whose title matches | It becomes finished now (`doneAt` is set by the existing logic) and earns XP. |

### Levels and celebrations
| # | Case | Decision |
|---|---|---|
| E25 | XP jumps on load, cloud sync, import, migration or undo | **No celebration.** The first calculation after any `replaceAll` only sets the baseline, and `celebratedLevel` is quietly raised to match. |
| E26 | The level drops, then rises again | No second celebration until the level goes past `celebratedLevel`. |
| E27 | React StrictMode double effects | The celebration check is idempotent: compare with `celebratedLevel` in state, not with a ref. |
| E28 | Sample preview | Celebrations work, and nothing is saved, as before. |

### Sync, import and export
| # | Case | Decision |
|---|---|---|
| E29 | Old data has no `skills` or `skillIds` fields | `withCurrentFields` fills in `[]`. Old clients ignore the unknown fields. |
| E30 | An **older client** saves to the cloud after a newer one added skills | **Risk:** the old client would drop the unknown fields. Old clients spread the whole workspace (`{...workspace}`), so top-level fields survive. Card fields also survive spreads. The importer (`readCard`) rebuilds objects field by field, so **imports** in old clients lose skills. Accepted, since nobody uses an old client after reloading. |
| E31 | Both devices create a skill with the same name during a conflict merge | Merged by name, the same way `mergeImport` merges tags. Card and session ids are relinked. |
| E32 | The same card is finished on both devices, then merged | Live finished state comes from boards, so it can't be counted twice. Archive records are de-duplicated by `cardId`, and a live card beats its archive record. |
| E33 | An imported board gets fresh ids because of a clash | Its archive records are relinked to the new ids through the same `remaps` as sessions. |
| E34 | The backup format | `FORMAT_VERSION` becomes **4** and gains `skills` and `finishedArchive`. Files at v3 or below import with no skills. Validation follows the existing strict pattern: emoji ≤ 8 characters, at most 50 skills in an import, `skillIds` checked as ids, unknown skill ids dropped. |
| E35 | Cloud size limit (5 MB) | Records are about 200 bytes each, so 10 000 of them is about 2 MB. If the archive passes **5 000** records, the oldest are folded into one `legacy` total per skill. Added only if it's ever needed; noted here. |

### Interface
| # | Case | Decision |
|---|---|---|
| E36 | Gamification is switched off | All XP UI is hidden. The pickers stay in the CardSheet, because linking is useful on its own. |
| E37 | Phone layout | Skill tiles become a 2-column grid. The floater is centred at the bottom. |
| E38 | Accessibility | Progress bars use `role="progressbar"` with a value text such as "Level 4, 320 of 500 XP". Level-ups are announced through aria-live. Skill colours meet the same contrast rules as tag dots. |
| E39 | Performance | XP is calculated in pure functions with `useMemo` on `[boards, sessions, skills, archive]`. Live pending XP adds only the running session, using the same pattern as `addSessionsByDay`. |

### Progress charts
| # | Case | Decision |
|---|---|---|
| E40 | Charts need a date for every bit of XP | Sessions are dated by time and split at midnight (`eachDay`). Completions use `doneAt`. Cards without `doneAt` use the approximate day `finishedCards` gives them. If there is no day at all, the XP goes into totals but **not** into time charts, with a footnote: "40 XP from earlier work isn't dated". |
| E41 | Charts are worked out from data, so they **change the past** when you unfinish a card, change a card's skills or delete a session | This is accepted and intended: the charts show what is true now, not a frozen log. Snapshots are only used for deleted cards, as everywhere else. |
| E42 | Not enough history (new user, or less than 2 weeks of data) | Show an empty state ("Your first weeks show up here"), not empty axes. Comparisons are hidden until there is a full previous period. |
| E43 | "vs last week" when last week is 0 | Show "new this week" instead of "+∞%". When both are 0, hide the line. |
| E44 | 12 skills but only 8 colours | Colours can repeat, so the legend **labels lines directly** (name at the end of each line), and focus mode (F9) separates them. If the stacked bars have more than 6 skills, the smallest are grouped as "Other". |
| E45 | Years of history in "All" | Weekly buckets turn into monthly ones after 52 weeks. The calculation runs once per change in sessions, boards or archive, not every second (E39). |
| E46 | The running timer | Counts as pending in the current week's bar only, drawn lighter. Cumulative lines use committed XP only, so they don't jitter every second. |
| E47 | Archived or deleted skills | Archived skills appear only if the "Show archived" toggle is on. Deleted skills don't appear. |
| E48 | The XP switch is off | XP charts are hidden. An **hours per week** version of the first chart stays, because that's just time and not part of the game. |
| E49 | Weeks start on Monday, but `DatePicker` uses the locale's first day | Charts use Monday, the same as `mondayOf` and the heatmap. Decided: keep it consistent with the existing stats. |

### Yearly goals
| # | Case | Decision |
|---|---|---|
| E50 | A goal is created in June | **Decided:** the window starts on the creation day. Earlier work doesn't count and pace runs from that day, so a new goal starts at 0, "on pace". If you want earlier work to count, move the start day back (to Jan 1 at most). |
| E51 | A session runs past midnight on Dec 31 | It's split by day (`eachDay`), so each year gets its own share. |
| E52 | A card counted for a `tasks` goal leaves Done | It stops counting, the same rule as XP (E1). |
| E53 | A linked card is deleted while finished | Its FinishedRecord keeps `goalIds`, so it still counts. Sessions keep `goalIds` snapshots, so its hours still count. |
| E54 | A card matches a goal in several ways (linked, plus a tag, plus a skill) | It counts **once**. Matches are de-duplicated by card id (finished cards) and session id (hours). |
| E55 | A card linked to a goal from another year | It's allowed, but the picker shows only this year's goals. Work dated outside the goal's year doesn't count, even if the link remains. |
| E56 | Carry over (year change) | A new goal is created with `year+1` and the same settings. Unfinished cards linked to the old goal are **relinked** to the new one. Finished cards keep the old link, so the past year's review stays right. |
| E57 | A goal's source skill or tag is deleted | That source stops matching. If the goal has no sources left, it shows "Nothing counts toward this yet. Choose what does", with an edit button. An archived skill still counts. A deleted **tag** keeps counting past work through the snapshots, the same as E14, but new cards can't carry it. |
| E58 | A goal is deleted | Undoable (`dispatchWithUndo`). Removes `goalIds` from cards. Snapshots keep the dead id, which is filtered out. |
| E59 | The target changes mid-year | Progress and pace are recalculated. If the new target is already met, it celebrates once, unless `celebrated` is already set. Lowering and then raising the target doesn't celebrate again. |
| E60 | Celebrate on load or sync? | No. This uses the same baseline rule as levels (E25): a celebration happens only after a local action in this visit. |
| E61 | Manual entries | The date must fall in the goal's year (the DatePicker is limited to it). A **negative amount is allowed** for corrections. The progress shown never goes below 0. Each entry can be deleted, with undo. |
| E62 | Changing a manual goal to `tasks` or `hours` | The entries are kept but hidden. Changing back brings them back. The confirm text says so. |
| E63 | `hours` goal with a running timer | The live pending time counts toward the bar (lighter), the same as XP. "Reached" only fires once the timer stops. |
| E64 | Leap years and time zones | Pace uses the real number of days in that year (365 or 366). All dates are local keys (`dates.ts`), as everywhere else. |
| E65 | Goal limit (10 per year) | "New goal" is disabled with "Archive one to add another". Archived goals don't count toward the limit. |
| E66 | Sync conflict: the same goal is edited on two devices | The whole workspace is the unit, as now (keep mine / use other / merge). On merge, goals are matched by id. A goal with the same title and year but a different id is **kept as two goals**, unlike skills, because two "Read 24 books" goals can be intentional. The user can delete one. |
| E67 | Import and export | Format v4 adds `goals`. Validation: year is an integer from 2000 to 2200, target is finite and > 0, metric and source kinds are checked against the allowed lists, and there are at most 500 entries per goal. `goalIds` that point to unknown goals are dropped. |
| E68 | Goals when the XP switch is off | Goals stay. `xp` goals are hidden and shown again when the switch is turned back on. |
| E69 | The start day is moved | Progress and pace are recalculated. It can't be set before Jan 1 of the goal's year, or after today. Moving it later can drop progress below the target, but that never takes back a celebration that already happened. |
| E70 | A manual goal gets a logged entry **and** a finished card for the same thing (you log "+1 book" and also finish "Read Dune") | Both count. The goal can't tell they are the same thing. The detail view lists entries and cards side by side so you can spot doubles and delete the entry. Hint in the manager: "Use cards or entries for the same thing, not both." |
| E71 | `perCard` on a manual goal | Must be a finite number > 0, at most 10 000. Changing it recalculates everything, because it's derived. |
| E72 | `hours` goal with a tag source, where a card gains the tag later | Live rule: the card's past sessions inside the window now count. For deleted cards, the session's `labelIds` snapshot decides. |
| E73 | Carry over (E56) | The copy's start day is **Jan 1 of the new year**, because the goal ran all year before. Its sources and `perCard` are copied too. |

## 7. Where the code goes

```
src/board/skills.ts        Skill helpers, effectiveSkills(), STARTER_SKILLS, limits
src/board/xp.ts            Pure: xpBySkill, levelFor, thresholds, quick-task cap,
                           chart series: xpByWeek, cumulativeXp, shareByMonth, comparisons
src/board/goals.ts         Pure: goalProgress(goal, workspace, now), pace, projection, contributors,
                           carryOver(goal), yearOf(dayKey)
src/board/types.ts         + fields above
src/board/reducer.ts       + skill actions (add/update/delete/archive/move/setCardSkills/setBoardDefaultSkills/markCelebrated)
                           + goal actions (addGoal/updateGoal/deleteGoal/archiveGoal/moveGoal/setCardGoals/
                             addGoalEntry/deleteGoalEntry/markGoalCelebrated/carryOverGoals)
                           + archive writes in deleteCard/clearDone/deleteBoard
                           + snapshot skillIds/goalIds in finishTimer; default skills in addCard
src/board/repository.ts    + withCurrentFields defaults
src/board/transfer.ts      + v4 read/write, mergeImport for skills, goals and the archive
src/board/sample.ts        + sample skills, goals and a few months of history (so charts aren't empty)
src/components/
  SkillManager.tsx, SkillPicker.tsx, SkillTiles.tsx, XpFloater.tsx
  GoalManager.tsx, GoalPicker.tsx, GoalRow.tsx, GoalDetail.tsx
  charts/WeeklyBars.tsx, charts/GrowthLines.tsx, charts/BalanceBars.tsx, charts/PaceLine.tsx, charts/ChartTable.tsx
  CardSheet.tsx / TaskCard.tsx / YouPage.tsx / App.tsx (menus, context, toggle)
src/styles.css             + skills, goals and charts sections
```

**Tests:** this repo has none. `xp.ts`, `skills.ts` and `goals.ts` are pure, so **add Vitest** for them only. Good test cases:
- XP: E1–E8, E14, E15, E25, E32
- Charts: E40, E43, E45
- Goals: E50–E57, E59, E61, E64, E69–E73

## 8. Build order
1. **Model:** types, migration and every reducer action, with no UI. `npm run build`.
2. **Logic:** `skills.ts`, `xp.ts` and `goals.ts`, with Vitest.
3. **Skills UI:** manager, card picker, You page tiles and overall level.
4. **Feedback:** floater, level-up and celebration baseline.
5. **Goals UI:** manager, card picker, You page Goals section and goal detail with the pace chart.
6. **Charts:** weekly bars, growth lines, balance bars and comparisons (read the `dataviz` skill first).
7. **Data:** import/export v4, merge and sync checks.
8. **Polish:** sample data, tour steps, off switch, year rollover, phone and accessibility pass.

## 9. Open questions (I've chosen defaults, but you can change them)
1. **Name:** "Skills" or "Niches"? The plan says *Skills*.
2. **Does tracked time earn XP,** or only finishing cards? The plan says **both**, with time as the main source.
3. **Split or full credit** for cards with several skills? The plan says **split**.
4. **Should the off switch sync across devices?** The plan says it's stored per device.
5. **The quick-task cap of 10 per day (E7):** keep it, or drop it?

**Settled:**
- ~~Goal pace window~~: **from the day the goal is created.** Only work from that day counts, and the start day can be moved earlier (E50, E69).
- ~~Manual goals and cards~~: **yes.** Any goal, manual ones included, counts cards matched by link, **tag** or skill. Manual goals add `perCard` units for each finished match (E70, E71).

## 10. Build notes (where the build differs from the spec)

- **Linked cards always count toward a goal.** The `sources.cards` switch was dropped, so `sources` is `{ tagIds, skillIds }`. Linking a card to a goal is already the choice. XP goals still count skills only, so cards can't be linked to them.
- **The "+XP" note sits at the top centre** (bottom centre on phones), not beside the card. That way it never covers what you're dragging, and it works the same from the right-click menu, the card sheet and dragging.
- **If a goal is reached and a level gained at the same moment,** the goal gets the banner. The level is still recorded as celebrated, so it doesn't show up later.
- **The weekly comparison is "so far":** this week up to today against last week up to the same weekday. The month comparison works the same way. Comparing a Tuesday with a whole week would always look like a drop.
- **E35 (folding the archive past 5,000 records) is not built.** It isn't needed at today's sizes.
- **Colour:** skill colours are the 8 tag colours, and they fail the dataviz CVD check as a categorical set (for example, blue and purple look the same to deuteranopes). Because people pick their own colours, no chart relies on colour alone. Every chart has a legend or row names, end labels where they fit, hover tooltips and a "Show as table" view.
- **Tests:** `npm test` (Vitest) covers `xp.ts`, `goals.ts`, the archive in `reducer.ts`, and `mergeImport`. The deploy build (`npm run build`) doesn't run them.
