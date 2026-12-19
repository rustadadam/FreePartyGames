// The Prince, the host every game shares: his poses as Cameo shots (art by the owner, cut out in
// art/). A game's cast.ts picks which pose goes with which moment (Royal Decree's is the reference).
// He stands at the right edge; `faces` is where he looks in the drawing, so Cameo can turn him to
// the middle of the screen.
import { byFileName } from '../globUrls';
import type { CameoShot } from '../kit/Cameo';

const ART = byFileName(import.meta.glob('./art/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const named: string[] = [];

function pose(name: string, faces: 'left' | 'right'): CameoShot {
  named.push(name);
  return { src: ART.get(`prince-${name}`) ?? '', side: 'right', faces };
}

export const PRINCE = {
  /** On his stool: explaining the game. */
  sit: pose('sit', 'left'),
  /** Standing tall: an announcement. */
  stand: pose('stand', 'left'),
  /** Juggling the hot sceptre. */
  hot: pose('hot', 'left'),
  /** Hands in his hair: someone is out. */
  frantic: pose('frantic', 'left'),
  /** Laughing: a win. */
  laugh: pose('laugh', 'right'),
};

/** Every pose image, for Cameo's preload. */
export const PRINCE_ART = [...ART.values()];

/** Poses whose image the art folder lacks (tests check this is empty). */
export const PRINCE_MISSING = named.filter((n) => !ART.has(`prince-${n}`));
