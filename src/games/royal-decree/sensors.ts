// Motion for Royal Decree. iOS only allows asking for it from a tap.
import { unlock } from '../../client/audio/engine';

export interface SensorHandlers {
  shake?(): void;
  /** A noticeable bump, for freeze. */
  jolt?(): void;
  /** True while motion counts for nothing (the host has paused). */
  idle?(): boolean;
}

/** m/s², without gravity. */
const JOLT = 4;
const SHAKE_DEFAULT = 14;
const SHAKE_PRACTICE = 12;
/** Two peaks this far apart (ms) make a shake, so a single knock does not. */
const SHAKE_GAP_MIN = 60;
const SHAKE_GAP_MAX = 600;

let motionOn = false;
let shakeThreshold = SHAKE_DEFAULT;

const now = () => performance.timeOrigin + performance.now();
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const motionArmed = (): boolean => motionOn;

/** Call from a click handler: asks for motion access. A refusal just leaves shaking off. */
export async function armSensors(): Promise<void> {
  unlock();
  const Motion = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  // The request must start inside the gesture, before anything is awaited.
  const asked = Motion?.requestPermission?.().catch(() => 'denied') ?? Promise.resolve(Motion ? 'granted' : 'denied');
  motionOn = (await asked) === 'granted';
}

/**
 * Listens until the returned function is called. `practice` is the rehearsal: a little easier,
 * and what this player managed there sets their own thresholds.
 */
export function watchSensors(handlers: SensorHandlers, practice = false): () => void {
  let lastPeak = 0;
  let peak = 0;
  const onMotion = (e: DeviceMotionEvent) => {
    // Not even as the first half of a shake.
    if (handlers.idle?.()) {
      lastPeak = 0;
      return;
    }
    const a = e.acceleration;
    const g = e.accelerationIncludingGravity;
    let m: number;
    if (a && a.x !== null) m = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0);
    else if (g && g.x !== null) m = Math.abs(Math.hypot(g.x ?? 0, g.y ?? 0, g.z ?? 0) - 9.81);
    else return;
    const t = now();
    if (m > JOLT) handlers.jolt?.();
    if (m < (practice ? SHAKE_PRACTICE : shakeThreshold)) return;
    peak = Math.max(peak, m);
    const gap = t - lastPeak;
    if (gap < SHAKE_GAP_MIN) return;
    lastPeak = t;
    if (gap > SHAKE_GAP_MAX) return;
    if (practice) shakeThreshold = clamp(peak * 0.6, SHAKE_PRACTICE, 18);
    handlers.shake?.();
  };
  if (motionOn) window.addEventListener('devicemotion', onMotion);

  return () => window.removeEventListener('devicemotion', onMotion);
}
