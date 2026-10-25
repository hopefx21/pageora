import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Covers/previews must be public only while a book is published, and moving them must be
 * safe to retry and must never delete anything. Storage is faked so we can see every call.
 */
const calls: string[] = [];
const files = new Map<string, Set<string>>(); // bucket -> paths
let failMoveFor: string | null = null;
let dbUpdates: Record<string, unknown>[] = [];

vi.mock('../src/lib/supabase.js', () => {
  const bucket = (name: string) => ({
    move: async (from: string, to: string, opts?: { destinationBucket?: string }) => {
      calls.push(`move ${name}->${opts?.destinationBucket}:${from}`);
      if (failMoveFor && from.includes(failMoveFor)) return { error: { message: 'simulated failure' } };
      if (!files.get(name)?.has(from)) return { error: { message: 'not found' } };
      files.get(name)!.delete(from);
      files.get(opts!.destinationBucket!)!.add(to);
      return { error: null };
    },
    list: async (dir: string, o: { search: string }) => ({
      data: [...(files.get(name) ?? [])].filter((p) => p === `${dir}/${o.search}`).map((p) => ({ name: p.split('/').pop() })),
    }),
    remove: async () => { calls.push(`REMOVE ${name}`); return { error: null }; },
    createSignedUrl: async (path: string, secs: number) => ({ data: { signedUrl: `https://signed/${name}/${path}?ttl=${secs}` }, error: null }),
  });
  return {
    db: () => ({
      storage: { from: bucket },
      from: () => ({ update: (u: Record<string, unknown>) => ({ eq: async () => { dbUpdates.push(u); return { error: null }; } }) }),
    }),
    publicFileUrl: (b: string, p: string | null) => (p ? `https://public/${b}/${p}` : null),
  };
});

const { assetUrl, bucketFor, moveBookAssets, requiredLocation } = await import('../src/services/bookAssets.js');

const book = (loc: 'public' | 'private') => ({ id: 'b1', cover_path: 'b1/cover-1.png', preview_path: 'b1/preview-1.pdf', assets_location: loc });

beforeEach(() => {
  calls.length = 0;
  dbUpdates = [];
  failMoveFor = null;
  files.clear();
  for (const b of ['covers', 'previews', 'withdrawn-assets']) files.set(b, new Set());
});

describe('where covers and previews live', () => {
  it('is public only for published books', () => {
    expect(requiredLocation('published')).toBe('public');
    for (const s of ['draft', 'unpublished', 'archived']) expect(requiredLocation(s)).toBe('private');
    expect(bucketFor('cover', 'public')).toBe('covers');
    expect(bucketFor('preview', 'public')).toBe('previews');
    expect(bucketFor('cover', 'private')).toBe('withdrawn-assets');
  });
});

describe('moving a book\'s files', () => {
  it('unpublish: moves both files to the private bucket, then records the location; deletes nothing', async () => {
    files.get('covers')!.add('b1/cover-1.png');
    files.get('previews')!.add('b1/preview-1.pdf');
    const r = await moveBookAssets(book('public'), 'private');
    expect(r.ok).toBe(true);
    expect(files.get('withdrawn-assets')).toEqual(new Set(['b1/cover-1.png', 'b1/preview-1.pdf']));
    expect(files.get('covers')!.size + files.get('previews')!.size).toBe(0);
    expect(dbUpdates).toEqual([{ assets_location: 'private' }]);
    expect(calls.some((c) => c.startsWith('REMOVE'))).toBe(false);
  });

  it('publish: moves them back to the public buckets', async () => {
    files.get('withdrawn-assets')!.add('b1/cover-1.png');
    files.get('withdrawn-assets')!.add('b1/preview-1.pdf');
    const r = await moveBookAssets(book('private'), 'public');
    expect(r.ok).toBe(true);
    expect(files.get('covers')!.has('b1/cover-1.png')).toBe(true);
    expect(files.get('previews')!.has('b1/preview-1.pdf')).toBe(true);
    expect(dbUpdates).toEqual([{ assets_location: 'public' }]);
  });

  it('does nothing when files are already in the right place', async () => {
    const r = await moveBookAssets(book('private'), 'private');
    expect(r).toMatchObject({ ok: true, moved: [] });
    expect(calls).toEqual([]);
    expect(dbUpdates).toEqual([]);
  });

  it('on failure: reports it and does NOT record a new location (so a retry still works)', async () => {
    files.get('covers')!.add('b1/cover-1.png');
    files.get('previews')!.add('b1/preview-1.pdf');
    failMoveFor = 'preview';
    const r = await moveBookAssets(book('public'), 'private');
    expect(r.ok).toBe(false);
    expect(r.failed[0].path).toBe('b1/preview-1.pdf');
    expect(dbUpdates).toEqual([]);
    // Retry after the problem clears: the cover already moved, the preview moves now.
    failMoveFor = null;
    const again = await moveBookAssets(book('public'), 'private');
    expect(again.ok).toBe(true);
    expect(files.get('withdrawn-assets')).toEqual(new Set(['b1/cover-1.png', 'b1/preview-1.pdf']));
    expect(dbUpdates).toEqual([{ assets_location: 'private' }]);
  });
});

describe('links', () => {
  it('uses permanent public URLs only for public files, and short-lived links otherwise', async () => {
    expect(await assetUrl('cover', 'b1/c.png', 'public', 600)).toBe('https://public/covers/b1/c.png');
    expect(await assetUrl('cover', 'b1/c.png', 'private', 3600)).toBe('https://signed/withdrawn-assets/b1/c.png?ttl=3600');
    expect(await assetUrl('preview', null, 'private', 600)).toBeNull();
  });
});
