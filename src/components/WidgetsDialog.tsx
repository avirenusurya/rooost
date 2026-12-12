import { useLayoutEffect, useRef, useState } from 'react';
import type { WidgetState } from '../board/useWidgets';
import { createLink, updateLink, widgetUrl, WidgetsNotSetUp } from '../board/widgetCloud';

type WidgetsDialogProps = {
  signedIn: boolean;
  state: WidgetState;
  onSignIn: () => void;
  onChanged: () => void;
  onClose: () => void;
};

const when = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Make, limit and revoke the secret links widgets use. */
export function WidgetsDialog({ signedIn, state, onSignIn, onChanged, onClose }: WidgetsDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('Notion');
  const [canWrite, setCanWrite] = useState(false);
  const [made, setMade] = useState<{ name: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => node?.close();
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChanged();
    } catch (failure) {
      setError(failure instanceof WidgetsNotSetUp ? 'Widgets aren’t set up on this server yet.' : 'That didn’t work. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (!signedIn) {
    body = (
      <>
        <p className="confirm-text">
          Widgets read your boards from your account, so they need cloud sync. Sign in, and widgets in Notion, on your desktop or
          on your phone can show today’s time, habits and deadlines.
        </p>
        <div className="confirm-actions">
          <button type="button" className="btn btn--soft" onClick={onClose}>
            Not now
          </button>
          <button type="button" className="btn btn--dark" onClick={onSignIn}>
            Sign in
          </button>
        </div>
      </>
    );
  } else if (state.status === 'missing') {
    body = (
      <p className="confirm-text">
        Widgets aren’t set up on this rooost server yet. Its owner needs to run <code>supabase/widget.sql</code> once in the
        Supabase SQL editor.
      </p>
    );
  } else if (state.status !== 'ready') {
    body = <p className="confirm-text">Loading your widget links…</p>;
  } else {
    body = (
      <>
        {made ? (
          <div className="widget-made">
            <p className="confirm-text">
              Your link for <b>{made.name}</b>. It’s shown only this once, so copy it now. Anyone with it can see{' '}
              {canWrite ? 'and change ' : ''}what the widget shows.
            </p>
            <div className="widget-made-url">
              <input readOnly value={made.url} aria-label="Widget link" onFocus={(event) => event.target.select()} />
              <button
                type="button"
                className="btn btn--dark btn--small"
                onClick={() => {
                  void navigator.clipboard?.writeText(made.url).then(() => setCopied(true));
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="goal-help">
              In Notion, type <b>/embed</b>, paste the link and press Enter. Drag the corner to size it.
            </p>
            <button type="button" className="btn btn--plain btn--small" onClick={() => setMade(null)}>
              Done
            </button>
          </div>
        ) : (
          <form
            className="goal-form"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const token = await createLink(name, canWrite);
                setMade({ name: name.trim() || 'Widget', url: widgetUrl(token) });
                setCopied(false);
              });
            }}
          >
            <label className="goal-field">
              <span className="field-label">New widget link</span>
              <input className="goal-input" value={name} maxLength={60} placeholder="Notion" onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="widget-allow">
              <input type="checkbox" checked={canWrite} onChange={(event) => setCanWrite(event.target.checked)} />
              <span>
                <b>Allow changes</b>: add tasks and notes, set deadlines, run the timer and tick habits. Nothing can be deleted
                from a widget.
              </span>
            </label>
            <div className="confirm-actions goal-actions">
              <button type="button" className="btn btn--soft" onClick={onClose}>
                Close
              </button>
              <button type="submit" className="btn btn--dark" disabled={busy || state.links.length >= 20}>
                Make link
              </button>
            </div>
          </form>
        )}

        {state.links.length > 0 && (
          <ul className="rows widget-links" aria-label="Your widget links">
            {state.links.map((link) => (
              <li key={link.id} className="row row--static">
                <div className="row-main">
                  <span className="row-title">{link.name}</span>
                  <span className="row-sub">
                    {link.canWrite ? 'Can make changes' : 'Show only'} ·{' '}
                    {link.lastUsedAt ? `used ${when.format(new Date(link.lastUsedAt))}` : 'not used yet'}
                  </span>
                </div>
                {revoking === link.id ? (
                  <>
                    <button type="button" className="btn btn--plain btn--small" onClick={() => setRevoking(null)}>
                      Keep
                    </button>
                    <button
                      type="button"
                      className="btn btn--dark btn--small"
                      disabled={busy}
                      onClick={() => void run(() => updateLink(link.id, { revoked: true })).then(() => setRevoking(null))}
                    >
                      Revoke
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn--plain btn--small"
                      disabled={busy}
                      onClick={() => void run(() => updateLink(link.id, { canWrite: !link.canWrite }))}
                    >
                      {link.canWrite ? 'Make show-only' : 'Allow changes'}
                    </button>
                    <button type="button" className="delete-card" onClick={() => setRevoking(link.id)}>
                      Revoke
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <dialog
      ref={dialog}
      className="confirm goal-dialog"
      aria-labelledby="widgets-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
    >
      <h2 id="widgets-title">Widgets</h2>
      {body}
      {error && (
        <p className="tags-error" role="alert">
          {error}
        </p>
      )}
      {signedIn && state.status !== 'ready' && (
        <div className="confirm-actions">
          <button type="button" className="btn btn--soft" onClick={onClose}>
            Close
          </button>
        </div>
      )}
    </dialog>
  );
}
