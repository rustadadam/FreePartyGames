// Motion and microphone for Royal Decree. Both are asked for from one tap (iOS requires the
// gesture). The mic is measured on the phone only: nothing is recorded or sent.
import { audioCtx, unlock } from '../../client/audio/engine';

export interface SensorHandlers {
  shake?(t: number): void;
  shout?(t: number): void;
  /** A noticeable bump, for freeze. */
  jolt?(t: number): void;
}

/** m/s², without gravity. */
const JOLT = 4;
const SHAKE_DEFAULT = 14;
const SHAKE_PRACTICE = 12;
/** Two peaks this far apart (ms) make a shake, so a single knock does not. */
const SHAKE_GAP_MIN = 60;
const SHAKE_GAP_MAX = 600;
/** Loudness (RMS, 0..1) that counts as a shout, and how long it must last. */
const SHOUT_MIN = 0.12;
const SHOUT_MAX = 0.45;
const SHOUT_HOLD_MS = 120;
const MIC_POLL_MS = 30;

let motionOn = false;
let stream: MediaStream | null = null;
let analyser: AnalyserNode | null = null;
let shakeThreshold = SHAKE_DEFAULT;
let shoutThreshold = 0.25;
/** The room's noise level, measured right after the mic opens. */
let floor = 0.03;

const now = () => performance.timeOrigin + performance.now();

export function sensorsArmed(): { motion: boolean; mic: boolean } {
  return { motion: motionOn, mic: !!stream };
}

/** Call from a click handler: asks for motion and mic access. Refusals just leave that sensor off. */
export async function armSensors(): Promise<void> {
  unlock();
  const Motion = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  // Both requests must start inside the gesture, before anything is awaited.
  const motion = Motion?.requestPermission?.().catch(() => 'denied') ?? Promise.resolve(Motion ? 'granted' : 'denied');
  const mic =
    stream || !navigator.mediaDevices?.getUserMedia
      ? Promise.resolve(null)
      : navigator.mediaDevices
          .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } })
          .catch(() => null);
  motionOn = (await motion) === 'granted';
  const got = await mic;
  const ctx = audioCtx();
  if (got && ctx) {
    stream = got;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(got).connect(analyser);
    measureFloor();
  }
}

export function releaseMic(): void {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  analyser = null;
}

const samples = new Float32Array(1024);
function loudness(): number {
  if (!analyser) return 0;
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const x of samples) sum += x * x;
  return Math.sqrt(sum / samples.length);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function measureFloor(): void {
  const heard: number[] = [];
  const poll = setInterval(() => {
    heard.push(loudness());
    if (heard.length < 25) return;
    clearInterval(poll);
    heard.sort((a, b) => a - b);
    floor = heard[Math.floor(heard.length / 2)];
    shoutThreshold = clamp(floor * 4, SHOUT_MIN, SHOUT_MAX);
  }, MIC_POLL_MS);
}

/**
 * Listens until the returned function is called. `practice` is the rehearsal: a little easier,
 * and what this player managed there sets their own thresholds.
 */
export function watchSensors(handlers: SensorHandlers, practice = false): () => void {
  let lastPeak = 0;
  let peak = 0;
  const onMotion = (e: DeviceMotionEvent) => {
    const a = e.acceleration;
    const g = e.accelerationIncludingGravity;
    let m: number;
    if (a && a.x !== null) m = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0);
    else if (g && g.x !== null) m = Math.abs(Math.hypot(g.x ?? 0, g.y ?? 0, g.z ?? 0) - 9.81);
    else return;
    const t = now();
    if (m > JOLT) handlers.jolt?.(t);
    if (m < (practice ? SHAKE_PRACTICE : shakeThreshold)) return;
    peak = Math.max(peak, m);
    const gap = t - lastPeak;
    if (gap < SHAKE_GAP_MIN) return;
    lastPeak = t;
    if (gap > SHAKE_GAP_MAX) return;
    if (practice) shakeThreshold = clamp(peak * 0.6, SHAKE_PRACTICE, 18);
    handlers.shake?.(t);
  };
  if (motionOn) window.addEventListener('devicemotion', onMotion);

  let loudSince = 0;
  let loudest = 0;
  const mic =
    handlers.shout && analyser
      ? setInterval(() => {
          const level = loudness();
          const t = now();
          if (level < shoutThreshold) {
            loudSince = 0;
            return;
          }
          loudest = Math.max(loudest, level);
          loudSince ||= t;
          if (t - loudSince < SHOUT_HOLD_MS) return;
          loudSince = 0;
          if (practice) shoutThreshold = clamp(Math.max(floor * 4, loudest * 0.5), SHOUT_MIN, SHOUT_MAX);
          handlers.shout?.(t);
        }, MIC_POLL_MS)
      : null;

  return () => {
    window.removeEventListener('devicemotion', onMotion);
    if (mic) clearInterval(mic);
  };
}
