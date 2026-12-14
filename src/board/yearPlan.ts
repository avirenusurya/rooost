import { goalsOfYear, MAX_GOALS_PER_YEAR, newGoal } from './goals';
import { activeHabits, MAX_HABITS } from './habits';
import { activeSkills, MAX_SKILLS, sameName } from './skills';
import { uid, type Goal, type GoalMetric, type Habit, type HabitKind, type LabelColor, type Profile, type Skill, type Workspace } from './types';

/** `title` has {n} where the target goes. */
type GoalIdea = { title: string; metric: GoalMetric; target: number; unit?: string; fromSkill: boolean };
type HabitIdea = { name: string; icon: string; kind: HabitKind; target: number; unit?: string; perWeek: number };

export type LifeArea = { id: string; name: string; icon: string; color: LabelColor; goal: GoalIdea; habits: HabitIdea[] };

/** Starting points only; every target can be changed before anything is made. */
export const LIFE_AREAS: LifeArea[] = [
  {
    id: 'study', name: 'Study', icon: '📚', color: 'blue',
    goal: { title: '{n} hours of study', metric: 'hours', target: 300, fromSkill: true },
    habits: [{ name: 'Review flashcards', icon: '🗂️', kind: 'check', target: 1, perWeek: 5 }],
  },
  {
    id: 'health', name: 'Health', icon: '🌱', color: 'green',
    goal: { title: 'Move {n} days', metric: 'manual', target: 150, unit: 'days', fromSkill: false },
    habits: [
      { name: 'Walk', icon: '🚶', kind: 'check', target: 1, perWeek: 5 },
      { name: 'Water', icon: '💧', kind: 'count', target: 8, unit: 'glasses', perWeek: 7 },
    ],
  },
  {
    id: 'finance', name: 'Finance', icon: '💰', color: 'yellow',
    goal: { title: '{n} months on budget', metric: 'manual', target: 12, unit: 'months', fromSkill: false },
    habits: [{ name: 'Log spending', icon: '🧾', kind: 'check', target: 1, perWeek: 7 }],
  },
  {
    id: 'career', name: 'Career', icon: '💼', color: 'purple',
    goal: { title: 'Finish {n} career tasks', metric: 'tasks', target: 100, fromSkill: true },
    habits: [{ name: 'Deep work block', icon: '🎯', kind: 'check', target: 1, perWeek: 5 }],
  },
  {
    id: 'people', name: 'People', icon: '🤝', color: 'pink',
    goal: { title: 'Plan {n} meetups', metric: 'manual', target: 24, unit: 'meetups', fromSkill: false },
    habits: [{ name: 'Reach out to someone', icon: '💬', kind: 'check', target: 1, perWeek: 3 }],
  },
  {
    id: 'mind', name: 'Mind', icon: '🧠', color: 'teal',
    goal: { title: 'Read {n} books', metric: 'manual', target: 24, unit: 'books', fromSkill: false },
    habits: [
      { name: 'Meditate', icon: '🧘', kind: 'check', target: 1, perWeek: 5 },
      { name: 'Read', icon: '📖', kind: 'count', target: 10, unit: 'pages', perWeek: 5 },
    ],
  },
  {
    id: 'craft', name: 'Craft', icon: '🎨', color: 'orange',
    goal: { title: '{n} hours of making', metric: 'hours', target: 200, fromSkill: true },
    habits: [{ name: 'Make something', icon: '✏️', kind: 'check', target: 1, perWeek: 3 }],
  },
  {
    id: 'home', name: 'Home', icon: '🏡', color: 'red',
    goal: { title: 'Finish {n} home tasks', metric: 'tasks', target: 50, fromSkill: true },
    habits: [{ name: 'Ten-minute tidy', icon: '🧹', kind: 'check', target: 1, perWeek: 4 }],
  },
];

/** An area of your own, with an hours goal named after it. */
export function customArea(name: string, index: number): LifeArea {
  const colors: LabelColor[] = ['blue', 'green', 'purple', 'orange', 'teal', 'pink', 'yellow', 'red'];
  const trimmed = name.trim();
  return {
    id: `custom-${index}`,
    name: trimmed,
    icon: '⭐',
    color: colors[index % colors.length],
    goal: { title: `{n} hours of ${trimmed}`, metric: 'hours', target: 100, fromSkill: true },
    habits: [],
  };
}

export type AreaChoice = { area: LifeArea; goal: boolean; goalTarget: number; habits: string[] };

export type PlanRow = { area: string; kind: 'skill' | 'goal' | 'habit'; name: string; status: 'new' | 'have' | 'limit' };

export type YearPlan = {
  skills: Skill[];
  goals: Goal[];
  habits: Habit[];
  profile: Partial<Profile>;
  rows: PlanRow[];
};

/**
 * What "Create my year" would make. Anything you already have (by name) is reused, never
 * duplicated, and anything past a limit is reported instead of silently dropped.
 */
export function planYear(
  workspace: Workspace,
  choices: AreaChoice[],
  year: number,
  profile: Partial<Profile>,
  today = new Date(),
): YearPlan {
  const plan: YearPlan = { skills: [], goals: [], habits: [], profile, rows: [] };
  let skillRoom = MAX_SKILLS - activeSkills(workspace.skills).length;
  let habitRoom = MAX_HABITS - activeHabits(workspace.habits).length;
  const yearGoals = goalsOfYear(workspace.goals, year);
  let goalRoom = MAX_GOALS_PER_YEAR - yearGoals.length;

  for (const { area, goal, goalTarget, habits } of choices) {
    // The skill: yours if one has this name (archived ones too, so their XP is kept).
    let skill = workspace.skills.find((item) => sameName(item.name, area.name)) ?? plan.skills.find((item) => sameName(item.name, area.name));
    if (skill) {
      plan.rows.push({ area: area.name, kind: 'skill', name: area.name, status: 'have' });
    } else if (skillRoom > 0) {
      skill = { id: uid(), name: area.name, color: area.color, icon: area.icon, tagIds: [], celebratedLevel: 0 };
      plan.skills.push(skill);
      skillRoom -= 1;
      plan.rows.push({ area: area.name, kind: 'skill', name: area.name, status: 'new' });
    } else {
      plan.rows.push({ area: area.name, kind: 'skill', name: area.name, status: 'limit' });
    }

    if (goal) {
      const title = goalTitle(area, goalTarget);
      const have = [...yearGoals, ...plan.goals].some((item) => sameName(item.title, title));
      // A goal counted from the skill needs the skill.
      const needsSkill = area.goal.fromSkill && !skill;
      if (have) plan.rows.push({ area: area.name, kind: 'goal', name: title, status: 'have' });
      else if (goalRoom <= 0 || needsSkill) plan.rows.push({ area: area.name, kind: 'goal', name: title, status: 'limit' });
      else {
        plan.goals.push(
          newGoal(
            {
              title,
              metric: area.goal.metric,
              target: Math.max(1, goalTarget),
              year,
              ...(area.goal.unit ? { unit: area.goal.unit } : {}),
              ...(area.goal.metric === 'manual' ? { perCard: 1 } : {}),
              sources: { tagIds: [], skillIds: area.goal.fromSkill && skill ? [skill.id] : [] },
            },
            today,
          ),
        );
        goalRoom -= 1;
        plan.rows.push({ area: area.name, kind: 'goal', name: title, status: 'new' });
      }
    }

    for (const idea of area.habits.filter((item) => habits.includes(item.name))) {
      const have = [...workspace.habits, ...plan.habits].some((item) => sameName(item.name, idea.name));
      if (have) plan.rows.push({ area: area.name, kind: 'habit', name: idea.name, status: 'have' });
      else if (habitRoom <= 0) plan.rows.push({ area: area.name, kind: 'habit', name: idea.name, status: 'limit' });
      else {
        plan.habits.push({
          id: uid(),
          name: idea.name,
          icon: idea.icon,
          kind: idea.kind,
          target: idea.target,
          perWeek: idea.perWeek,
          createdAt: today.getTime(),
          ...(idea.unit ? { unit: idea.unit } : {}),
          ...(skill ? { skillId: skill.id } : {}),
        });
        habitRoom -= 1;
        plan.rows.push({ area: area.name, kind: 'habit', name: idea.name, status: 'new' });
      }
    }
  }
  return plan;
}

/** The year to plan: next year from December 1, otherwise this one. */
export function yearToPlan(today = new Date()): number {
  return today.getMonth() === 11 ? today.getFullYear() + 1 : today.getFullYear();
}

export function goalTitle(area: LifeArea, target: number): string {
  return area.goal.title.replace('{n}', String(Math.max(1, Math.round(target))));
}
