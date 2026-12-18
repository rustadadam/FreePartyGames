// Custom packs: the host's own prompts, words or questions for a game. Pure helpers shared by the room
// engine (validation), the editor (live errors, text <-> entries) and the share link (encode/decode).
// No zod, so the client shell can use it; protocol.ts wraps parsePack in a zod schema for the socket.
import {
  MAX_PACK_BYTES,
  MAX_PACK_ENTRIES,
  MAX_PACK_ITEMS_PER_ENTRY,
  MAX_PACK_ITEM_LENGTH,
  MAX_PACK_NAME_LENGTH,
  MAX_PACK_SLOTS,
  sanitizeName,
} from './limits';
import type { CustomPack, PackSlot } from './types';

const GAME_ID = /^[a-z][a-z0-9-]{1,31}$/;
const SLOT_KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,23}$/;

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

// ---------- structure ----------

/**
 * Checks the shape and hard caps of untrusted pack data and returns a cleaned copy (strings trimmed,
 * control characters stripped), or null. It knows nothing about any game: see packError for that.
 */
export function parsePack(raw: unknown): CustomPack | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || typeof r.gameId !== 'string' || !GAME_ID.test(r.gameId)) return null;
  if (typeof r.name !== 'string' || r.name.length > 200) return null;
  const name = sanitizeName(r.name);
  if (!name || name.length > MAX_PACK_NAME_LENGTH) return null;
  const rawSlots = r.slots;
  if (!rawSlots || typeof rawSlots !== 'object' || Array.isArray(rawSlots)) return null;
  const keys = Object.keys(rawSlots);
  if (keys.length > MAX_PACK_SLOTS) return null;
  const slots: Record<string, string[][]> = {};
  for (const key of keys) {
    const list = (rawSlots as Record<string, unknown>)[key];
    if (!SLOT_KEY.test(key) || !Array.isArray(list) || list.length > MAX_PACK_ENTRIES) return null;
    const entries: string[][] = [];
    for (const entry of list) {
      if (!Array.isArray(entry) || !entry.length || entry.length > MAX_PACK_ITEMS_PER_ENTRY) return null;
      const items: string[] = [];
      for (const item of entry) {
        if (typeof item !== 'string' || item.length > MAX_PACK_ITEM_LENGTH * 4) return null;
        const clean = sanitizeName(item);
        if (!clean || clean.length > MAX_PACK_ITEM_LENGTH) return null;
        items.push(clean);
      }
      entries.push(items);
    }
    slots[key] = entries;
  }
  const pack: CustomPack = { v: 1, gameId: r.gameId, name, slots };
  return utf8(JSON.stringify(pack)).length <= MAX_PACK_BYTES ? pack : null;
}

// ---------- against a game's slots ----------

const isLines = (slot: PackSlot): boolean => slot.itemsPerEntry.max === 1;
const clip = (s: string): string => (s.length > 24 ? `${s.slice(0, 23)}…` : s);

/** What is wrong with one slot's entries, in a sentence the host can act on, or null when they fit. */
export function entriesError(entries: string[][], slot: PackSlot): string | null {
  const { minEntries: min, maxEntries: max, itemsPerEntry: per, maxItemLength: len } = slot;
  const noun = isLines(slot) ? 'line' : 'group';
  if (entries.length < min) {
    const need = min - entries.length;
    return `${slot.label}: add ${need} more ${noun}${need === 1 ? '' : 's'} (at least ${min})`;
  }
  if (entries.length > max) return `${slot.label}: at most ${max} ${noun}s, you have ${entries.length}`;
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.length < per.min || entry.length > per.max) {
      const after = isLines(slot) ? '' : ' after the title';
      const [a, b] = isLines(slot) ? [per.min, per.max] : [per.min - 1, per.max - 1];
      const range = a === b ? `${a}` : `${a} to ${b}`;
      return `${slot.label}: “${clip(entry[0] ?? '')}” needs ${range} item${b === 1 ? '' : 's'}${after}`;
    }
    for (const item of entry) {
      if (!item || item.length > len) return `${slot.label}: “${clip(item)}” is over ${len} characters`;
    }
    const key = entry.join('\u0000').toLowerCase();
    if (seen.has(key)) return `${slot.label}: “${clip(entry[0])}” appears twice`;
    seen.add(key);
  }
  return null;
}

/** What is wrong with the pack for a game with these slots, or null. */
export function packError(pack: CustomPack, slots: PackSlot[]): string | null {
  for (const key of Object.keys(pack.slots)) {
    if (!slots.some((s) => s.key === key)) return `“${key}” is not used by this game`;
  }
  for (const slot of slots) {
    const error = entriesError(pack.slots[slot.key] ?? [], slot);
    if (error) return error;
  }
  return null;
}

/** Entries per slot key, for the lobby summary. */
export function packCounts(pack: CustomPack): Record<string, number> {
  return Object.fromEntries(Object.entries(pack.slots).map(([key, entries]) => [key, entries.length]));
}

// ---------- editor text ----------

/**
 * One slot as the host types it. Lines: one entry per line. Groups: a title line, then its items,
 * and a blank line between groups. Empty lines never become entries.
 */
export function textToEntries(text: string, slot: PackSlot): string[][] {
  const rows = text.split(/\r?\n/).map(sanitizeName);
  if (isLines(slot)) return rows.filter(Boolean).map((row) => [row]);
  const groups: string[][] = [];
  let open: string[] = [];
  for (const row of [...rows, '']) {
    if (row) open.push(row);
    else if (open.length) {
      groups.push(open);
      open = [];
    }
  }
  return groups;
}

export function entriesToText(entries: string[][], slot: PackSlot): string {
  return entries.map((e) => e.join('\n')).join(isLines(slot) ? '\n' : '\n\n');
}

// ---------- share link ----------

/** The URL fragment key: `https://site/#pack=<token>`. The fragment never reaches the server. */
export const PACK_HASH_KEY = 'pack';
/** A token is 'z' (deflate-raw) or 'j' (plain JSON) followed by base64url. Longer than this is not ours. */
const MAX_TOKEN_CHARS = Math.ceil((MAX_PACK_BYTES * 4) / 3) + 8;

interface Streams {
  CompressionStream?: new (format: 'deflate-raw') => TransformStream<Uint8Array, Uint8Array>;
  DecompressionStream?: new (format: 'deflate-raw') => TransformStream<Uint8Array, Uint8Array>;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** Pipes `bytes` through a transform and collects the output; null if it fails or grows past `max`. */
async function pipe(bytes: Uint8Array, stream: TransformStream<Uint8Array, Uint8Array>, max: number): Promise<Uint8Array | null> {
  try {
    const writer = stream.writable.getWriter();
    writer.write(bytes).catch(() => {});
    writer.close().catch(() => {});
    const reader = stream.readable.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  } catch {
    return null;
  }
}

/** The link token for a pack: deflate-raw + base64url, or plain base64url when CompressionStream is missing. */
export async function encodePack(pack: CustomPack): Promise<string> {
  const bytes = utf8(JSON.stringify(pack));
  const { CompressionStream: Compress } = globalThis as Streams;
  if (Compress) {
    const packed = await pipe(bytes, new Compress('deflate-raw'), MAX_PACK_BYTES * 2);
    if (packed) return `z${toBase64Url(packed)}`;
  }
  return `j${toBase64Url(bytes)}`;
}

/** Reads a link token. Null for anything that is not a valid pack: never throws, never inflates past 16 KB. */
export async function decodePack(token: string): Promise<CustomPack | null> {
  if (token.length < 2 || token.length > MAX_TOKEN_CHARS) return null;
  const raw = fromBase64Url(token.slice(1));
  if (!raw) return null;
  let json: Uint8Array | null;
  if (token[0] === 'j') json = raw.length <= MAX_PACK_BYTES ? raw : null;
  else if (token[0] === 'z') {
    const { DecompressionStream: Decompress } = globalThis as Streams;
    json = Decompress ? await pipe(raw, new Decompress('deflate-raw'), MAX_PACK_BYTES) : null;
  } else json = null;
  if (!json) return null;
  try {
    return parsePack(JSON.parse(new TextDecoder().decode(json)));
  } catch {
    return null;
  }
}

export function packLink(origin: string, token: string): string {
  return `${origin}/#${PACK_HASH_KEY}=${token}`;
}

/** The token in a `location.hash` like `#pack=zAbc`, or null. */
export function packTokenFromHash(hash: string): string | null {
  const m = new RegExp(`^#${PACK_HASH_KEY}=([A-Za-z0-9_-]+)$`).exec(hash);
  return m ? m[1] : null;
}
