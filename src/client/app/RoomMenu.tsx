// The one menu on every device: a gear (labelled Settings in the lobby) that opens a panel with,
// top to bottom,
//   0. How to play    (everyone, once a game is picked or on: the game's own Rules, folded),
//      Custom pack    (the host's phone, between games, when the selected game takes one),
//   1. Room settings  (only the device that plays the room's audio: Music, Sound effects, Voices and Pop-ups),
// Game settings are not here: they sit with the game in the lobby (Settings.tsx).
//   2. room actions: "Refresh my screen" (everyone), then the caller's own (`children`: share,
//      skip, end the game, leave).
// Phones mount it in the header, the TV in the lobby corner and in the in-game footer rail.
import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { BookOpen, ChevronDown, Settings } from 'lucide-preact';
import type { CustomPack, Lobby } from '../../shared/types';
import { music, useMusicState } from '../audio/music';
import { sfx, showsPopups, useSfxState } from '../audio/sfx';
import type { RoomClient } from '../net/room';
import { HowToPlay } from './HowToPlay';
import { PackEditor, PackSection } from './CustomPack';
import { Switch } from './Settings';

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
          class={`menu-gear${lobby.phase === 'lobby' ? ' menu-gear-labelled' : ''}`}
          aria-label={lobby.phase === 'lobby' ? 'Settings' : 'Menu'}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
        >
          <Settings aria-hidden="true" strokeWidth={2.25} />
          {/* In the lobby, where people look for it, the gear says what it holds. */}
          {lobby.phase === 'lobby' && <span class="menu-gear-label">Settings</span>}
        </button>
        {open && (
          <div class="menu-panel" id={panelId}>
            {head}
            <MenuHowTo lobby={lobby} />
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
                <h2 class="eyebrow">Room settings</h2>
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

/** The playing (else the picked) game's How to play, folded behind one row so the panel stays short. */
function MenuHowTo({ lobby }: { lobby: Lobby }) {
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
          <HowToPlay id={game.id} />
        </div>
      )}
    </div>
  );
}
