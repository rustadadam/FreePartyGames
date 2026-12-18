// Custom packs in the host's menu: pick a saved pack (or the house one), and the editor sheet where a pack
// is written, saved on this device and shared as a link. Every game's slots (`Lobby.pack.slots`) render
// here, so no game ships pack UI. The pack itself only reaches the room when picked (`setPack`).
import { useState } from 'preact/hooks';
import { Check, ChevronLeft, Pencil, Plus, Share2 } from 'lucide-preact';
import { sanitizeName, MAX_PACK_NAME_LENGTH } from '../../shared/limits';
import { entriesError, entriesToText, packError, parsePack, textToEntries } from '../../shared/pack';
import type { CustomPack, LobbyPack, PackSlot } from '../../shared/types';
import { deletePack, listPacks, savePack, shareLink } from '../net/packs';
import { ConfirmButton } from './ConfirmButton';

const noun = (slot: PackSlot, n: number): string => {
  const word = slot.itemsPerEntry.max === 1 ? 'line' : 'group';
  return `${n} ${word}${n === 1 ? '' : 's'}`;
};

/** "12 prompts" for a pack's row: its entry counts, by slot. */
const summary = (pack: CustomPack, slots: PackSlot[]): string =>
  slots.map((s) => `${pack.slots[s.key]?.length ?? 0} ${s.label.toLowerCase()}`).join(', ');

/** The menu section: which pack the next game uses. */
export function PackSection({ pack, onPick, onEdit }: { pack: LobbyPack; onPick(pack: CustomPack | null): void; onEdit(pack: CustomPack | null): void }) {
  const [saved] = useState(() => listPacks(pack.gameId));
  const active = pack.active?.name ?? null;
  return (
    <div class="menu-section">
      <h2 class="eyebrow">Custom pack</h2>
      <div class="pack-list" role="radiogroup" aria-label="Pack for the next game">
        <button type="button" role="radio" aria-checked={active === null} class="menu-row pack-pick" onClick={() => onPick(null)}>
          <Tick on={active === null} />
          <span class="switch-label">
            House pack
            <span class="switch-hint">The court’s own, built in</span>
          </span>
        </button>
        {saved.map((p) => {
          const problem = packError(p, pack.slots);
          return (
            <div class="pack-item" key={p.name}>
              <button type="button" role="radio" aria-checked={active === p.name} disabled={!!problem} class="menu-row pack-pick" onClick={() => onPick(p)}>
                <Tick on={active === p.name} />
                <span class="switch-label">
                  {p.name}
                  <span class="switch-hint">{problem ?? summary(p, pack.slots)}</span>
                </span>
              </button>
              <button type="button" class="pack-edit" aria-label={`Edit ${p.name}`} onClick={() => onEdit(p)}>
                <Pencil aria-hidden="true" strokeWidth={2.25} />
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" class="btn btn-s btn-block" onClick={() => onEdit(null)}>
        <Plus class="btn-icon" aria-hidden="true" strokeWidth={2.5} />
        Write a new pack
      </button>
    </div>
  );
}

function Tick({ on }: { on: boolean }) {
  return <span class={`pack-tick${on ? ' is-on' : ''}`} aria-hidden="true">{on && <Check strokeWidth={3.5} />}</span>;
}

/** Full-screen sheet: name, one box per slot, Save and Share. `initial` is null for a new pack. */
export function PackEditor({
  gameId,
  gameTitle,
  slots,
  initial,
  onUse,
  onClose,
}: {
  gameId: string;
  gameTitle: string;
  slots: PackSlot[];
  initial: CustomPack | null;
  /** Called with the saved pack: the menu picks it for the room. */
  onUse(pack: CustomPack): void;
  onClose(): void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(slots.map((s) => [s.key, initial ? entriesToText(initial.slots[s.key] ?? [], s) : ''])),
  );
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');

  const pack: CustomPack = {
    v: 1,
    gameId,
    name: sanitizeName(name),
    slots: Object.fromEntries(slots.map((s) => [s.key, textToEntries(texts[s.key] ?? '', s)])),
  };
  const problem = !pack.name ? 'Give your pack a name.' : (packError(pack, slots) ?? (parsePack(pack) ? null : 'This pack is too long to keep. Trim a few lines.'));

  const save = () => {
    const kept = savePack(pack, initial?.name);
    if (!kept) return setNote('This device has no room to keep it. Delete an old pack first.');
    onUse(kept);
    onClose();
  };

  const share = async () => {
    const url = await shareLink(pack);
    try {
      if (typeof navigator.share === 'function') await navigator.share({ title: pack.name, url });
      else {
        await navigator.clipboard.writeText(url);
        setNote('Link copied. Whoever opens it gets their own copy.');
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return; // closed the share sheet
      setNote('Could not copy the link. Long-press the box below and copy it.');
      setLink(url);
    }
  };
  return (
    <div class="pack-sheet" role="dialog" aria-modal="true" aria-label="Custom pack">
      <header class="pack-head">
        <button type="button" class="pack-back" aria-label="Back without saving" onClick={onClose}>
          <ChevronLeft aria-hidden="true" strokeWidth={2.5} />
        </button>
        <div class="pack-title">
          <span class="eyebrow">{gameTitle}</span>
          <input
            class="input"
            aria-label="Pack name"
            placeholder="Name this pack"
            maxLength={MAX_PACK_NAME_LENGTH}
            value={name}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
        </div>
      </header>
      <div class="pack-body">
        {slots.map((slot) => {
          const entries = pack.slots[slot.key];
          const ok = !entriesError(entries, slot);
          return (
            <label class="pack-slot" key={slot.key}>
              <span class="pack-slot-label">{slot.label}</span>
              {slot.hint && <span class="switch-hint">{slot.hint}</span>}
              <textarea
                class="input pack-text"
                rows={slot.itemsPerEntry.max === 1 ? 8 : 12}
                spellcheck={false}
                autocapitalize="sentences"
                placeholder={placeholder(slot)}
                value={texts[slot.key]}
                onInput={(e) => setTexts({ ...texts, [slot.key]: (e.target as HTMLTextAreaElement).value })}
              />
              <span class={`pack-count${ok ? ' is-ok' : ''}`}>
                {noun(slot, entries.length)} · {slot.minEntries === slot.maxEntries ? slot.minEntries : `${slot.minEntries} to ${slot.maxEntries}`}
              </span>
            </label>
          );
        })}
      </div>
      <footer class="pack-dock">
        {(note || problem) && <p class={`pack-note${note ? '' : ' is-problem'}`} role="status">{note || problem}</p>}
        {link && <input class="input pack-link" readOnly aria-label="Share link" value={link} onFocus={(e) => (e.target as HTMLInputElement).select()} />}
        <div class="pack-actions">
          <button type="button" class="btn btn-primary" disabled={!!problem} onClick={save}>
            Save and use
          </button>
          <button type="button" class="btn" disabled={!!problem} onClick={share}>
            <Share2 class="btn-icon" aria-hidden="true" strokeWidth={2.25} />
            Share link
          </button>
        </div>
        {initial && (
          <ConfirmButton
            class="btn-s btn-block btn-ghost"
            label="Delete this pack"
            confirm="Tap again to delete"
            onConfirm={() => {
              deletePack(gameId, initial.name);
              onClose();
            }}
          />
        )}
      </footer>
    </div>
  );
}

function placeholder(slot: PackSlot): string {
  if (slot.itemsPerEntry.max === 1) return 'One per line…';
  const labels = slot.itemLabels ?? ['Title', 'Item'];
  const first = labels[0];
  const rest = labels[1] ?? labels[0];
  return `${first}\n${rest.toLowerCase()}\n${rest.toLowerCase()}\n${rest.toLowerCase()}\n${rest.toLowerCase()}\n\n${first}\n…`;
}
