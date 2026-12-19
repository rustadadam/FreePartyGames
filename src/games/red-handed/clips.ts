// Red Handed's recorded clips: the Prince's lines (ElevenLabs, made for this game), plus the
// final-round and winner lines every game shares (client/cast/host.ts). Played on the room's
// audio device only, through the kit's defineClips. When each one plays is decided in cast.ts.
import { HOST_CLIPS, HOST_URLS } from '../../client/cast/host';
import { defineClips } from '../../client/kit';

const URLS = import.meta.glob('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export const clips = defineClips({ ...URLS, ...HOST_URLS }, {
  ...HOST_CLIPS,
  back: { files: ['back-1', 'back-2'], voice: true, priority: 3 },
  round: { files: ['round-1', 'round-2', 'round-3'], voice: true, priority: 2 },
  trap: { files: ['trap-1', 'trap-2', 'trap-3'], voice: true, priority: 4 },
  welcome: { files: ['welcome-1', 'welcome-2'], voice: true, priority: 3 },
});
