import { describe, expect, it } from 'vitest';
import { contribution, formatCode, rankWeek, readCode, weekStats, type BoardRow } from './social';
import { at, run, session, skill, workspaceWith } from './testWorkspace';
import { computeXp } from './xp';

describe('friend codes', () => {
  it('accepts what people paste or type, and refuses look-alike characters', () => {
    expect(readCode(' ye6w-qjkj ')).toBe('YE6WQJKJ');
    expect(formatCode('YE6WQJKJ')).toBe('YE6W-QJKJ');
    expect(readCode('YE6WQJK')).toBeNull();
    expect(readCode('YE6WQJK0')).toBeNull(); // 0 is never in a code
    expect(readCode('YE6WQJKI')).toBeNull(); // nor I
  });
});

describe('the weekly board', () => {
  const week = '2026-12-07';
  const row = (userId: string, activeDays: number, xp: number, statsWeek = week): BoardRow => ({
    userId,
    name: userId,
    emoji: '🙂',
    stats: { week: statsWeek, activeDays, xp, streak: 1, hours: 1 },
  });

  it('ranks showing up before XP, and ties share a place', () => {
    const ranked = rankWeek([row('a', 3, 900), row('b', 5, 100), row('c', 3, 900), row('d', 2, 50)], week);
    expect(ranked.map((item) => [item.userId, item.place, item.leader])).toEqual([
      ['b', 1, true],
      ['a', 2, false],
      ['c', 2, false],
      ['d', null, false], // fourth gets no number
    ]);
  });

  it('never numbers anyone past third, and last week counts as nothing', () => {
    const ranked = rankWeek([row('a', 1, 10), row('b', 7, 500, '2026-11-30'), row('c', 0, 0)], week);
    expect(ranked.map((item) => [item.userId, item.place])).toEqual([
      ['a', 1],
      ['b', null],
      ['c', null],
    ]);
    // Nobody leads a week where nobody did anything.
    expect(rankWeek([row('a', 0, 0)], week)[0].leader).toBe(false);
  });
});

describe('what you publish', () => {
  const study = skill('study');
  const workspace = workspaceWith([], [], {
    skills: [study, skill('run')],
    sessions: [
      session('x', at('2026-12-08'), 90, { skillIds: ['study'] }),
      session('y', at('2026-12-09'), 30, { skillIds: ['run'] }),
      session('z', at('2026-12-01'), 600, { skillIds: ['study'] }), // last week
      session('old', at('2025-12-30'), 600, { skillIds: ['study'] }), // last year
    ],
  });
  const events = computeXp(workspace).events;

  it('this week only: days, hours and XP, with journal days counting as showing up', () => {
    const written = run(workspace, {
      type: 'saveJournal',
      entry: { id: 'j', day: '2026-12-10', kind: 'day', text: 'Good day', prompts: {}, updatedAt: at('2026-12-10') },
    });
    const stats = weekStats(written, events, at('2026-12-12'));
    expect(stats).toMatchObject({ week: '2026-12-07', activeDays: 3, hours: 2 });
    expect(stats.xp).toBeGreaterThan(0);
  });

  it('a shared goal counts your work in its year, from the skills you chose or from everything', () => {
    const goal = { id: 'g', metric: 'hours' as const, year: 2026 };
    expect(contribution(goal, events, [])).toBe(12);
    expect(contribution(goal, events, [{ goalId: 'g', skillIds: ['run'] }])).toBe(0.5);
    expect(contribution({ ...goal, year: 2025 }, events, [])).toBe(10);
  });

  it('choosing no skills goes back to counting everything', () => {
    let linked = run(workspace, { type: 'setCircleLink', goalId: 'g', skillIds: ['run', 'run'] });
    expect(linked.circleLinks).toEqual([{ goalId: 'g', skillIds: ['run'] }]);
    linked = run(linked, { type: 'setCircleLink', goalId: 'g', skillIds: [] });
    expect(linked.circleLinks).toEqual([]);
  });
});
