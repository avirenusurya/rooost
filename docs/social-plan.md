# rooost: profile, year template, journal and circles

Status: **Part 1 (private) is built** (backup format v6, tests in `src/board/profile.test.ts`). **Part 2 (social) is built** (`supabase/social.sql`, tested on local Postgres 14; app tested against a mocked Supabase). Changes from the sketch: shared-goal links are per skill only, the leaderboard numbers places 1–3 only, and circle profiles share name and emoji, never the bio.

## Part 1: private, no database changes

### P1. Profile page (a third tab next to Boards and You)
- **Who you are:** a name, an emoji avatar, a one-line bio and a "word of the year". All of it is stored in the workspace, so it syncs like everything else.
- **Hexagon chart** of your life areas (your skills):
  - One axis per active skill, from 3 to 8. A chart with 6 is a hexagon.
  - Each axis shows that skill's XP this year or all time (you switch between them), relative to your strongest skill. So the shape shows balance, not absolute size.
  - Edge cases:
    - Fewer than 3 active skills shows a prompt to add skills instead of a broken shape.
    - More than 8 shows your top 8 by XP, with a note saying so.
    - With 0 XP everywhere, a dashed outline appears with "Your shape fills in as you work."
  - Accessibility: axis labels show name and level, hovering an axis shows its numbers, "Show as table" switches to plain numbers, and there's a text summary for screen readers ("Ahead in Craft and Health; least time on Finance").
- **What you're ahead in:** the top 2 and bottom 2 areas by XP this year, in plain words.
- **This year at a glance:** goals, best weekly streak, journal days and level-ups.

### P2. New-year template ("Plan my year")
A short wizard. Pick life areas from a list, or add your own:
- Study (e.g. Biochem), Health, Finance, Career, Relationships, Mind, Creativity, Home.

For each area picked, it suggests:
- **a skill** (an icon and colour are chosen for you; one you already have is reused, matched by name)
- **one yearly goal** with a sensible target you can change, e.g. Study: "300 hours of study", Health: "Move 150 days", Finance: "Save ₹ / $ — set your target" as a manual goal
- **1 to 2 habits**, e.g. Health: "Walk", "Water"; Finance: "Log spending"; Study: "Review flashcards"

Then it asks for a **word of the year** and **one sentence for who you want to be by December**.
- **Nothing is created until you press "Create my year".** Everything goes in as a single change with one Undo.
- It never duplicates. An existing skill, habit or goal with the same name is reused and shown as "already have".
- It respects the limits: 12 skills, 12 habits and 10 goals a year. An area that would go over is shown as "can't add, limit reached".
- **When it's offered:** from the Profile page at any time, and once on the Profile page in late December or January as a fresh-start card.

### P3. Journal
- **A daily entry** with three optional prompts (*One win*, *One lesson*, *Grateful for*) and free text.
- **A monthly check-in per life area** ("How did Health go this month?" plus a 1–5 rating). The template turns it on for the areas you picked.
- **Storage:** entries are stored as `{ id, day, kind: 'day' | 'area', areaId?, text, prompts, rating? }`. One daily entry per day: editing the same day updates it.
- **Where it shows:** the Profile page has "Today's entry" plus the last 14 entries. Journal days count as active days for the weekly streak (writing is effort).
- **Limits:** 10,000 characters per entry and 3,000 entries, for the 5 MB cloud limit. The text is private and never part of any summary or widget.
- **Import:** the backup format goes to v6, and entries are merged by id.

## Part 2: social, needs `supabase/social.sql` on the upstream project

### Decided defaults
- **Circles, not single friends.** A circle is a group of 2 to 12 people. Two friends are simply a circle of 2.
- **Joining needs consent.** You invite someone with their **friend code** (8 characters, no look-alike characters such as 0/O or 1/I). They see the invite and choose to accept. Nobody is added without agreeing.
- **Nothing is shared by default.** Each person turns on "Share my weekly stats with my circles". The leaderboard shows only people who did.
- **The leaderboard ranks this week.** It uses active days and weekly XP, both of which reset every Monday, never all-time totals, so newcomers can compete. It has a weekly-winner badge, and nobody is ever shown "last".
- **Chat** belongs to each circle and updates live (Supabase Realtime). Any message can be **pinned as a note**, and a Notes tab lists the pinned ones. That's the "Notion-ish" part. Messages are at most 2,000 characters, with at most 30 a minute per person.
- **Shared goals** belong to a circle, e.g. "Read 50 books together".
  - Each member links the shared goal to their own tags or skills in the goal dialog.
  - Each member's app works out their contribution and publishes just the number.
  - The circle sees the total and who added what. Only numbers are published, never card titles.
- **Leaving and removing:** anyone can leave. The circle owner can remove a member. A removed member loses access to the chat at once, through the database's access rules. If the owner leaves, ownership passes to the longest-standing member.

### Tables (sketch)
- `profiles(user_id, handle, name, emoji, code)`
- `circles(id, name, owner_id)`
- `circle_members(circle_id, user_id, role)`
- `circle_invites(circle_id, code, invited_by, status)`
- `messages(id, circle_id, user_id, body, pinned, created_at)`
- `shared_goals(id, circle_id, title, metric, target, unit, year)`
- `shared_progress(goal_id, user_id, value)`
- `member_stats(user_id, week, xp, active_days, streak, updated_at)`

Access rules: you can read a row only if you share a circle with its owner, and you can write only your own rows. Every function checks membership itself.

### Edge cases decided
- **Invite to a code that doesn't exist:** the message is the same as for a real code. "If that code exists, they'll get your invite."
- **Circle already full (12):** the invite is refused with a clear reason.
- **Same person invited twice:** one invite. An invite to someone already in the circle does nothing.
- **Deleting your account** removes your profile, messages and stats, with nothing left behind. Your messages show as "Former member" in other people's chat history only if we keep them; v1 deletes them.
- **Shared-goal contribution from the sample preview:** never published. Publishing pauses during the sample, as cloud sync already does.
- **Week boundaries** use each member's own Monday, so stats carry their own week start date. The leaderboard compares stats for the same week.
- **Leaving a circle** stops your stats being shown there, and your old shared-goal contributions stay in the total.

## Build order
1. **Part 1:** profile and hexagon chart, journal, then the year template. Tests for the template's no-duplicates and limits logic, and for journal merging.
2. **Part 2:** the SQL file, tested on a local Postgres the way `widget.sql` was. Then profiles and codes, circles and invites, chat and notes, leaderboard, and shared goals.
