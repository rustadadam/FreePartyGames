// Field telemetry beacon (plan/ROBUSTNESS.md step 7, docs/ANALYTICS.md): one tiny, anonymous
// summary per device per game, posted to /api/t. Shared by the client (builds it) and the
// Worker (validates it). No names, ids, room codes or tokens: only counts and coarse classes.
import { z } from 'zod';

/** Largest body /api/t accepts. A real payload is ~250 bytes. */
export const TELEMETRY_MAX_BYTES = 1024;

const Count = z.number().int().min(0).max(10_000);
/** Milliseconds, capped at an hour (longer is noise: a phone left in a pocket). */
const Ms = z.number().int().min(0).max(3_600_000);

export const TelemetrySchema = z
  .object({
    v: z.literal(1),
    /** Game this summary belongs to, or 'lobby' when no game ran on this page yet. */
    g: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
    /** Coarse device class from viewport and pointer. */
    d: z.enum(['phone', 'tablet', 'desktop', 'tv']),
    r: z.enum(['player', 'screen']),
    /** What sent it: the game reached results, the page was unloaded, or hidden between games. */
    t: z.enum(['results', 'pagehide', 'hidden']),
    /** Resyncs by reason (`manual` = "Refresh my screen" taps). */
    manual: Count,
    resume: Count,
    pageshow: Count,
    online: Count,
    silent: Count,
    ackOverdue: Count,
    /** Longest time a visible page had heard nothing from the room when it decided to resync (silent, ackOverdue, manual). */
    staleMs: Ms,
    /** Longest time from a resync to the room's current state on screen again. */
    catchUpMs: Ms,
    /** Page loads that rejoined a saved seat while a game was running. */
    reloads: Count,
    /** Game UI crashes caught by the GameStage boundary ("hit a snag"). */
    snags: Count,
    /** Actions never confirmed within the outbox's 20 s ("Could not confirm that action"). */
    timeouts: Count,
  })
  .strict();

export type TelemetryPayload = z.infer<typeof TelemetrySchema>;
