// Wiki-what's recorded clips: the Prince's lines (ElevenLabs, made for this game). Played on the
// room's audio device only, through the kit's defineClips. When each one plays is decided in
// cast.ts; a bigger line cuts a smaller one short, so the Prince never talks over himself.
import { HOST_CLIPS, HOST_URLS } from '../../client/cast/host';
import { defineClips } from '../../client/kit';

const URLS = import.meta.glob('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export const clips = defineClips({ ...URLS, ...HOST_URLS }, {
  ...HOST_CLIPS,
  welcome: { files: ['welcome-1', 'welcome-2'], voice: true, priority: 3 },
  back: { files: ['back-1', 'back-2'], voice: true, priority: 3 },
  write: { files: ['write-1', 'write-2', 'write-3', 'write-4', 'write-5'], voice: true, priority: 2 },
  lastPage: { files: ['lastPage-1', 'lastPage-2'], voice: true, priority: 3 },
  guess: { files: ['guess-1', 'guess-2', 'guess-3', 'guess-4', 'guess-5'], voice: true, priority: 2 },
  reveal: { files: ['reveal-1', 'reveal-2', 'reveal-3', 'reveal-4'], voice: true, priority: 2 },
  truth: { files: ['truth-1', 'truth-2', 'truth-3', 'truth-4'], voice: true, priority: 2 },
});
