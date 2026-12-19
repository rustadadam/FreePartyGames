// Who has acted: one punch per player who should act. Done players are lit with a check;
// the rest are dimmed. No count text (principle 13): the wall is the count.
import type { JSX } from 'preact';
import { Check } from 'lucide-preact';
import type { Lobby } from '../../shared/types';
import { Avatar } from './Avatar';
import { playerOf } from './PlayerChip';

export interface DoneWallProps {
  lobby: Lobby;
  /** Who should act, in the order to show them (leave out players who left). */
  ids: readonly string[];
  /** Who has acted. Ids not in `ids` are ignored. */
  done: readonly string[];
  /** Avatar size (CSS length). Default 36px; use `u(n)` on the TV. */
  size?: string;
  /** Show names under the punches (small rooms, or when names matter). */
  named?: boolean;
  class?: string;
}

export function DoneWall({ lobby, ids, done, size = '36px', named, class: cls }: DoneWallProps) {
  const isDone = new Set(done);
  const n = ids.filter((id) => isDone.has(id)).length;
  const status = `${n} of ${ids.length} done`;
  return (
    <div class={`k-done${named ? ' is-named' : ''}${cls ? ` ${cls}` : ''}`} style={{ '--done-size': size } as JSX.CSSProperties}>
      <ul class="k-done-grid" aria-label={status}>
        {ids.map((id) => {
          const p = playerOf(lobby, id);
          const on = isDone.has(id);
          return (
            <li key={id} class={`k-done-item${on ? ' is-done' : ''}`}>
              <Avatar name={p?.name ?? 'Someone'} color={p?.color ?? '#9aa5b1'} size={size} label={named} away={p ? !p.connected : false} />
              {on && (
                <span class="k-done-check" aria-hidden="true">
                  <Check strokeWidth={3.5} />
                </span>
              )}
              {on && <span class="sr-only">, done</span>}
            </li>
          );
        })}
      </ul>
      <span class="sr-only" aria-live="polite">
        {status}
      </span>
    </div>
  );
}
