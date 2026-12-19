// Files a module bundles with import.meta.glob(..., { eager: true, query: '?url', import: 'default' }),
// keyed by bare file name: './audio/land-1.mp3' -> 'land-1'. Shared by the songs, a game's clips
// and a game's art, so each looks files up by the name it was saved under.
export function byFileName(urls: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(urls).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''), url]));
}
