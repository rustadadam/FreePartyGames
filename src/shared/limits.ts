// Protocol limits, heartbeat strings and name sanitizing, with no zod import, so the client shell can use
// them without bundling zod. protocol.ts re-exports everything here.

/** Inbound raw message cap (UTF-16 length of the string, close enough to bytes for ASCII JSON). */
export const MAX_MESSAGE_BYTES = 64 * 1024;
/** Cap on one serialized game view per viewer. Enforced by the contract test. */
export const MAX_VIEW_BYTES = 64 * 1024;
export const MAX_NAME_LENGTH = 12;
export const MAX_TOKEN_LENGTH = 64;
export const MAX_ID_LENGTH = 64;
export const MAX_ASSET_REQ = 64;
export const MAX_BOTS_PER_REQUEST = 30; // dev only; one request can fill a room

/** A custom pack, as the JSON a host sends or a link carries (UTF-8 bytes). */
export const MAX_PACK_BYTES = 16 * 1024;
export const MAX_PACK_NAME_LENGTH = 40;
/** Hard caps; each game's slots are tighter. */
export const MAX_PACK_ITEM_LENGTH = 120;
export const MAX_PACK_ITEMS_PER_ENTRY = 16;
export const MAX_PACK_ENTRIES = 200;
export const MAX_PACK_SLOTS = 4;

/** How long the curtain's halves take to part: the least time between the host's Start and the game. */
export const CURTAIN_OPEN_MS = 1600;

/**
 * Heartbeat. The client sends exactly HB_REQUEST; the Durable Object answers HB_RESPONSE at the
 * edge (setWebSocketAutoResponse) without waking, so the strings must stay byte-identical to
 * JSON.stringify of the messages. The engine answers `hb` the same way for local dev and tests.
 */
export const HB_REQUEST = '{"type":"hb"}';
export const HB_RESPONSE = '{"type":"hbAck"}';

/** Trims, collapses whitespace and strips control characters. May return ''. */
export function sanitizeName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
