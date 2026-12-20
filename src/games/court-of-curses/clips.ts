// Court of Curses's recorded clips: the Prince's lines (ElevenLabs, made for this game), plus the
// final-round and winner lines every game shares (client/cast/host.ts). Played on the room's
// audio device only, through the kit's defineClips. When each one plays is decided in cast.ts.
import { HOST_CLIPS, HOST_URLS } from '../../client/cast/host';
import { defineClips } from '../../client/kit';

const URLS = import.meta.glob('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export const clips = defineClips({ ...URLS, ...HOST_URLS }, {
  ...HOST_CLIPS,
  audience: { files: ['audience-1', 'audience-2', 'audience-3'], voice: true, priority: 2 },
  back: { files: ['back-1', 'back-2'], voice: true, priority: 3 },
  loyal: { files: ['loyal-1', 'loyal-2'], voice: true, priority: 4 },
  offering: { files: ['offering-1', 'offering-2', 'offering-3'], voice: true, priority: 2 },
  promenade: { files: ['promenade-1', 'promenade-2', 'promenade-3'], voice: true, priority: 2 },
  usurp: { files: ['usurp-1', 'usurp-2'], voice: true, priority: 4 },
  veto: { files: ['veto-1', 'veto-2'], voice: true, priority: 2 },
  welcome: { files: ['welcome-1', 'welcome-2'], voice: true, priority: 3 },
});
