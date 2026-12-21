// Second Witness's recorded clips: the Prince's lines (ElevenLabs, made for this game), plus the
// final-round and winner lines every game shares (client/cast/host.ts). Played on the room's
// audio device only, through the kit's defineClips. When each one plays is decided in cast.ts.
import { HOST_CLIPS, HOST_URLS } from '../../client/cast/host';
import { defineClips } from '../../client/kit';

const URLS = import.meta.glob('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export const clips = defineClips({ ...URLS, ...HOST_URLS }, {
  ...HOST_CLIPS,
  back: { files: ['back-1', 'back-2'], voice: true, priority: 3 },
  group: { files: ['group-1', 'group-2', 'group-3', 'group-4'], voice: true, priority: 2 },
  shared: { files: ['shared-1'], voice: true, priority: 2 },
  twins: { files: ['twins-1', 'twins-2'], voice: true, priority: 3 },
  crown: { files: ['crown-1'], voice: true, priority: 3 },
  welcome: { files: ['welcome-1', 'welcome-2'], voice: true, priority: 3 },
  write: { files: ['write-1', 'write-2', 'write-3'], voice: true, priority: 2 },
});
