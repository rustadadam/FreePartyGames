// The Prince, the host every game shares: his poses as Cameo shots (art by the owner, cut out in
// art/). A game's cast.ts picks which pose goes with which moment (Royal Decree's is the reference).
// He stands at the right edge; `faces` is where he looks in the drawing, so Cameo can turn him to
// the middle of the screen.
import { byFileName } from '../globUrls';
import type { CameoShot } from '../kit/Cameo';

const ART = byFileName(import.meta.glob('./art/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>);
const named: string[] = [];

function figure(file: string, side: 'left' | 'right', faces: 'left' | 'right', height?: number): CameoShot {
  named.push(file);
  return { src: ART.get(file) ?? '', side, faces, height };
}

const pose = (name: string, faces: 'left' | 'right', height?: number) => figure(`prince-${name}`, 'right', faces, height);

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
  /** Holding out a proclamation: explaining the game. */
  declare: pose('declare', 'right'),
  /** Hand over his eyes: oh dear. */
  facepalm: pose('facepalm', 'right'),
  /** Knocked to the floor: a shock. Low and wide, so it stays below the game. */
  sitdown: pose('sitdown', 'right', 26),
  /** Fist in the air: a triumph. */
  fist: pose('fist', 'left'),
  /** Leaning on his sword: the last round. */
  sword: pose('sword', 'left'),
};

/** King Mustard, the Prince's clumsy father. He enters from the left, rarely, for slapstick. */
export const KING = {
  /** Slipping, crown flying: someone's luck just ran out. */
  slip: figure('king-slip', 'left', 'right', 34),
};

/** A pose made smaller, for moments over results or a timer, so he never covers the game. */
export const small = (shot: CameoShot, height = 32): CameoShot => ({ ...shot, height: Math.min(shot.height ?? 44, height) });

/** The opening's poses, taking turns: on his stool, then with his proclamation. */
export const OPENING = [PRINCE.sit, PRINCE.declare];

/** Every pose image, for Cameo's preload. */
export const PRINCE_ART = [...ART.values()];

/** Poses whose image the art folder lacks (tests check this is empty). */
export const PRINCE_MISSING = named.filter((n) => !ART.has(n));
