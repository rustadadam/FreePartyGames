// Royal Decree's recorded clips: the Prince's lines and a few recorded effects (ElevenLabs,
// made for this game). Played on the room's audio device only, through the kit's defineClips.
// Frequent moments (a landing, a move obeyed) speak only some of the time, and a bigger moment
// cuts a smaller line short, so the Prince never talks over himself.
import { defineClips } from '../../client/kit';

const URLS = import.meta.glob('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export const clips = defineClips(URLS, {
  // The Prince
  intro: { files: ['intro-1'], voice: true, priority: 3 },
  rehearsal: { files: ['rehearsal-1'], voice: true, priority: 2 },
  ready: { files: ['intro-2'], voice: true, priority: 3 },
  go: { files: ['go-1', 'go-2'], voice: true, priority: 3 },
  land: { files: ['land-1', 'land-2', 'land-3', 'land-4'], voice: true, chance: 0.35 },
  obey: { files: ['obey-1', 'obey-2', 'obey-3'], voice: true, chance: 0.3 },
  hit: { files: ['hit-1', 'hit-2', 'hit-3'], voice: true, chance: 0.6, priority: 2 },
  out: { files: ['out-1', 'out-2', 'out-3'], voice: true, priority: 3 },
  golden: { files: ['golden-1', 'golden-2'], voice: true, priority: 4 },
  revive: { files: ['revive-1', 'revive-2'], voice: true, priority: 4 },
  duel: { files: ['duel-1'], voice: true, priority: 4 },
  duelGo: { files: ['duel-go-1'], voice: true, priority: 5 },
  crown: { files: ['crown-1', 'crown-2'], voice: true, priority: 5 },
  // Recorded effects, layered over the synth cues in sfx.ts
  splash: { files: ['sfx-splash'], vol: 0.8 },
  sizzle: { files: ['sfx-sizzle'], vol: 0.5 },
  ooh: { files: ['sfx-crowd-ooh'], vol: 0.6 },
  trombone: { files: ['sfx-trombone'], vol: 0.7 },
  fanfare: { files: ['sfx-fanfare'], vol: 0.8 },
  gong: { files: ['sfx-gong'], vol: 0.8 },
  cheer: { files: ['sfx-crowd-cheer'], vol: 0.8 },
});
