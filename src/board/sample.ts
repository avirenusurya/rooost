import { dateKeyFromToday, toDateKey } from './dates';
import {
  uid,
  type Board,
  type BoardColor,
  type Card,
  type Column,
  type CheckIn,
  type FinishedRecord,
  type Habit,
  type JournalEntry,
  type Goal,
  type Label,
  type Session,
  type Skill,
  type Workspace,
} from './types';

type SampleCard = {
  title: string;
  description?: string;
  labels?: string[];
  due?: number;
  pinned?: boolean;
  checklist?: [string, boolean][];
  /** Days since it was finished, for cards in Done. */
  finished?: number;
  /** How often this card gets worked on. Quick chores stay near zero. */
  effort?: number;
};

type SampleBoard = {
  title: string;
  color: BoardColor;
  /** Skills every card on this board starts with. */
  skills?: string[];
  columns: { title: string; cards: SampleCard[] }[];
};

const SAMPLE_LABELS: Label[] = [
  { id: 'design', name: 'Design', color: 'yellow' },
  { id: 'writing', name: 'Writing', color: 'blue' },
  { id: 'errand', name: 'Errand', color: 'teal' },
  { id: 'urgent', name: 'Urgent', color: 'red' },
];

const SAMPLE_SKILLS: Skill[] = [
  { id: 'craft', name: 'Craft', color: 'orange', icon: '🛠️', tagIds: ['design'], celebratedLevel: 0 },
  { id: 'words', name: 'Words', color: 'blue', icon: '✍️', tagIds: ['writing'], celebratedLevel: 0 },
  { id: 'home', name: 'Home life', color: 'purple', icon: '🏡', tagIds: [], celebratedLevel: 0 },
  { id: 'health', name: 'Health', color: 'green', icon: '🌱', tagIds: [], celebratedLevel: 0 },
];

/** Shop work that was finished and cleared over the past months, so charts and goals have a history. */
const PAST_TASKS: [string, string[], number][] = [
  ['Glaze test tiles', ['design'], 3],
  ['Post the market photos', ['writing'], 0],
  ['Restock the clay', ['errand'], 0],
  ['Sketch the winter range', ['design'], 4],
  ['Answer customer emails', ['writing'], 1],
  ['Fire the kiln', ['design'], 2],
  ['Update the price list', ['writing'], 0],
];

const SAMPLE: SampleBoard[] = [
  {
    title: 'Ceramics shop',
    color: 'green',
    columns: [
      {
        title: 'To do',
        cards: [
          { title: 'Photograph the autumn mug set', labels: ['design'], due: 3, effort: 4 },
          { title: 'Write care notes for the new glazes', labels: ['writing'], due: 6, effort: 3 },
          { title: 'Compare three shipping quotes', labels: ['errand'], due: 9, effort: 0.5 },
        ],
      },
      {
        title: 'In progress',
        cards: [
          {
            title: 'Get ready for the Saturday market',
            description: 'Stall 14, near the north gate. Setup from 7.',
            labels: ['errand', 'urgent'],
            due: 12,
            pinned: true,
            effort: 7,
            checklist: [
              ['Price tags', true],
              ['Card reader', true],
              ['Table display', false],
              ['Packing list', false],
            ],
          },
          { title: 'Redesign the product page', labels: ['design'], due: 1, effort: 8 },
        ],
      },
      {
        title: 'Done',
        cards: [
          { title: 'Order 200 kraft boxes', labels: ['errand'], finished: 0, effort: 0.4 },
          { title: 'Write the shop’s about page', labels: ['writing'], finished: 2, effort: 3 },
        ],
      },
    ],
  },
  {
    title: 'Home',
    color: 'purple',
    skills: ['home'],
    columns: [
      {
        title: 'To do',
        cards: [
          { title: 'Book the boiler service', labels: ['errand'], due: 2, effort: 0.1 },
          { title: 'Plan the spring garden beds', labels: ['design'], due: 14, effort: 1 },
        ],
      },
      {
        title: 'In progress',
        cards: [
          { title: 'Renew the passport', labels: ['errand', 'urgent'], due: 5, pinned: true, effort: 0.2 },
        ],
      },
      {
        title: 'Done',
        cards: [{ title: 'Donate the old bookshelves', labels: ['errand'], finished: 0, effort: 0.1 }],
      },
    ],
  },
];

function finishedDaysAgo(days: number): number {
  if (days === 0) return Date.now();
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - days, 17).getTime();
}

function randomSource(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleSessions(boards: Board[], efforts: Map<string, number>): Session[] {
  const random = randomSource(42);
  const now = Date.now();
  const work = boards.flatMap((board) =>
    Object.values(board.cards).map((card) => ({ board, card, effort: efforts.get(card.id) ?? 1 })),
  );
  const totalEffort = work.reduce((sum, item) => sum + item.effort, 0);
  const sessions: Session[] = [];

  const pick = () => {
    let roll = random() * totalEffort;
    for (const item of work) {
      roll -= item.effort;
      if (roll <= 0) return item;
    }
    return work[work.length - 1];
  };

  const add = (startedAt: number, longest: number) => {
    const { board, card, effort } = pick();
    const minutes = effort < 1 ? 10 + Math.floor(random() * 25) : 20 + Math.floor(random() * longest);
    const seconds = minutes * 60;
    sessions.push({
      id: uid(),
      boardId: board.id,
      cardId: card.id,
      boardTitle: board.title,
      cardTitle: card.title,
      startedAt,
      endedAt: startedAt + seconds * 1000,
      seconds,
      labelIds: card.labelIds,
      skillIds: card.skillIds ?? [],
      goalIds: card.goalIds ?? [],
    });
    return minutes;
  };

  for (let daysAgo = 1; daysAgo <= 300; daysAgo += 1) {
    const activity = daysAgo < 30 ? 0.9 : daysAgo < 120 ? 0.68 : 0.36;
    if (daysAgo > 7 && random() > activity) continue;
    const day = new Date();
    day.setDate(day.getDate() - daysAgo);
    day.setHours(9 + Math.floor(random() * 4), Math.floor(random() * 60), 0, 0);
    let cursor = day.getTime();
    const count = 1 + Math.floor(random() * 3);
    for (let index = 0; index < count; index += 1) {
      cursor += (add(cursor, 120) + 45) * 60000;
    }
  }

  add(now - 150 * 60000, 40);
  add(now - 80 * 60000, 40);
  return sessions;
}

function pastDay(daysAgo: number, hour: number): number {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, hour).getTime();
}

function sampleArchive(shop: Board): FinishedRecord[] {
  const random = randomSource(7);
  const records: FinishedRecord[] = [];
  for (let daysAgo = 3; daysAgo <= 280; daysAgo += 2 + Math.floor(random() * 6)) {
    const [title, labelIds, checkedItems] = PAST_TASKS[Math.floor(random() * PAST_TASKS.length)];
    records.push({
      cardId: uid(),
      boardId: shop.id,
      cardTitle: title,
      boardTitle: shop.title,
      doneAt: pastDay(daysAgo, 16),
      skillIds: [],
      labelIds,
      goalIds: [],
      checkedItems,
    });
  }
  return records;
}

function sampleGoals(): Goal[] {
  const today = new Date();
  const year = today.getFullYear();
  const start = `${year}-01-01`;
  const random = randomSource(11);
  const runs: Goal['entries'] = [];
  for (let cursor = new Date(year, 0, 2); cursor < today; cursor.setDate(cursor.getDate() + 3 + Math.floor(random() * 4))) {
    runs.push({ id: uid(), day: toDateKey(cursor), amount: 4 + Math.round(random() * 6) });
  }
  const base = { year, startDay: start, entries: [], createdAt: new Date(year, 0, 1).getTime() };
  return [
    {
      ...base,
      id: uid(),
      title: 'Finish 60 shop tasks',
      metric: 'tasks',
      target: 60,
      sources: { tagIds: [], skillIds: ['craft', 'words'] },
    },
    {
      ...base,
      id: uid(),
      title: '250 hours of craft',
      metric: 'hours',
      target: 250,
      sources: { tagIds: ['design'], skillIds: [] },
    },
    {
      ...base,
      id: uid(),
      title: 'Run 500 km',
      metric: 'manual',
      target: 500,
      unit: 'km',
      sources: { tagIds: [], skillIds: ['health'] },
      entries: runs,
    },
  ];
}

export function createSampleWorkspace(): Workspace {
  const efforts = new Map<string, number>();
  const boards = SAMPLE.map((sample): Board => {
    const cards: Record<string, Card> = {};
    const columns: Column[] = sample.columns.map((column, index) => ({
      id: uid(),
      title: column.title,
      ...(index === sample.columns.length - 1 ? { done: true } : {}),
      cardIds: column.cards.map((seed) => {
        const id = uid();
        efforts.set(id, seed.effort ?? 1);
        cards[id] = {
          id,
          title: seed.title,
          description: seed.description ?? '',
          labelIds: seed.labels ?? [],
          due: seed.due === undefined ? null : dateKeyFromToday(seed.due),
          checklist: (seed.checklist ?? []).map(([text, done]) => ({ id: uid(), text, done })),
          pinned: seed.pinned ?? false,
          skillIds: [...(sample.skills ?? [])],
          goalIds: [],
          ...(seed.finished === undefined ? {} : { doneAt: finishedDaysAgo(seed.finished) }),
        };
        return id;
      }),
    }));
    return {
      id: uid(),
      title: sample.title,
      color: sample.color,
      columns,
      cards,
      ...(sample.skills ? { defaultSkillIds: [...sample.skills] } : {}),
    };
  });

  return {
    labels: SAMPLE_LABELS,
    boards,
    activeBoardId: boards[0].id,
    sessions: sampleSessions(boards, efforts),
    timer: null,
    skills: SAMPLE_SKILLS,
    goals: sampleGoals(),
    finishedArchive: sampleArchive(boards[0]),
    ...sampleHabits(),
    rest: { weekdays: [0], days: [], weeklyTarget: 4 },
    profile: { name: 'Sam', emoji: '🦊', bio: 'Potter, runner, slow reader.', word: 'Steady', intention: 'Ship the shop and run the half marathon.' },
    journal: sampleJournal(),
    circleLinks: [],
  };
}

function sampleJournal(): JournalEntry[] {
  const lines: [number, string, JournalEntry['prompts']][] = [
    [1, 'Long glaze day. The new blue finally behaves.', { win: 'Three mugs out of the kiln, no cracks', lesson: 'Thinner coats', grateful: 'A quiet studio' }],
    [2, '', { win: 'Ran 8 km without stopping', grateful: 'Sunny morning' }],
    [4, 'Slow day, mostly admin. That counts too.', { lesson: 'Batch the emails' }],
  ];
  return lines.map(([daysAgo, text, prompts]) => ({
    id: uid(),
    day: toDateKey(new Date(pastDay(daysAgo, 21))),
    kind: 'day' as const,
    text,
    prompts,
    updatedAt: pastDay(daysAgo, 21),
  }));
}

/** Two habits with ten weeks of mostly-kept history, a few gaps included. */
function sampleHabits(): { habits: Habit[]; checkIns: CheckIn[] } {
  const habits: Habit[] = [
    { id: 'meditate', name: 'Meditate', icon: '🧘', kind: 'check', target: 1, perWeek: 5, skillId: 'health', createdAt: pastDay(70, 8) },
    { id: 'water', name: 'Water', icon: '💧', kind: 'count', target: 8, unit: 'glasses', perWeek: 7, skillId: 'health', createdAt: pastDay(70, 8) },
    { id: 'sleep', name: 'Sleep', icon: '😴', kind: 'number', target: 1, unit: 'hours', perWeek: 7, createdAt: pastDay(70, 8) },
  ];
  const random = randomSource(7);
  const checkIns: CheckIn[] = [];
  for (let daysAgo = 70; daysAgo >= 1; daysAgo -= 1) {
    const day = toDateKey(new Date(pastDay(daysAgo, 12)));
    if (random() < 0.7) checkIns.push({ id: uid(), habitId: 'meditate', day, value: 1, at: pastDay(daysAgo, 7) });
    const glasses = Math.floor(4 + random() * 6);
    checkIns.push({ id: uid(), habitId: 'water', day, value: glasses, at: pastDay(daysAgo, 20) });
    checkIns.push({ id: uid(), habitId: 'sleep', day, value: Math.round((6 + random() * 2.5) * 2) / 2, at: pastDay(daysAgo, 8) });
  }
  checkIns.push({ id: uid(), habitId: 'water', day: toDateKey(new Date()), value: 3, at: Date.now() });
  return { habits, checkIns };
}
