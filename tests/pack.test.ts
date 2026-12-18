// Custom packs: the share-link round trip and the pure helpers the editor and the engine share.
import { describe, expect, it } from 'vitest';
import {
  decodePack,
  encodePack,
  entriesError,
  entriesToText,
  packError,
  packLink,
  packTokenFromHash,
  parsePack,
  textToEntries,
} from '../src/shared/pack';
import { MAX_PACK_BYTES } from '../src/shared/limits';
import type { CustomPack, PackSlot } from '../src/shared/types';
import { recordViews } from '../src/core/testkit';
import { serverGames } from '../src/games/registry.server';

const lines: PackSlot = { key: 'prompts', label: 'Prompts', minEntries: 2, maxEntries: 5, itemsPerEntry: { min: 1, max: 1 }, maxItemLength: 20 };
const groups: PackSlot = {
  key: 'cats',
  label: 'Categories',
  minEntries: 1,
  maxEntries: 3,
  itemsPerEntry: { min: 3, max: 4 },
  maxItemLength: 12,
  itemLabels: ['Category', 'Word'],
};

const pack = (over: Partial<CustomPack> = {}): CustomPack => ({
  v: 1,
  gameId: 'some-game',
  name: 'Friday night',
  slots: { prompts: [['Soups'], ['Hats with ears']], cats: [['Fruit', 'pear', 'plum']] },
  ...over,
});

describe('pack link', () => {
  it('round-trips a pack, with unicode, through the link and the fragment', async () => {
    const p = pack({ name: 'Café “quiz” 🎩' });
    const token = await encodePack(p);
    expect(token).toMatch(/^[zj][A-Za-z0-9_-]+$/);
    expect(await decodePack(token)).toEqual(p);
    const link = packLink('https://example.test', token);
    expect(link.startsWith('https://example.test/#pack=')).toBe(true);
    expect(packTokenFromHash(new URL(link).hash)).toBe(token);
    expect(packTokenFromHash('#other=1')).toBeNull();
  });

  it('compresses, and falls back to plain base64url when CompressionStream is missing', async () => {
    const big = pack({ slots: { prompts: Array.from({ length: 40 }, () => ['The same line again and again']) } });
    expect((await encodePack(big)).length).toBeLessThan(JSON.stringify(big).length);
    const g = globalThis as { CompressionStream?: unknown };
    const saved = g.CompressionStream;
    g.CompressionStream = undefined;
    try {
      const token = await encodePack(pack());
      expect(token[0]).toBe('j');
      expect(await decodePack(token)).toEqual(pack());
    } finally {
      g.CompressionStream = saved;
    }
  });

  it('refuses garbage, oversized and tampered tokens without throwing', async () => {
    expect(await decodePack('')).toBeNull();
    expect(await decodePack('zzzz')).toBeNull();
    expect(await decodePack('j!!!')).toBeNull();
    expect(await decodePack('x' + 'A'.repeat(50))).toBeNull();
    expect(await decodePack('j' + 'A'.repeat(MAX_PACK_BYTES * 2))).toBeNull();
    // Well-formed JSON that is not a pack.
    const notPack = 'j' + btoa('{"v":2}').replace(/=+$/, '');
    expect(await decodePack(notPack)).toBeNull();
  });
});

describe('parsePack', () => {
  it('cleans strings and rejects what is not a pack', () => {
    expect(parsePack(pack({ name: '  Fri\u0000day \n night ' }))?.name).toBe('Friday night');
    expect(parsePack(null)).toBeNull();
    expect(parsePack({ ...pack(), v: 2 })).toBeNull();
    expect(parsePack({ ...pack(), name: '   ' })).toBeNull();
    expect(parsePack({ ...pack(), gameId: 'Not A Slug' })).toBeNull();
    expect(parsePack({ ...pack(), slots: { prompts: [[1]] } })).toBeNull();
    expect(parsePack({ ...pack(), slots: { prompts: [[]] } })).toBeNull();
    expect(parsePack({ ...pack(), slots: { prompts: [['  ']] } })).toBeNull();
    expect(parsePack({ ...pack(), slots: JSON.parse('{"__proto__":[["x"]]}') })).toBeNull();
    expect(parsePack({ ...pack(), slots: { a: [['x']], b: [['x']], c: [['x']], d: [['x']], e: [['x']] } })).toBeNull();
  });

  it('caps the whole pack at 16 KB', () => {
    const entries = Array.from({ length: 200 }, (_, i) => [`${i} ${'x'.repeat(100)}`]);
    expect(parsePack(pack({ slots: { prompts: entries } }))).toBeNull();
    expect(parsePack(pack({ slots: { prompts: entries.slice(0, 20) } }))).not.toBeNull();
  });
});

describe('pack vs slots', () => {
  it('accepts a pack that fits and says what is wrong otherwise', () => {
    expect(packError(pack(), [lines, groups])).toBeNull();
    expect(packError(pack({ slots: { prompts: [['one']], cats: [['A', 'b', 'c']] } }), [lines, groups])).toMatch(/at least 2/);
    expect(packError(pack({ slots: { prompts: [['one'], ['two']] } }), [lines, groups])).toMatch(/Categories/);
    expect(packError(pack(), [lines])).toMatch(/not used/i); // a list this game does not have
    expect(entriesError(Array.from({ length: 6 }, (_, i) => [`p${i}`]), lines)).toMatch(/at most 5/);
    expect(entriesError([['x'.repeat(21)], ['b']], lines)).toMatch(/20/);
    expect(entriesError([['Fruit', 'pear']], groups)).toMatch(/2 words after the title|needs/i);
    expect(entriesError([['A', 'b', 'c'], ['a', 'B', 'C']], groups)).toMatch(/twice/i);
  });
});

describe('editor text', () => {
  it('lines: one entry per line, blanks ignored', () => {
    expect(textToEntries('Soups\n\n  Hats  with   ears \n', lines)).toEqual([['Soups'], ['Hats with ears']]);
    expect(textToEntries('', lines)).toEqual([]);
    expect(entriesToText([['a'], ['b']], lines)).toBe('a\nb');
  });

  it('groups: a title line, its items, and a blank line between groups', () => {
    const text = 'Fruit\npear\nplum\n\n\nBirds\ncrow\nowl\nwren';
    const entries = textToEntries(text, groups);
    expect(entries).toEqual([['Fruit', 'pear', 'plum'], ['Birds', 'crow', 'owl', 'wren']]);
    expect(textToEntries(entriesToText(entries, groups), groups)).toEqual(entries);
  });
});

describe('games that take a pack play its own content', () => {
  const seen = (gameId: string, pick: (view: Record<string, any>) => unknown): unknown[] => {
    const { records } = recordViews(serverGames[gameId], { players: 4, seed: 2, screen: true, pack: 'min' });
    return records.map((r) => pick(r.view as Record<string, any>)).filter(Boolean);
  };

  it('Second Witness prompts, Forgery categories, Comic Strip Club ideas', () => {
    expect(seen('second-witness', (v) => v.prompt?.text).every((x) => String(x).startsWith('prompts '))).toBe(true);
    expect(seen('second-witness', (v) => v.prompt?.text).length).toBeGreaterThan(0);
    const cats = seen('forgery', (v) => v.category);
    expect(cats.length).toBeGreaterThan(0);
    expect(cats.every((x) => String(x).startsWith('categories '))).toBe(true);
    const ideas = seen('comic-strip-club', (v) => v.ideas) as string[][];
    expect(ideas.length).toBeGreaterThan(0);
    expect(ideas.flat().every((x) => x.startsWith('comic ideas '))).toBe(true);
  });
});
