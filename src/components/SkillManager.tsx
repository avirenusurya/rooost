import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { dotColor, LABEL_COLORS } from '../board/labels';
import {
  activeSkills,
  MAX_SKILL_ICON,
  MAX_SKILL_NAME,
  MAX_SKILLS,
  sameName,
  STARTER_SKILLS,
} from '../board/skills';
import { uid, type Board, type Label, type LabelColor, type Skill } from '../board/types';
import { formatXp, levelInfo } from '../board/xp';
import { ChevronRightIcon, CloseIcon, GripIcon, PlusIcon } from './Icons';

type SkillManagerProps = {
  skills: Skill[];
  labels: Label[];
  xpBySkill: Map<string, number>;
  board: Board;
  gamify: boolean;
  onAdd: (skill: Skill) => void;
  onUpdate: (id: string, patch: Partial<Omit<Skill, 'id'>>) => void;
  onDelete: (id: string) => void;
  onMove: (activeId: string, overId: string) => void;
  onSetDefaults: (skillIds: string[]) => void;
  onToggleGamify: () => void;
  onClose: () => void;
};

const DUPLICATE = 'You already have a skill with that name';

function nextColor(skills: Skill[]): LabelColor {
  return LABEL_COLORS.find((color) => !skills.some((skill) => skill.color === color)) ?? 'blue';
}

type RowProps = {
  skill: Skill;
  labels: Label[];
  xp: number;
  canMove: boolean;
  gamify: boolean;
  isDuplicate: (name: string, ownId: string) => boolean;
  onUpdate: SkillManagerProps['onUpdate'];
  onDelete: SkillManagerProps['onDelete'];
  onError: (message: string) => void;
};

function SkillRow({ skill, labels, xp, canMove, gamify, isDuplicate, onUpdate, onDelete, onError }: RowProps) {
  const [name, setName] = useState(skill.name);
  const [icon, setIcon] = useState(skill.icon ?? '');
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } =
    useSortable({ id: skill.id, disabled: confirming });

  useEffect(() => setName(skill.name), [skill.name]);
  useEffect(() => setIcon(skill.icon ?? ''), [skill.icon]);

  const commitName = () => {
    const next = name.trim();
    if (!next || next === skill.name) return setName(skill.name);
    if (isDuplicate(next, skill.id)) {
      setName(skill.name);
      return onError(DUPLICATE);
    }
    onError('');
    onUpdate(skill.id, { name: next });
  };

  const commitIcon = () => {
    const next = icon.trim();
    if (next === (skill.icon ?? '')) return;
    onUpdate(skill.id, { icon: next || undefined });
  };

  const linkedTags = labels.filter((label) => skill.tagIds.includes(label.id));
  const level = levelInfo(xp).level;

  return (
    <li
      ref={setNodeRef}
      className={isDragging ? 'tag-item is-dragging' : 'tag-item'}
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
    >
      {confirming ? (
        <div className="tag-row tag-row--confirm skill-confirm">
          <span className="tag-confirm-text">
            Delete “{skill.name}”?{' '}
            {xp >= 1 ? `Its ${formatXp(xp)} XP will be lost. Archiving keeps it.` : 'Archiving keeps it out of the way instead.'}
          </span>
          <button type="button" className="btn btn--plain btn--small" onClick={() => setConfirming(false)}>
            Keep
          </button>
          <button
            type="button"
            className="btn btn--soft btn--small"
            onClick={() => {
              setConfirming(false);
              onUpdate(skill.id, { archived: true });
            }}
          >
            Archive
          </button>
          <button type="button" className="btn btn--dark btn--small" onClick={() => onDelete(skill.id)}>
            Delete
          </button>
        </div>
      ) : (
        <div className="tag-row">
          {canMove && (
            <button
              ref={setActivatorNodeRef}
              type="button"
              className="tag-grip"
              {...attributes}
              {...listeners}
              aria-label={`Move ${skill.name}`}
            >
              <GripIcon size={14} />
            </button>
          )}
          <button
            type="button"
            className="tag-dot"
            style={{ background: dotColor(skill.color) }}
            aria-label={`Change colour of ${skill.name}`}
            aria-expanded={picking}
            onClick={() => setPicking((value) => !value)}
          />
          <input
            className="skill-icon-input"
            value={icon}
            maxLength={MAX_SKILL_ICON}
            placeholder="☆"
            aria-label={`Icon for ${skill.name}`}
            onChange={(event) => setIcon(event.target.value)}
            onBlur={commitIcon}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
          <input
            className="tag-name"
            value={name}
            maxLength={MAX_SKILL_NAME}
            aria-label={`Name of skill ${skill.name}`}
            onChange={(event) => setName(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
          {gamify && <span className="tag-count">Lv {level}</span>}
          <button
            type="button"
            className={open ? 'icon-btn skill-more is-open' : 'icon-btn skill-more'}
            aria-label={`More for ${skill.name}`}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <ChevronRightIcon size={14} />
          </button>
        </div>
      )}
      {picking && !confirming && (
        <div className="tag-colors" role="group" aria-label={`Colour for ${skill.name}`}>
          {LABEL_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={color === skill.color ? 'tag-color is-on' : 'tag-color'}
              style={{ background: dotColor(color) }}
              aria-label={color}
              aria-pressed={color === skill.color}
              onClick={() => {
                onUpdate(skill.id, { color });
                setPicking(false);
              }}
            />
          ))}
        </div>
      )}
      {open && !confirming && (
        <div className="skill-extra">
          <p className="skill-extra-label">
            Cards with these tags count too{linkedTags.length > 0 ? `, past work included` : ''}
          </p>
          <div className="field-row">
            {labels.map((label) => {
              const on = skill.tagIds.includes(label.id);
              return (
                <button
                  key={label.id}
                  type="button"
                  className={on ? 'chip chip--well is-on' : 'chip chip--well'}
                  aria-pressed={on}
                  onClick={() =>
                    onUpdate(skill.id, {
                      tagIds: on ? skill.tagIds.filter((id) => id !== label.id) : [...skill.tagIds, label.id],
                    })
                  }
                >
                  <i style={{ background: dotColor(label.color) }} />
                  {label.name}
                </button>
              );
            })}
            {labels.length === 0 && <span className="field-empty">No tags yet</span>}
          </div>
          <div className="skill-extra-actions">
            <button type="button" className="btn btn--plain btn--small" onClick={() => onUpdate(skill.id, { archived: true })}>
              Archive
            </button>
            <button type="button" className="delete-card" onClick={() => setConfirming(true)}>
              Delete skill
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

export function SkillManager({
  skills,
  labels,
  xpBySkill,
  board,
  gamify,
  onAdd,
  onUpdate,
  onDelete,
  onMove,
  onSetDefaults,
  onToggleGamify,
  onClose,
}: SkillManagerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const addField = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [deletingArchived, setDeletingArchived] = useState<string | null>(null);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) {
      node.showModal();
      node.focus();
    }
    return () => node?.close();
  }, []);

  const active = activeSkills(skills);
  const archived = skills.filter((skill) => skill.archived);
  const full = active.length >= MAX_SKILLS;
  const defaults = board.defaultSkillIds ?? [];

  const isDuplicate = (name: string, ownId: string) =>
    skills.some((skill) => skill.id !== ownId && sameName(skill.name, name));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const finishDrag = ({ active: dragged, over }: DragEndEvent) => {
    dragging.current = false;
    if (over && dragged.id !== over.id) onMove(String(dragged.id), String(over.id));
  };

  const create = (fields: Pick<Skill, 'name'> & Partial<Skill>) => {
    if (full) return;
    if (isDuplicate(fields.name, '')) return setError(DUPLICATE);
    setError('');
    onAdd({ id: uid(), color: nextColor(skills), tagIds: [], celebratedLevel: 0, ...fields });
  };

  const add = () => {
    const name = draft.trim();
    if (!name) return;
    create({ name });
    setDraft('');
    addField.current?.focus();
  };

  const starters = STARTER_SKILLS.filter((starter) => !skills.some((skill) => sameName(skill.name, starter.name)));

  return (
    <dialog
      ref={dialog}
      className="confirm tags skills-manager"
      tabIndex={-1}
      aria-labelledby="skills-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          if (dragging.current) return;
          event.stopPropagation();
          onClose();
        }
      }}
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
    >
      <h2 id="skills-title">Skills</h2>
      <p className="confirm-text tags-hint">
        The parts of life you want to grow. Link cards to them, and finishing cards or tracking time
        {gamify ? ' earns XP.' : ' counts toward them.'}
      </p>

      {active.length === 0 && starters.length > 0 && (
        <div className="skill-starters">
          <p className="skill-extra-label">Start with a few</p>
          <div className="field-row">
            {starters.map((starter) => (
              <button
                key={starter.name}
                type="button"
                className="chip chip--well"
                onClick={() => create({ name: starter.name, color: starter.color, icon: starter.icon })}
              >
                <span aria-hidden="true">{starter.icon}</span>
                {starter.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {active.length > 0 && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={() => {
            dragging.current = true;
          }}
          onDragEnd={finishDrag}
          onDragCancel={() => {
            dragging.current = false;
          }}
        >
          <SortableContext items={active.map((skill) => skill.id)} strategy={verticalListSortingStrategy}>
            <ul className="tag-list">
              {active.map((skill) => (
                <SkillRow
                  key={skill.id}
                  skill={skill}
                  labels={labels}
                  xp={xpBySkill.get(skill.id) ?? 0}
                  canMove={active.length > 1}
                  gamify={gamify}
                  isDuplicate={isDuplicate}
                  onUpdate={onUpdate}
                  onDelete={onDelete}
                  onError={setError}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {error && (
        <p className="tags-error" role="alert">
          {error}
        </p>
      )}

      {full ? (
        <p className="tags-full">That’s the limit of {MAX_SKILLS} skills. Archive one to add another.</p>
      ) : (
        <form
          className="tag-add"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <input
            ref={addField}
            value={draft}
            maxLength={MAX_SKILL_NAME}
            placeholder="Add a skill"
            aria-label="New skill name"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="icon-btn icon-btn--soft" aria-label="Add skill" disabled={!draft.trim()}>
            <PlusIcon size={14} />
          </button>
        </form>
      )}

      {active.length > 0 && (
        <div className="skill-section">
          <p className="skill-extra-label">New cards on “{board.title}” start with</p>
          <div className="field-row">
            {active.map((skill) => {
              const on = defaults.includes(skill.id);
              return (
                <button
                  key={skill.id}
                  type="button"
                  className={on ? 'chip chip--well is-on' : 'chip chip--well'}
                  aria-pressed={on}
                  onClick={() => onSetDefaults(on ? defaults.filter((id) => id !== skill.id) : [...defaults, skill.id].slice(0, 3))}
                >
                  {skill.icon ? <span aria-hidden="true">{skill.icon}</span> : <i style={{ background: dotColor(skill.color) }} />}
                  {skill.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {archived.length > 0 && (
        <div className="skill-section">
          <button
            type="button"
            className="skill-archived-toggle"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((value) => !value)}
          >
            <ChevronRightIcon size={14} />
            Archived ({archived.length})
          </button>
          {showArchived && (
            <ul className="tag-list">
              {archived.map((skill) => (
                <li key={skill.id} className="tag-item">
                  {deletingArchived === skill.id ? (
                    <div className="tag-row tag-row--confirm">
                      <span className="tag-confirm-text">
                        Delete “{skill.name}” and its {formatXp(xpBySkill.get(skill.id) ?? 0)} XP?
                      </span>
                      <button type="button" className="btn btn--plain btn--small" onClick={() => setDeletingArchived(null)}>
                        Keep
                      </button>
                      <button type="button" className="btn btn--dark btn--small" onClick={() => onDelete(skill.id)}>
                        Delete
                      </button>
                    </div>
                  ) : (
                    <div className="tag-row">
                      <span className="tag-dot" style={{ background: dotColor(skill.color) }} aria-hidden="true" />
                      <span className="tag-name skill-archived-name">
                        {skill.icon ? `${skill.icon} ` : ''}
                        {skill.name}
                      </span>
                      <button
                        type="button"
                        className="btn btn--plain btn--small"
                        disabled={full}
                        title={full ? `You already have ${MAX_SKILLS} active skills` : undefined}
                        onClick={() => onUpdate(skill.id, { archived: false })}
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Delete skill ${skill.name}`}
                        onClick={() => setDeletingArchived(skill.id)}
                      >
                        <CloseIcon size={14} />
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <label className="skill-switch">
        <input type="checkbox" checked={gamify} onChange={onToggleGamify} />
        <span>
          Show XP and levels
          <small>Only on this device. Your links and progress are kept either way.</small>
        </span>
      </label>

      <div className="confirm-actions">
        <button type="button" className="btn btn--dark" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  );
}
