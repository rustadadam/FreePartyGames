// Invariant: every file in /songs is played by something. The client picks songs by file name
// (`lobby.mp3` or `<game id>.mp3`, plus `...2.mp3`, `...3.mp3`), so a misnamed file would silently
// never play. The rule is copied from src/client/audio/music.ts (which needs Vite to import).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { serverGames } from '../src/games/registry.server';

describe('songs', () => {
  it('are named after the lobby or a registered game id, with an optional number', () => {
    const known = new Set(['lobby', ...Object.keys(serverGames)]);
    const played = (name: string) => known.has(name.replace(/\d+$/, ''));
    const files = readdirSync(join(__dirname, '..', 'songs'));
    const unplayed = files.filter((f) => !f.startsWith('.') && !(f.endsWith('.mp3') && played(f.slice(0, -4))));
    expect(unplayed).toEqual([]);
  });
});
