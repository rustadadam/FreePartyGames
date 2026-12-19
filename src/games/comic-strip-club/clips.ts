// Comic Strip Club's recorded clips: the Prince's lines (ElevenLabs, made for this game), plus the
// final-round and winner lines every game shares (client/cast/host.ts). Played on the room's
// audio device only, through the kit's defineClips. When each one plays is decided in cast.ts.
import { HOST_CLIPS, HOST_URLS } from '../../client/cast/host';
import { defineClips } from '../../client/kit';

const URLS = import.meta.glob('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export const clips = defineClips({ ...URLS, ...HOST_URLS }, {
  ...HOST_CLIPS,
  back: { files: ['back-1', 'back-2'], voice: true, priority: 3 },
  draw: { files: ['draw-1', 'draw-2', 'draw-3'], voice: true, priority: 2 },
  reveal: { files: ['reveal-1', 'reveal-2', 'reveal-3'], voice: true, priority: 2 },
  vote: { files: ['vote-1', 'vote-2'], voice: true, priority: 2 },
  welcome: { files: ['welcome-1', 'welcome-2'], voice: true, priority: 3 },
});
