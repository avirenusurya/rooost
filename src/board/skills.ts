import { createContext, useContext } from 'react';
import type { Card, LabelColor, Skill } from './types';

export const MAX_SKILLS = 12;
export const MAX_SKILL_NAME = 24;
export const MAX_SKILL_ICON = 8;
export const MAX_CARD_SKILLS = 3;

export const STARTER_SKILLS: { name: string; color: LabelColor; icon: string }[] = [
  { name: 'Health', color: 'green', icon: '🌱' },
  { name: 'Mind', color: 'purple', icon: '🧠' },
  { name: 'Career', color: 'blue', icon: '💼' },
  { name: 'Craft', color: 'orange', icon: '🛠️' },
  { name: 'Relationships', color: 'pink', icon: '🤝' },
  { name: 'Money', color: 'teal', icon: '💰' },
];

export function activeSkills(skills: Skill[]): Skill[] {
  return skills.filter((skill) => !skill.archived);
}

export function sameName(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Turns a card's own skills and its tags into the skills it counts toward.
 * Archived skills still count, so their XP is kept; deleted ones are gone.
 */
export class SkillIndex {
  private readonly known: Set<string>;
  private readonly byTag = new Map<string, string[]>();

  constructor(skills: Skill[]) {
    this.known = new Set(skills.map((skill) => skill.id));
    for (const skill of skills) {
      for (const tagId of skill.tagIds) {
        const list = this.byTag.get(tagId) ?? [];
        list.push(skill.id);
        this.byTag.set(tagId, list);
      }
    }
  }

  /** Own skills first, then those coming from tags, without repeats. */
  effective(skillIds: readonly string[] | undefined, labelIds: readonly string[] | undefined): string[] {
    const result: string[] = [];
    const add = (id: string) => {
      if (this.known.has(id) && !result.includes(id)) result.push(id);
    };
    skillIds?.forEach(add);
    labelIds?.forEach((tagId) => this.byTag.get(tagId)?.forEach(add));
    return result;
  }

  ofCard(card: Card): string[] {
    return this.effective(card.skillIds, card.labelIds);
  }

  /** Skills a card gets from its tags but didn't pick itself, with the tag each came from. */
  fromTags(card: Card): Map<string, string> {
    const via = new Map<string, string>();
    for (const tagId of card.labelIds) {
      for (const skillId of this.byTag.get(tagId) ?? []) {
        if (!card.skillIds?.includes(skillId) && !via.has(skillId)) via.set(skillId, tagId);
      }
    }
    return via;
  }
}

export type SkillsApi = {
  skills: Skill[];
  index: SkillIndex;
  /** False when the person switched XP and levels off on this device. */
  gamify: boolean;
};

export const SkillsContext = createContext<SkillsApi>({ skills: [], index: new SkillIndex([]), gamify: true });
export const useSkills = () => useContext(SkillsContext);

const GAMIFY_KEY = 'rooost.gamify';

export function readGamify(): boolean {
  try {
    return localStorage.getItem(GAMIFY_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function writeGamify(on: boolean) {
  try {
    localStorage.setItem(GAMIFY_KEY, on ? 'on' : 'off');
  } catch {
    // Still applies for this visit.
  }
}
