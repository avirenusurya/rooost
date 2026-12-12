import type { Celebration, Floater } from '../board/useCelebrations';
import { CloseIcon } from './Icons';

/** The "+24 XP" note and the level-up or goal banner. Separate from the undo toast, so neither hides the other. */
export function Celebrations({
  floater,
  celebration,
  onDismiss,
}: {
  floater: Floater | null;
  celebration: Celebration | null;
  onDismiss: () => void;
}) {
  return (
    <>
      <div className="xp-floater-region" aria-live="polite">
        {floater && (
          <span key={floater.id} className="xp-floater">
            {floater.text}
          </span>
        )}
      </div>
      <div className="celebration-region" aria-live="polite">
        {celebration && (
          <div key={celebration.id} className="celebration" role="status">
            <span className="celebration-burst" aria-hidden="true">
              {Array.from({ length: 8 }, (_, index) => (
                <i key={index} style={{ ['--turn' as string]: `${index * 45}deg` }} />
              ))}
            </span>
            <span className="celebration-text">
              <b>{celebration.title}</b>
              <span>{celebration.text}</span>
            </span>
            <button type="button" className="icon-btn" aria-label="Close" onClick={onDismiss}>
              <CloseIcon size={14} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
