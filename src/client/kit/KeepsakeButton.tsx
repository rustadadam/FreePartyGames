// A small secondary button that turns something the players made into a picture to share.
// Icon only (a share sheet on phones, a download elsewhere). It shows a busy state while the
// picture is drawn and never throws into the UI: a failure just says so and lets them try again.
import { Check, Download, Loader, Share2, TriangleAlert } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { canShareFiles, loadKeepsakeFonts, makeKeepsake, type KeepsakeSpec } from './keepsake';

export interface KeepsakeButtonProps {
  /** Builds the picture when tapped (so nothing is drawn until someone asks). May be async. */
  make(): KeepsakeSpec | Promise<KeepsakeSpec>;
  /** Accessible name, e.g. "Share this strip". Say what is shared. */
  label: string;
  /** Extra class, e.g. for placing the button. */
  class?: string;
}

type Phase = 'idle' | 'busy' | 'done' | 'failed';

export function KeepsakeButton({ make, label, class: cls }: KeepsakeButtonProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(
    () => () => {
      alive.current = false;
      clearTimeout(timer.current);
    },
    [],
  );
  const settle = (next: Phase) => {
    if (!alive.current) return;
    setPhase(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => alive.current && setPhase('idle'), 2200);
  };
  const run = async () => {
    if (phase === 'busy') return;
    setPhase('busy');
    try {
      await loadKeepsakeFonts(); // so `make` can measure text in the real faces
      const result = await makeKeepsake(await make());
      if (!alive.current) return;
      if (result === 'cancelled') setPhase('idle');
      else settle('done');
    } catch {
      settle('failed');
    }
  };
  const Icon = phase === 'busy' ? Loader : phase === 'done' ? Check : phase === 'failed' ? TriangleAlert : canShareFiles() ? Share2 : Download;
  const status = phase === 'busy' ? 'Making the picture…' : phase === 'done' ? 'Picture ready' : phase === 'failed' ? 'Could not make the picture. Tap to try again.' : '';
  return (
    <button
      type="button"
      class={`k-keep${phase === 'busy' ? ' is-busy' : ''}${phase === 'failed' ? ' is-failed' : ''}${cls ? ` ${cls}` : ''}`}
      aria-label={label}
      title={status || label}
      aria-busy={phase === 'busy'}
      onClick={run}
    >
      <Icon class="k-keep-icon" aria-hidden="true" />
      <span class="sr-only" role="status" aria-live="polite">
        {status}
      </span>
    </button>
  );
}
