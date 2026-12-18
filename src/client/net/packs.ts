// The host's saved custom packs: this device's localStorage, keyed by game id, plus the share link.
// A pack never goes to a server on its own: it travels in the link's #fragment, and the room keeps the
// one in use only inside its own state (see `setPack` in src/shared/protocol.ts).
import { decodePack, encodePack, packLink, packTokenFromHash, parsePack } from '../../shared/pack';
import type { CustomPack } from '../../shared/types';

const KEY = 'fpg:packs';
/** Saved packs per game, so a full device still has room for the next one. */
const MAX_SAVED_PER_GAME = 24;

function readAll(): Record<string, CustomPack[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const out: Record<string, CustomPack[]> = {};
    for (const [gameId, list] of Object.entries(raw)) {
      if (!Array.isArray(list)) continue;
      const packs = list.map(parsePack).filter((p): p is CustomPack => !!p && p.gameId === gameId);
      if (packs.length) out[gameId] = packs;
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, CustomPack[]>): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
    return true;
  } catch {
    return false; // private mode or a full device: the pack just is not kept
  }
}

export function listPacks(gameId: string): CustomPack[] {
  return readAll()[gameId] ?? [];
}

/** A name no other saved pack of this game uses: "Quiz night", then "Quiz night (2)". */
function freeName(taken: string[], name: string): string {
  if (!taken.includes(name)) return name;
  for (let n = 2; ; n++) {
    const next = `${name.slice(0, 34)} (${n})`;
    if (!taken.includes(next)) return next;
  }
}

/** Saves `pack`; `replacing` is the name it was opened under (a rename replaces, not copies). Null if it could not be kept. */
export function savePack(pack: CustomPack, replacing?: string): CustomPack | null {
  const all = readAll();
  const rest = (all[pack.gameId] ?? []).filter((p) => p.name !== replacing);
  if (rest.length >= MAX_SAVED_PER_GAME) return null;
  const saved = { ...pack, name: freeName(rest.map((p) => p.name), pack.name) };
  all[pack.gameId] = [...rest, saved].sort((a, b) => a.name.localeCompare(b.name));
  return writeAll(all) ? saved : null;
}

/** Saves a pack that arrived by link. The same pack twice is kept once. */
export function importPack(pack: CustomPack): CustomPack | null {
  const same = listPacks(pack.gameId).find((p) => JSON.stringify(p.slots) === JSON.stringify(pack.slots));
  if (same) return same;
  const all = readAll();
  const taken = (all[pack.gameId] ?? []).map((p) => p.name);
  return savePack({ ...pack, name: freeName(taken, pack.name) });
}

export function deletePack(gameId: string, name: string): void {
  const all = readAll();
  all[gameId] = (all[gameId] ?? []).filter((p) => p.name !== name);
  if (!all[gameId].length) delete all[gameId];
  writeAll(all);
}

/** The link that carries `pack` (https://site/#pack=...). */
export async function shareLink(pack: CustomPack): Promise<string> {
  return packLink(location.origin, await encodePack(pack));
}

/**
 * If the page was opened with a `#pack=` link: takes the pack out of the address bar, saves it on this
 * device and returns it. `'bad'` when the link holds no usable pack; null when there was no pack link.
 */
export async function importFromLocation(): Promise<CustomPack | 'bad' | null> {
  const token = packTokenFromHash(location.hash);
  if (!token) return null;
  history.replaceState(null, '', location.pathname + location.search);
  const pack = await decodePack(token);
  return (pack && importPack(pack)) || 'bad';
}
