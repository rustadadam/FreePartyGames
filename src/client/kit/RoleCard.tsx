// A full-page private card that tells one player their secret role at the start of a round
// (hidden-role games). Every role renders with the SAME layout, size and colors: there is no tone
// or style prop, so a glance at someone else's phone cannot spot the odd one out. Word the roles
// and details to a similar length for the same reason.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { Lock } from 'lucide-preact';
import { useServerNow } from './hooks';
import { PromptCard } from './PromptCard';

export interface RoleCardProps {
  /** Small mono line above the role, e.g. "Round 2 · your role". */
  eyebrow?: string;
  /** The big call, e.g. "You are the Forger" or "You are an artist". */
  role: ComponentChildren;
  /** Smaller text inside the card under the role (a briefing). Keep it a similar length for every role. */
  body?: ComponentChildren;
  /**
   * Hold to peek: the card sits face down and shows its face only while a finger (or Space) holds it.
   * Nothing of the face is in the page while it is down. The back is the same for every role.
   */
  peek?: boolean;
  /** What the back of a `peek` card shows. Default: a lock and "Hold to peek". */
  back?: ComponentChildren;
  /** One plain line under the card: the category or word, or what to do. */
  detail?: string;
  /** Server-ms deadline of the role phase. With `total`, a quiet bar shows it moving on by itself. */
  deadline?: number | null;
  /** Full length of the role phase in ms (the bar's 100%). */
  total?: number;
}

export function RoleCard({ eyebrow, role, body, peek, back, detail, deadline, total }: RoleCardProps) {
  const [held, setHeld] = useState(false);
  const face = (
    <PromptCard eyebrow={eyebrow} tone="accent" size="l" class="k-role-card" quiet={peek}>
      {role}
      {body && <p class="k-role-body">{body}</p>}
    </PromptCard>
  );
  const hold = (on: boolean) => () => setHeld(on);
  return (
    <section class="k-role" aria-label="Your secret role">
      {peek ? (
        <button
          type="button"
          class="k-role-peek"
          aria-pressed={held}
          aria-label="Hold to peek at your card"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            setHeld(true);
          }}
          onPointerUp={hold(false)}
          onPointerCancel={hold(false)}
          onLostPointerCapture={hold(false)}
          onBlur={hold(false)}
          onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setHeld(true)}
          onKeyUp={hold(false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          {held ? (
            face
          ) : (
            <div class="k-prompt k-prompt-l k-prompt-accent k-role-card k-role-back">
              {back ?? (
                <>
                  <Lock aria-hidden="true" strokeWidth={1.75} />
                  <span class="k-role-back-text">Hold to peek</span>
                </>
              )}
            </div>
          )}
        </button>
      ) : (
        face
      )}
      {detail && <p class="k-role-detail">{detail}</p>}
      {deadline && total ? <RoleBar deadline={deadline} total={total} /> : null}
    </section>
  );
}

function RoleBar({ deadline, total }: { deadline: number; total: number }) {
  const now = useServerNow(200);
  const frac = Math.max(0, Math.min(1, (deadline - now) / total));
  return (
    <div class="k-role-bar" role="progressbar" aria-label="Time until the round starts" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(frac * 100)}>
      <span style={{ transform: `scaleX(${frac})` }} />
    </div>
  );
}
