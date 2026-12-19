// The one menu on every device: a gear that opens a panel with, top to bottom,
//   0. How to play    (everyone, once a game is picked or on: the game's own Rules, folded),
//   1. Game settings  (the host, between games, when the selected game has any),
//      Custom pack    (the host's phone, between games, when the selected game takes one),
//   2. Sound          (only the device that plays the room's audio: Music, Sound effects, Voices and Pop-ups),
//   3. room actions: "Refresh my screen" (everyone), then the caller's own (`children`: share,
//      skip, end the game, leave).
// Phones mount it in the header, the TV in the lobby corner and in the in-game footer rail.
import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { BookOpen, ChevronDown, Settings } from 'lucide-preact';
import { clampSetting } from '../../shared/settings';
import type { CustomPack, Lobby, SettingField } from '../../shared/types';
import { music, useMusicState } from '../audio/music';
import { sfx, showsPopups, useSfxState } from '../audio/sfx';
import type { RoomClient } from '../net/room';
import { LazyRules } from './Lobby';
import { PackEditor, PackSection } from './CustomPack';

export type MenuPlacement = 'phone' | 'tv-corner' | 'tv-rail';

export function RoomMenu({
  client,
  lobby,
  placement,
  head,
  children,
}: {
  client: RoomClient;
  lobby: Lobby;
  placement: MenuPlacement;
  /** Shown first in the panel (the phone puts "who am I" here). */
  head?: ComponentChildren;
  /** Room actions, last in the panel. A function gets `close`, to shut the menu after an action. */
  children?: ComponentChildren | ((close: () => void) => ComponentChildren);
}) {
  const [open, setOpen] = useState(false);
  /** The pack editor sheet: `pack` is null for a new one. */
  const [editing, setEditing] = useState<{ pack: CustomPack | null } | null>(null);
  const root = useRef<HTMLElement>(null);
  const panelId = useId();
  const fx = useSfxState();
  const m = useMusicState();
  const close = () => setOpen(false);
  const actions = typeof children === 'function' ? children(close) : children;
  const settings = client.isHost && lobby.phase !== 'playing' ? lobby.settings : null;
  // Packs live on the host's phone (its saved list and keyboard), so the TV never offers them.
  const pack = placement === 'phone' && client.isHost && lobby.phase !== 'playing' ? lobby.pack : null;

  // Close on a tap outside or Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => root.current && !root.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <>
      <section ref={root} class={`menu menu-${placement}`} aria-label="Menu">
        <button
          type="button"
          class="menu-gear"
          aria-label="Menu"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
        >
          <Settings aria-hidden="true" strokeWidth={2.25} />
        </button>
        {open && (
          <div class="menu-panel" id={panelId}>
            {head}
            <HowToPlay lobby={lobby} />
            {settings && (
              <div class="menu-section">
                <h2 class="eyebrow">Game settings</h2>
                <GameSettings settings={settings} onSet={(key, value) => client.host({ type: 'setSetting', key, value })} />
              </div>
            )}
            {pack && (
              <PackSection
                pack={pack}
                onPick={(p) => client.host({ type: 'setPack', gameId: pack.gameId, pack: p })}
                onEdit={(p) => {
                  setEditing({ pack: p });
                  setOpen(false);
                }}
              />
            )}
            {fx.device && (
              <div class="menu-section">
                <h2 class="eyebrow">Sound</h2>
                <Switch label="Music" hint="Ballroom tunes for the lobby and each game" on={m.enabled} onChange={(on) => music.setEnabled(on)} />
                <Switch
                  label="Sound effects"
                  hint="Cheerful chimes for joins, timers, and winners"
                  on={fx.enabled}
                  onChange={(on) => {
                    sfx.setEnabled(on);
                    if (on) sfx.play('pick'); // a sample, so you hear what you turned on
                  }}
                />
                <Switch label="Voices" hint="The Prince hosting out loud, in games that have him" on={fx.voices} onChange={(on) => sfx.setVoices(on)} />
                <Switch
                  label="Pop-ups"
                  hint={fx.voices ? 'The Prince appearing on the TV' : 'Turn on Voices to show the Prince'}
                  on={showsPopups(fx)}
                  disabled={!fx.voices}
                  onChange={(on) => sfx.setPopups(on)}
                />
              </div>
            )}
            <div class="menu-section menu-actions">
              {/* The safety net when a screen looks wrong: reload the page and rejoin the saved seat. */}
              <button
                type="button"
                class={`btn${placement === 'phone' ? '' : ' btn-s'} btn-block btn-ghost`}
                onClick={() => (client.reload(), close())}
              >
                Refresh my screen
              </button>
              {actions}
            </div>
          </div>
        )}
      </section>
    {pack && editing && (
      <PackEditor
        gameId={pack.gameId}
        gameTitle={lobby.games.find((g) => g.id === pack.gameId)?.title ?? ''}
        slots={pack.slots}
        initial={editing.pack}
        onUse={(p) => client.host({ type: 'setPack', gameId: pack.gameId, pack: p })}
        onClose={() => setEditing(null)}
      />
    )}
    </>
  );
}

/** The playing (else the picked) game's Rules, folded behind one row so the panel stays short. */
function HowToPlay({ lobby }: { lobby: Lobby }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const game = lobby.games.find((g) => g.id === (lobby.currentGameId ?? lobby.selectedGameId));
  if (!game) return null;
  return (
    <div class="menu-section menu-rules" data-game={game.id}>
      <button type="button" class="menu-row menu-disclose" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <BookOpen class="menu-row-icon" aria-hidden="true" strokeWidth={2.25} />
        <span class="switch-label">
          How to play
          <span class="switch-hint">{game.title}</span>
        </span>
        <ChevronDown class="menu-chevron" aria-hidden="true" strokeWidth={2.5} />
      </button>
      {open && (
        <div class="menu-rules-body" id={id}>
          <LazyRules id={game.id} />
        </div>
      )}
    </div>
  );
}

function GameSettings({ settings, onSet }: { settings: NonNullable<Lobby['settings']>; onSet(key: string, value: number): void }) {
  // Show a tap at once and let the server's value replace it: quick repeat taps keep adding up.
  const [local, setLocal] = useState<Record<string, number>>({});
  const served = JSON.stringify(settings.values);
  useEffect(() => setLocal({}), [served, settings.gameId]);
  return (
    <>
      {settings.fields.map((f) => {
        const value = local[f.key] ?? settings.values[f.key];
        const pick = (v: number) => {
          setLocal((l) => ({ ...l, [f.key]: v }));
          onSet(f.key, v);
        };
        return f.options?.length ? (
          <OptionPicker key={f.key} field={f} value={value} onChange={pick} />
        ) : (
          <Stepper key={f.key} field={f} value={value} onChange={pick} />
        );
      })}
    </>
  );
}

function OptionPicker({ field, value, onChange }: { field: SettingField; value: number; onChange(value: number): void }) {
  const options = field.options ?? [];
  const active = clampSetting(field, value);
  return (
    <div class="menu-choice-field">
      <span class="switch-label">
        {field.label}
        {field.hint && <span class="switch-hint">{field.hint}</span>}
      </span>
      <div class="setting-options" role="radiogroup" aria-label={field.label}>
        {options.map((name, i) => {
          const on = active === i;
          return (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={on}
              class="setting-option"
              onClick={() => onChange(i)}
            >
              {name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Stepper({ field, value, onChange }: { field: SettingField; value: number; onChange(value: number): void }) {
  const step = (dir: 1 | -1) => onChange(clampSetting(field, value + dir * field.step));
  return (
    <div class="menu-row">
      <span class="switch-label">
        {field.label}
        {field.hint && <span class="switch-hint">{field.hint}</span>}
      </span>
      <span class="stepper" role="group" aria-label={field.label}>
        <button type="button" class="stepper-btn" aria-label={`Less ${field.label}`} disabled={value <= field.min} onClick={() => step(-1)}>
          −
        </button>
        <output class="stepper-value">
          {value}
          {field.unit && <span class="stepper-unit">{field.unit}</span>}
        </output>
        <button type="button" class="stepper-btn" aria-label={`More ${field.label}`} disabled={value >= field.max} onClick={() => step(1)}>
          +
        </button>
      </span>
    </div>
  );
}

function Switch({ label, hint, on, disabled, onChange }: { label: string; hint: string; on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  return (
    <button type="button" role="switch" aria-checked={on} class="menu-row switch-row" disabled={disabled} onClick={() => onChange(!on)}>
      <span class="switch-label">
        {label}
        <span class="switch-hint">{hint}</span>
      </span>
      <span class="switch" aria-hidden="true">
        <span class="switch-knob" />
      </span>
    </button>
  );
}
