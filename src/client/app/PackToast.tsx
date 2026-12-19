// One warm line when a pack link was opened: the pack is on this device now and waits in the lobby menu.
import { X } from 'lucide-preact';
import type { CustomPack } from '../../shared/types';

/** "second-witness" -> "Second Witness". Good enough to name the game a pack is for. */
const gameName = (id: string): string => id.replace(/-/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());

export function PackToast({ arrived, onClose }: { arrived: CustomPack | 'bad' | null; onClose(): void }) {
  if (!arrived) return null;
  return (
    <div class="pack-toast" role="status">
      <p>
        {arrived === 'bad'
          ? 'That pack link did not open. Ask your friend to send it again.'
          : `“${arrived.name}” is in your pack shelf. Host a ${gameName(arrived.gameId)} game, then pick it under Custom pack in the menu.`}
      </p>
      <button type="button" class="pack-toast-close" aria-label="Dismiss" onClick={onClose}>
        <X aria-hidden="true" strokeWidth={2.5} />
      </button>
    </div>
  );
}
