import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  defaultAnimateLayoutChanges,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  type AnimateLayoutChanges,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useOpenContextMenu } from '../board/contextMenu';
import { formatFinished } from '../board/dates';
import { finishedOn, type Card, type Column as ColumnData } from '../board/types';
import { PlusIcon } from './Icons';
import { Menu } from './Menu';
import { SortableCard } from './TaskCard';

const ADD_ANOTHER_KEY =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

// Keeps the cursor in the box, so a button press isn't mistaken for clicking away.
const keepFocus = (event: MouseEvent) => event.preventDefault();

const animateLayoutChanges: AnimateLayoutChanges = (args) =>
  defaultAnimateLayoutChanges({ ...args, wasDragging: true });

/** The Done column's cards from before today, which it keeps out of sight unless asked. */
type Earlier = { count: number; shown: boolean; today: string; onToggle: () => void };

type ColumnProps = {
  column: ColumnData;
  cards: Card[];
  isDone: boolean;
  earlier: Earlier | null;
  filtering: boolean;
  composing: boolean;
  isNew: boolean;
  onCompose: (columnId: string | null) => void;
  onAddCard: (columnId: string, title: string, open: boolean) => void;
  onOpenCard: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  canSort: boolean;
  onSort: (id: string) => void;
  onClearDone: () => void;
};

function EmptyColumn({ text }: { text: string }) {
  return (
    <div className="column-empty">
      <svg width="72" height="56" viewBox="0 0 72 56" aria-hidden="true">
        <rect x="10" y="14" width="34" height="30" rx="8" transform="rotate(-9 27 29)" className="stack-a" />
        <rect x="28" y="12" width="34" height="30" rx="8" transform="rotate(8 45 27)" className="stack-b" />
      </svg>
      <p>{text}</p>
    </div>
  );
}

function Composer({
  onSubmit,
  onClose,
}: {
  /** `open` is true when the card was added on purpose, so its details open next. */
  onSubmit: (title: string, open: boolean) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState('');
  // Read and cleared at once, so a blur that follows a submit can't add the card twice.
  const typed = useRef('');
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    field.current?.focus();
  }, []);

  const submit = (open: boolean) => {
    const title = typed.current.trim();
    typed.current = '';
    if (title) onSubmit(title, open);
    setValue('');
    return Boolean(title);
  };

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        if (!submit(true)) field.current?.focus();
      }}
    >
      <textarea
        ref={field}
        rows={2}
        value={value}
        placeholder="What needs doing?"
        aria-label="New card title"
        onChange={(event) => {
          typed.current = event.target.value;
          setValue(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            // Ctrl or Cmd + Enter adds the card and keeps the box open for the next one.
            submit(!(event.ctrlKey || event.metaKey));
          }
          if (event.key === 'Escape') onClose();
        }}
        onBlur={(event) => {
          if (event.relatedTarget?.closest('.composer')) return;
          // Clicking away still keeps what was typed, without a window popping up.
          submit(false);
          onClose();
        }}
      />
      <div className="composer-row">
        <button type="submit" className="btn btn--dark btn--small" onMouseDown={keepFocus}>
          Add card
        </button>
        <button
          type="button"
          className="btn btn--plain btn--small"
          title={`Add this card and type the next one (${ADD_ANOTHER_KEY} + Enter)`}
          onMouseDown={keepFocus}
          onClick={() => {
            submit(false);
            field.current?.focus();
          }}
        >
          Add another
        </button>
        <button type="button" className="btn btn--plain btn--small" onMouseDown={keepFocus} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function Column({
  column,
  cards,
  isDone,
  earlier,
  filtering,
  composing,
  isNew,
  onCompose,
  onAddCard,
  onOpenCard,
  onRename,
  onDelete,
  canSort,
  onSort,
  onClearDone,
}: ColumnProps) {
  const [editing, setEditing] = useState(isNew);
  const openContextMenu = useOpenContextMenu();
  const titleField = useRef<HTMLInputElement>(null);

  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: column.id,
    data: { type: 'column' },
    disabled: { draggable: editing },
    animateLayoutChanges,
  });

  useEffect(() => {
    if (editing) {
      titleField.current?.focus();
      titleField.current?.select();
    }
  }, [editing]);

  const commitTitle = () => {
    const title = titleField.current?.value.trim();
    if (title) onRename(column.id, title);
    setEditing(false);
  };

  const emptyText = filtering
    ? 'No matching cards'
    : isDone
      ? earlier?.count
        ? 'Nothing finished yet today'
        : 'Finished work lands here'
      : 'Drag a card here or add one';

  return (
    <section
      ref={setNodeRef}
      className={[
        'column',
        isDone ? 'column--done' : '',
        isDragging ? 'is-column-placeholder' : '',
      ].join(' ')}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-label={column.title}
      onContextMenu={(event) =>
        openContextMenu(event, { kind: 'column', id: column.id, onRename: () => setEditing(true) })
      }
    >
      <header className="column-head">
        {editing ? (
          <input
            ref={titleField}
            className="column-title-input"
            defaultValue={column.title}
            aria-label="Column name"
            onBlur={commitTitle}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitTitle();
              if (event.key === 'Escape') setEditing(false);
            }}
          />
        ) : (
          <h2
            ref={setActivatorNodeRef}
            className="column-title"
            onDoubleClick={() => setEditing(true)}
            {...attributes}
            {...listeners}
            aria-label={`${column.title}, move column`}
          >
            <span className="column-name">{column.title}</span>
            <span className="column-count">{cards.length}</span>
          </h2>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={`Add a card to ${column.title}`}
          onClick={() => onCompose(column.id)}
        >
          <PlusIcon />
        </button>
        <Menu
          label={`${column.title} options`}
          items={[
            { label: 'Rename', onSelect: () => setEditing(true) },
            ...(canSort ? [{ label: 'Sort by due date', onSelect: () => onSort(column.id) }] : []),
            // Done can be cleared but not deleted, so its colour can't be lost by accident.
            ...(isDone
              ? column.cardIds.length > 0
                ? [{ label: 'Clear done cards', danger: true, onSelect: onClearDone }]
                : []
              : [{ label: 'Delete column', danger: true, onSelect: () => onDelete(column.id) }]),
          ]}
        />
      </header>

      <SortableContext items={cards.map((card) => card.id)} strategy={verticalListSortingStrategy}>
        <div className="column-list">
          {cards.map((card) => {
            // With earlier days showing, those cards say when they were finished.
            const day = finishedOn(card);
            const note = earlier?.shown && day !== earlier.today ? formatFinished(day) : null;
            return <SortableCard key={card.id} card={card} isDone={isDone} note={note} onOpen={onOpenCard} />;
          })}
          {cards.length === 0 && !composing && <EmptyColumn text={emptyText} />}
        </div>
      </SortableContext>

      {earlier && earlier.count > 0 && (
        <button
          type="button"
          className="column-earlier"
          aria-expanded={earlier.shown}
          onClick={earlier.onToggle}
        >
          {earlier.shown
            ? 'Hide earlier days'
            : `${earlier.count} finished on earlier days`}
        </button>
      )}

      <footer className="column-foot">
        {composing ? (
          <Composer
            onSubmit={(title, open) => onAddCard(column.id, title, open)}
            onClose={() => onCompose(null)}
          />
        ) : (
          <button type="button" className="add-card" onClick={() => onCompose(column.id)}>
            <PlusIcon size={14} />
            Add card
          </button>
        )}
      </footer>
    </section>
  );
}
