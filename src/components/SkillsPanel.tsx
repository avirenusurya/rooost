import { useState } from 'react';
import { formatDuration } from '../board/dates';
import { dotColor } from '../board/labels';
import { activeSkills } from '../board/skills';
import type { Skill } from '../board/types';
import { formatXp, levelInfo, OVERALL_STEP, type XpModel } from '../board/xp';
import { ChevronRightIcon } from './Icons';

type SkillsPanelProps = {
  skills: Skill[];
  xp: XpModel;
  /** XP the running timer would add, per skill and in all. */
  pending: { xp: number; bySkill: Map<string, number> };
  weekXp: Map<string, number>;
  gamify: boolean;
  focus: string | null;
  onFocus: (id: string | null) => void;
  onOpenSkills: () => void;
};

/** A level bar with the running timer's XP as a lighter piece on top. */
function LevelBar({ xp, pending, label, step }: { xp: number; pending: number; label: string; step?: number }) {
  const info = levelInfo(xp, step);
  const done = info.span > 0 ? Math.min(1, info.into / info.span) : 0;
  const extra = info.span > 0 ? Math.min(1 - done, pending / info.span) : 0;
  return (
    <div
      className="level-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(info.span)}
      aria-valuenow={Math.floor(info.into)}
      aria-valuetext={`Level ${info.level}, ${formatXp(info.into)} of ${formatXp(info.span)} XP to level ${info.level + 1}`}
    >
      <i style={{ width: `${done * 100}%` }} />
      {extra > 0 && <i className="level-bar-pending" style={{ width: `${extra * 100}%` }} />}
    </div>
  );
}

function SkillTile({
  skill,
  xp,
  pending,
  week,
  seconds,
  tasks,
  gamify,
  focused,
  faded,
  onFocus,
}: {
  skill: Skill;
  xp: number;
  pending: number;
  week: number;
  seconds: number;
  tasks: number;
  gamify: boolean;
  focused: boolean;
  faded: boolean;
  onFocus: () => void;
}) {
  const info = levelInfo(xp);
  return (
    <li className={['skill-tile', faded ? 'is-faded' : '', focused ? 'is-focused' : ''].join(' ')} style={{ ['--skill' as string]: dotColor(skill.color) }}>
      <button type="button" className="skill-tile-main" aria-pressed={focused} onClick={onFocus}>
        <span className="skill-tile-head">
          <span className="skill-tile-icon" aria-hidden="true">
            {skill.icon || <i style={{ background: dotColor(skill.color) }} />}
          </span>
          <span className="skill-tile-name">{skill.name}</span>
          {gamify && <span className="skill-tile-level">Lv {info.level}</span>}
        </span>
        {gamify && (
          <>
            <LevelBar xp={xp} pending={pending} label={`${skill.name} level`} />
            <span className="skill-tile-xp">
              {formatXp(info.into)} / {formatXp(info.span)} XP
            </span>
          </>
        )}
        <span className="skill-tile-stats">
          <span>{formatDuration(seconds)}</span>
          <span>
            {tasks} {tasks === 1 ? 'task' : 'tasks'}
          </span>
          {gamify && week >= 1 && <span>+{formatXp(week)} this week</span>}
        </span>
      </button>
    </li>
  );
}

export function SkillsPanel({ skills, xp, pending, weekXp, gamify, focus, onFocus, onOpenSkills }: SkillsPanelProps) {
  const [showArchived, setShowArchived] = useState(false);
  const active = activeSkills(skills);
  const archived = skills.filter((skill) => skill.archived);
  const overall = levelInfo(xp.total, OVERALL_STEP);

  const tile = (skill: Skill) => (
    <SkillTile
      key={skill.id}
      skill={skill}
      xp={xp.bySkill.get(skill.id) ?? 0}
      pending={pending.bySkill.get(skill.id) ?? 0}
      week={weekXp.get(skill.id) ?? 0}
      seconds={xp.secondsBySkill.get(skill.id) ?? 0}
      tasks={xp.tasksBySkill.get(skill.id) ?? 0}
      gamify={gamify}
      focused={focus === skill.id}
      faded={focus !== null && focus !== skill.id}
      onFocus={() => onFocus(focus === skill.id ? null : skill.id)}
    />
  );

  return (
    <section className="panel panel--skills" aria-label="Skills">
      <div className="panel-head">
        <h2>Skills</h2>
        <div className="skills-head-side">
          {gamify && (
            <div className="overall">
              <span className="overall-level">
                Level {overall.level} <small>{formatXp(xp.total)} XP in all</small>
              </span>
              <LevelBar xp={xp.total} pending={pending.xp} label="Overall level" step={OVERALL_STEP} />
            </div>
          )}
          <button type="button" className="btn btn--soft btn--small" onClick={onOpenSkills}>
            Edit skills
          </button>
        </div>
      </div>

      {active.length === 0 ? (
        <div className="skills-empty">
          <p className="panel-empty">
            Pick the parts of life you want to grow, like Health or Career. Link cards to them, and your
            work fills them up{gamify ? ', level by level' : ''}.
          </p>
          <button type="button" className="btn btn--dark btn--small" onClick={onOpenSkills}>
            Set up skills
          </button>
        </div>
      ) : (
        <ul className="skill-tiles">{active.map(tile)}</ul>
      )}

      {active.length > 0 && xp.unlinkedSeconds >= 3600 && (
        <button type="button" className="skills-hint" onClick={onOpenSkills}>
          {formatDuration(xp.unlinkedSeconds)} of work isn’t linked to a skill yet. Linking a tag to a skill counts
          it, past work included.
        </button>
      )}

      {archived.length > 0 && (
        <div className="skills-archived">
          <button
            type="button"
            className="skill-archived-toggle"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((value) => !value)}
          >
            <ChevronRightIcon size={14} />
            Archived ({archived.length})
          </button>
          {showArchived && <ul className="skill-tiles skill-tiles--archived">{archived.map(tile)}</ul>}
        </div>
      )}
    </section>
  );
}
