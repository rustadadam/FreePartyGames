// Settings, in the two places a guest would look for them:
//   - Game settings belong to the game, so they live in its Next up card: the host edits them
//     there (TV), and every other guest reads them there as one line. The host's phone has no
//     Next up card, so it gets the same editor as a card at the bottom of the lobby and under
//     the results. No menu to open.
//   - Room settings belong to this device (Music, Sound effects, Voices, Pop-ups): the gear menu,
//     labelled Settings in the lobby.
import { useEffect, useState } from 'preact/hooks';
import { clampSetting } from '../../shared/settings';
import type { Lobby, SettingField } from '../../shared/types';
import type { RoomClient } from '../net/room';

/** Whether this device may change the selected game's settings now (the host, between games). */
export function canEditSettings(lobby: Lobby, client?: RoomClient): client is RoomClient {
  return !!client && !!lobby.settings?.fields.length && client.isHost && lobby.phase !== 'playing';
}

/** The host's editor for the selected game's settings; `inline` drops the card, for Next up. */
export function GameSettingsCard({ lobby, client, inline }: { lobby: Lobby; client?: RoomClient; inline?: boolean }) {
  const settings = lobby.settings;
  if (!settings || !canEditSettings(lobby, client)) return null;
  const title = lobby.games.find((g) => g.id === settings.gameId)?.title ?? 'this game';
  return (
    <section class={`game-settings${inline ? ' game-settings-inline' : ''}`} aria-label={`Settings for ${title}`}>
      <span class="eyebrow">{inline ? 'Settings' : `Settings for ${title}`}</span>
      <GameSettings settings={settings} onSet={(key, value) => client.host({ type: 'setSetting', key, value })} />
    </section>
  );
}

/** The selected game's settings in a line, for everyone ("Rounds 5 · Looking time 10 s"), or null. */
export function settingsSummary(lobby: Lobby): string | null {
  const s = lobby.settings;
  if (!s || s.gameId !== lobby.selectedGameId || !s.fields.length) return null;
  return s.fields
    .map((f) => {
      const v = s.values[f.key];
      const shown = f.options?.length ? (f.options[clampSetting(f, v)] ?? String(v)) : `${v}${f.unit ? ` ${f.unit}` : ''}`;
      return `${f.label} ${shown}`;
    })
    .join(' · ');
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

export function Switch({ label, hint, on, disabled, onChange }: { label: string; hint: string; on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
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
