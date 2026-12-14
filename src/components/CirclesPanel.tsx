import { useState } from 'react';
import { formatCode, MAX_CIRCLE_NAME } from '../board/social';
import { acceptInvite, createCircle, declineInvite } from '../board/socialCloud';
import type { CirclesState } from '../board/useCircles';

type CirclesPanelProps = {
  state: CirclesState;
  signedIn: boolean;
  /** True during the sample, when nothing may reach other people. */
  paused: boolean;
  onSignIn: () => void;
  onRefresh: () => Promise<void>;
  onShareStats: (share: boolean) => Promise<void>;
  onOpenCircle: (id: string) => void;
  notify: (message: string) => void;
};

const ACCEPT_TEXT = {
  joined: 'You joined the circle',
  gone: 'That invite was withdrawn',
  full: 'That circle is full (12 people)',
  'too-many': 'You’re in 20 circles already. Leave one first.',
} as const;

/** Circles on the Profile page: your code, invites waiting for you, and the circles you're in. */
export function CirclesPanel({ state, signedIn, paused, onSignIn, onRefresh, onShareStats, onOpenCircle, notify }: CirclesPanelProps) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (paused) {
    body = <p className="panel-empty">Circles are off while you look at the sample. Your own circles come back with your boards.</p>;
  } else if (!signedIn) {
    body = (
      <div className="circles-empty">
        <p>Circles let you chat, share goals and see who showed up this week. They need cloud sync, so you have an account to invite people to.</p>
        <button type="button" className="btn btn--dark btn--small" onClick={onSignIn}>
          Sign in to use circles
        </button>
      </div>
    );
  } else if (state.status === 'missing') {
    body = (
      <p className="panel-empty">
        Circles aren’t switched on for this server yet. Whoever runs it needs to run <code>supabase/social.sql</code> once.
      </p>
    );
  } else if (state.status === 'error') {
    body = (
      <div className="circles-empty">
        <p>Couldn’t load your circles.</p>
        <button type="button" className="btn btn--plain btn--small" onClick={() => void onRefresh()}>
          Try again
        </button>
      </div>
    );
  } else if (state.status !== 'ready') {
    body = <p className="panel-empty">Loading your circles…</p>;
  } else {
    const { me, circles, invites } = state;
    body = (
      <div className="circles">
        <div className="circles-me">
          <div>
            <span className="field-label">Your friend code</span>
            <div className="circles-code">
              <b>{formatCode(me.code)}</b>
              <button
                type="button"
                className="btn btn--plain btn--small"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(formatCode(me.code))
                    .then(() => notify('Code copied'))
                    .catch(() => notify('Couldn’t copy. Select the code instead.'))
                }
              >
                Copy
              </button>
            </div>
            <p className="goal-help">Give it to a friend so they can invite you. You still choose whether to join.</p>
          </div>
          <label className="circles-share">
            <input
              type="checkbox"
              checked={me.shareStats}
              disabled={busy}
              onChange={(event) => {
                const share = event.target.checked;
                void run(() => onShareStats(share));
              }}
            />
            <span>
              <b>Share my week with my circles</b>
              <span className="goal-help">Days active, XP, hours and streak this week. Never card titles or your journal.</span>
            </span>
          </label>
        </div>

        {invites.length > 0 && (
          <ul className="circles-invites" aria-label="Invites">
            {invites.map((invite) => (
              <li key={invite.id}>
                <span>
                  {invite.from ? `${invite.from.emoji} ${invite.from.name}` : 'Someone'} invited you to <b>{invite.circleName}</b>
                </span>
                <span className="circles-invite-actions">
                  <button
                    type="button"
                    className="btn btn--plain btn--small"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await declineInvite(invite.id);
                        await onRefresh();
                      })
                    }
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    className="btn btn--dark btn--small"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const result = await acceptInvite(invite.id);
                        notify(ACCEPT_TEXT[result] ?? 'Done');
                        await onRefresh();
                        if (result === 'joined') onOpenCircle(invite.circleId);
                      })
                    }
                  >
                    Join
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}

        {circles.length > 0 ? (
          <ul className="circles-list" aria-label="Your circles">
            {circles.map((circle) => (
              <li key={circle.id}>
                <button type="button" className="circles-item" onClick={() => onOpenCircle(circle.id)}>
                  <b>{circle.name}</b>
                  <span className="circles-faces" aria-hidden="true">
                    {circle.members.slice(0, 6).map((member) => (
                      <span key={member.userId}>{member.emoji}</span>
                    ))}
                  </span>
                  <span className="goal-help">
                    {circle.members.length} {circle.members.length === 1 ? 'person' : 'people'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="goal-help">No circles yet. Start one and invite a friend with their code.</p>
        )}

        <form
          className="field-row"
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = name.trim();
            if (!trimmed) return;
            void run(async () => {
              const id = await createCircle(trimmed);
              setName('');
              await onRefresh();
              onOpenCircle(id);
            });
          }}
        >
          <input
            className="goal-input"
            value={name}
            maxLength={MAX_CIRCLE_NAME}
            placeholder="Name a new circle, e.g. Study gang"
            aria-label="New circle name"
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="btn btn--dark btn--small" disabled={busy || !name.trim()}>
            Start circle
          </button>
        </form>
      </div>
    );
  }

  return (
    <section className="panel" aria-label="Circles">
      <div className="panel-head">
        <h2>Circles</h2>
      </div>
      {body}
    </section>
  );
}
