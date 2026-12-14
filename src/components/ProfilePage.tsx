import { useMemo, useState, type ReactNode } from 'react';
import { activeDaysOf, consistency } from '../board/consistency';
import { dateFromKey, toDateKey } from '../board/dates';
import { goalProgress, goalsOfYear } from '../board/goals';
import {
  balanceText,
  entryForDay,
  isBlank,
  journalDays,
  MAX_JOURNAL_TEXT,
  radar,
  type RadarRange,
} from '../board/profile';
import { activeSkills } from '../board/skills';
import { uid, type JournalEntry, type Profile, type Workspace } from '../board/types';
import { levelInfo, OVERALL_STEP, type XpModel } from '../board/xp';
import { yearToPlan } from '../board/yearPlan';
import { useNow } from '../board/timerContext';
import { RadarChart } from './RadarChart';

type ProfilePageProps = {
  workspace: Workspace;
  xp: XpModel;
  /** False while the page is slid out of view; its clock pauses then. */
  active: boolean;
  onSetProfile: (patch: Partial<Profile>) => void;
  onSaveJournal: (entry: JournalEntry) => void;
  onDeleteJournal: (entry: JournalEntry) => void;
  onPlanYear: () => void;
  /** The Circles panel, which App owns because it talks to the database. */
  circles: ReactNode;
};

const longDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' });
const PROMPTS = [
  { key: 'win', label: 'One win' },
  { key: 'lesson', label: 'One lesson' },
  { key: 'grateful', label: 'Grateful for' },
] as const;

export function ProfilePage({ workspace, xp, active, onSetProfile, onSaveJournal, onDeleteJournal, onPlanYear, circles }: ProfilePageProps) {
  const now = useNow(active ? 60_000 : null);
  const today = new Date(now);
  const todayKey = toDateKey(today);
  const year = today.getFullYear();
  const [range, setRange] = useState<RadarRange>('year');
  const [editing, setEditing] = useState(false);
  const profile = workspace.profile;

  const shape = useMemo(() => radar(workspace.skills, xp.events, range, year), [workspace.skills, xp.events, range, year]);
  const summary = balanceText(shape.axes);
  const overall = levelInfo(xp.total, OVERALL_STEP);
  const weekly = useMemo(
    () => consistency(new Set([...activeDaysOf(xp.events), ...journalDays(workspace.journal)]), workspace.rest, today),
    [xp.events, workspace.journal, workspace.rest, todayKey],
  );
  const goals = goalsOfYear(workspace.goals, year);
  const reached = goals.filter((goal) => goalProgress(goal, xp.events, workspace, now).reached).length;
  const wroteThisYear = [...journalDays(workspace.journal)].filter((day) => day.startsWith(String(year))).length;
  const planYear = yearToPlan(today);
  const freshStart =
    (today.getMonth() === 11 || today.getMonth() === 0) && goalsOfYear(workspace.goals, planYear).length === 0;

  return (
    <div className="you profile">
      <header className="head profile-head">
        <div className="profile-id">
          <span className="profile-avatar" aria-hidden="true">
            {profile.emoji || '🌱'}
          </span>
          <div className="head-title">
            <h1 className="you-title">{profile.name || 'Your profile'}</h1>
            <p className="head-sub">
              {profile.bio || 'Add a line about you.'}
              {profile.word && <span className="profile-word">{profile.word}</span>}
            </p>
          </div>
        </div>
        <div className="profile-actions">
          <button type="button" className="btn btn--plain btn--small" onClick={() => setEditing(!editing)}>
            {editing ? 'Done' : 'Edit profile'}
          </button>
          <button type="button" className="btn btn--dark btn--small" onClick={onPlanYear}>
            Plan {planYear}
          </button>
        </div>
      </header>

      <div className="you-body">
        {editing && <ProfileForm profile={profile} onSave={onSetProfile} />}

        {freshStart && !editing && (
          <section className="panel profile-fresh">
            <div>
              <h2>A fresh start for {planYear}</h2>
              <p>Pick the parts of life that matter, and rooost sets up skills, goals and habits for each. Takes two minutes.</p>
            </div>
            <button type="button" className="btn btn--dark" onClick={onPlanYear}>
              Plan {planYear}
            </button>
          </section>
        )}

        {profile.intention && (
          <p className="profile-intention">
            By December: “{profile.intention}”
          </p>
        )}

        <div className="profile-grid">
          <section className="panel" aria-label="Life areas">
            <div className="panel-head">
              <h2>Where you’re growing</h2>
              <div className="seg" role="group" aria-label="Range">
                {(['year', 'all'] as const).map((value) => (
                  <button key={value} type="button" aria-pressed={range === value} className={range === value ? 'is-on' : ''} onClick={() => setRange(value)}>
                    {value === 'year' ? 'This year' : 'All time'}
                  </button>
                ))}
              </div>
            </div>
            <RadarChart axes={shape.axes} empty={shape.empty} summary={summary} />
            {shape.hidden > 0 && <p className="goal-help">Showing your top {shape.axes.length}. {shape.hidden} more not shown.</p>}
          </section>

          <section className="panel" aria-label="This year">
            <div className="panel-head">
              <h2>{year} so far</h2>
            </div>
            <dl className="profile-stats">
              <div>
                <dt>Overall level</dt>
                <dd>{overall.level}</dd>
              </div>
              <div>
                <dt>Goals reached</dt>
                <dd>
                  {reached} of {goals.length}
                </dd>
              </div>
              <div>
                <dt>Best weekly streak</dt>
                <dd>{weekly.best} wk</dd>
              </div>
              <div>
                <dt>Days journaled</dt>
                <dd>{wroteThisYear}</dd>
              </div>
            </dl>
          </section>
        </div>

        {circles}

        <JournalPanel
          key={todayKey}
          workspace={workspace}
          todayKey={todayKey}
          onSave={onSaveJournal}
          onDelete={onDeleteJournal}
        />
      </div>
    </div>
  );
}

function ProfileForm({ profile, onSave }: { profile: Profile; onSave: (patch: Partial<Profile>) => void }) {
  const field = (key: keyof Profile, label: string, max: number, placeholder: string) => (
    <label className="goal-field">
      <span className="field-label">{label}</span>
      <input
        className="goal-input"
        defaultValue={profile[key]}
        maxLength={max}
        placeholder={placeholder}
        onBlur={(event) => {
          const value = event.target.value.trim();
          if (value !== profile[key]) onSave({ [key]: value });
        }}
      />
    </label>
  );
  return (
    <section className="panel profile-form" aria-label="Edit profile">
      <div className="goal-form-row profile-form-top">
        {field('emoji', 'Avatar', 8, '🌱')}
        {field('name', 'Name', 60, 'Your name')}
      </div>
      {field('bio', 'About you', 160, 'Potter, runner, slow reader')}
      <div className="goal-form-row">
        {field('word', 'Word of the year', 30, 'Steady')}
      </div>
      {field('intention', 'By December, I want to…', 300, 'show up for the small things every week')}
      <p className="goal-help">Your profile stays private. It syncs with your boards and nowhere else.</p>
    </section>
  );
}

function JournalPanel({
  workspace,
  todayKey,
  onSave,
  onDelete,
}: {
  workspace: Workspace;
  todayKey: string;
  onSave: (entry: JournalEntry) => void;
  onDelete: (entry: JournalEntry) => void;
}) {
  const [day, setDay] = useState(todayKey);
  const existing = entryForDay(workspace.journal, day);
  const recent = workspace.journal
    .filter((entry) => entry.kind === 'day' && !isBlank(entry))
    .sort((a, b) => b.day.localeCompare(a.day) || b.updatedAt - a.updatedAt)
    .slice(0, 14);
  const month = todayKey.slice(0, 7);
  const areas = activeSkills(workspace.skills);

  return (
    <section className="panel" aria-label="Journal">
      <div className="panel-head">
        <h2>Journal</h2>
        {day !== todayKey && (
          <button type="button" className="btn btn--plain btn--small" onClick={() => setDay(todayKey)}>
            Back to today
          </button>
        )}
      </div>
      <div className="journal">
        <JournalForm key={`${day}-${existing?.id ?? 'new'}`} day={day} isToday={day === todayKey} entry={existing} onSave={onSave} />
        <div className="journal-side">
          {areas.length > 0 && (
            <div className="journal-areas">
              <h3>{monthName.format(dateFromKey(todayKey))} check-in</h3>
              <p className="goal-help">How did each area go this month?</p>
              {areas.map((skill) => {
                const entry = workspace.journal.find((item) => item.kind === 'area' && item.areaId === skill.id && item.day.startsWith(month));
                return (
                  <div key={skill.id} className="journal-area">
                    <span>
                      {skill.icon} {skill.name}
                    </span>
                    <span className="journal-rating" role="group" aria-label={`${skill.name} this month`}>
                      {[1, 2, 3, 4, 5].map((rating) => (
                        <button
                          key={rating}
                          type="button"
                          aria-pressed={entry?.rating === rating}
                          className={entry?.rating !== undefined && rating <= entry.rating ? 'is-on' : ''}
                          aria-label={`${rating} of 5`}
                          onClick={() =>
                            onSave({
                              id: entry?.id ?? uid(),
                              day: entry?.day ?? todayKey,
                              kind: 'area',
                              areaId: skill.id,
                              text: entry?.text ?? '',
                              prompts: {},
                              rating,
                              updatedAt: Date.now(),
                            })
                          }
                        />
                      ))}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {recent.length > 0 && (
            <ul className="journal-recent" aria-label="Recent entries">
              {recent.map((entry) => (
                <li key={entry.id}>
                  <button type="button" className="journal-recent-main" onClick={() => setDay(entry.day)}>
                    <b>{entry.day === todayKey ? 'Today' : longDay.format(dateFromKey(entry.day))}</b>
                    <span>{entry.prompts.win || entry.text || entry.prompts.grateful || entry.prompts.lesson}</span>
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Delete entry for ${entry.day}`} onClick={() => onDelete(entry)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function JournalForm({
  day,
  isToday,
  entry,
  onSave,
}: {
  day: string;
  isToday: boolean;
  entry: JournalEntry | null;
  onSave: (entry: JournalEntry) => void;
}) {
  const [prompts, setPrompts] = useState<JournalEntry['prompts']>(entry?.prompts ?? {});
  const [text, setText] = useState(entry?.text ?? '');
  const [id] = useState(() => entry?.id ?? uid());
  const [saved, setSaved] = useState(false);
  const draft = { text, prompts };
  const changed = text !== (entry?.text ?? '') || PROMPTS.some(({ key }) => (prompts[key] ?? '') !== (entry?.prompts[key] ?? ''));

  // Saved when you leave a field, so nothing written is lost and there's no Save to forget.
  const save = () => {
    if (!changed || (isBlank({ ...draft, rating: undefined }) && !entry)) return;
    onSave({ id, day, kind: 'day', text, prompts, updatedAt: Date.now() });
    setSaved(true);
  };

  return (
    <form className="journal-form" onSubmit={(event) => event.preventDefault()}>
      <h3>{isToday ? 'Today' : longDay.format(dateFromKey(day))}</h3>
      {PROMPTS.map(({ key, label }) => (
        <label key={key} className="goal-field">
          <span className="field-label">{label}</span>
          <input
            className="goal-input"
            value={prompts[key] ?? ''}
            maxLength={1000}
            onChange={(event) => {
              setSaved(false);
              setPrompts({ ...prompts, [key]: event.target.value });
            }}
            onBlur={save}
          />
        </label>
      ))}
      <label className="goal-field">
        <span className="field-label">Anything else</span>
        <textarea
          className="goal-input journal-text"
          value={text}
          rows={4}
          maxLength={MAX_JOURNAL_TEXT}
          onChange={(event) => {
            setSaved(false);
            setText(event.target.value);
          }}
          onBlur={save}
        />
      </label>
      <p className="goal-help" aria-live="polite">
        {saved ? 'Saved.' : 'Saves when you click away. Only you can see this.'}
      </p>
    </form>
  );
}
