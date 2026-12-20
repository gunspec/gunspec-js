import { describe, it, expect } from 'vitest';
import { GUNSPEC_TOOLS, getTool, executeTool } from '../../src/tools';
import { BadRequestError, NotFoundError, PermissionError } from '../../src/core/errors';
import type { GunSpec } from '../../src/client';

/**
 * Workflows are held to what they publish: every SDK method they call is a
 * declared step, and no input makes one exceed its `maxCalls`. Both figures
 * reach customers - the steps on the docs, the ceiling as "costs up to N
 * requests" - so a workflow that quietly grew a call would bill more than it
 * says.
 */

type Handler = (...args: unknown[]) => unknown;

/** A client whose every resource method is recorded and answered from `answers`. */
function recordingClient(answers: Record<string, Handler>) {
  const calls: string[] = [];
  const client = new Proxy(
    {},
    {
      get: (_, resource) =>
        new Proxy(
          {},
          {
            get: (_, method) => async (...args: unknown[]) => {
              const key = `${String(resource)}.${String(method)}`;
              calls.push(key);
              const answer = answers[key];
              if (!answer) throw new Error(`unexpected call ${key}`);
              return answer(...args);
            },
          },
        ),
    },
  ) as unknown as GunSpec;
  return { client, calls };
}

const resolved = (id: string) => ({ data: { query: id, status: 'resolved', firearmId: id, alternatives: [] } });
const firearm = (id: string) => ({
  data: { id, name: id, version: 'v', manufacturer: { id: 'm', name: 'Maker' }, category: { name: 'Pistol' }, calibers: [], users: [] },
});

/** Answers covering every step of every workflow, with the widest data each can use. */
const FULL: Record<string, Handler> = {
  'firearms.resolve': (q) => resolved(String(q).toLowerCase().replace(/\s+/g, '-')),
  'firearms.get': (id) => firearm(String(id)),
  'firearms.getVariants': () => ({ data: [{ id: 'v1', name: 'V1' }] }),
  'firearms.listMedia': () => ({ data: [{ id: 1, kind: 'photo', mimeType: 'image/jpeg', url: 'u', width: 10, height: 10, alt: null, credit: { source: null, author: null, sourceUrl: null, license: null } }] }),
  /* Over any limit, from the API's own route: the widest path, which asks again for the thumbnail. */
  'firearms.downloadMedia': (_id, _selector, params) =>
    (params as { size?: string }).size === 'thumb'
      ? { body: new Uint8Array(10), contentType: 'image/jpeg', url: 'https://api.gunspec.io/v1/firearms/x/media/1?size=thumb', requestId: 'r', headers: new Headers() }
      : { body: new Uint8Array(400_000), contentType: 'image/jpeg', url: 'https://api.gunspec.io/v1/firearms/x/media/1', requestId: 'r', headers: new Headers() },
  'firearms.compare': (params) => {
    const ids = String((params as { ids: string }).ids).split(',');
    return { data: { items: ids.map((id) => firearm(id).data), deltas: [{ field: 'weightEmptyG', values: ids.map((_, i) => 600 + i), min: 600, max: 600 + ids.length - 1, percentDiff: 1 }] } };
  },
  'firearms.getAttachments': () => ({
    data: { firearm: { id: 'f', name: 'F' }, platforms: [], interfaces: [], total: 1, groups: [{ category: 'optic', items: [{ id: 'a', name: 'A', manufacturer: { name: 'M' }, fitType: 'direct', adapter: null, confidence: 1 }] }], offers: {} },
  }),
  'vendor.clickUrl': (id) => `https://api.gunspec.io/v1/out/${String(id)}`,
  'calibers.get': (id) => ({ data: { id, name: String(id), version: 'v' } }),
  'calibers.list': () => ({ data: [{ id: 'c', name: 'C' }] }),
  'calibers.getFirearms': () => ({ data: [], pagination: { total: 12 } }),
  'calibers.getFamily': () => ({ data: { ancestors: [], current: {}, descendants: [] } }),
  'calibers.getAmmunition': () => ({ data: [], pagination: { total: 0 } }),
  'ammunition.list': (params) => ({
    data: Array.from({ length: (params as { per_page: number }).per_page }, (_, i) => ({ id: `load-${i}`, name: `L${i}` })),
  }),
  'ammunition.ballistics': (id) => ({
    data: { ammunition: { id, name: id }, barrelLengthMm: 100, muzzleVelocityMps: 300, muzzleEnergyJ: 500, effectiveRangeM: 50, trajectory: [{ distanceM: 0, velocityMps: 300, energyJ: 500, dropCm: 0 }] },
  }),
};

/** The inputs that make each workflow do the most work. */
const WIDEST: Record<string, Record<string, unknown>> = {
  gunspec_identify_firearm: { name: 'G19', detail: 'full' },
  gunspec_compare_by_name: { names: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
  gunspec_what_fits: { firearm: 'AK-74M', category: 'optic' },
  gunspec_cartridge_profile: { caliber: '.308 Winchester' },
  gunspec_load_compare: { caliber_id: '9mm', limit: 50, distances: [0, 50, 100] },
  gunspec_firearm_image: { id: 'glock-g19', kind: 'render', maxBytes: 350_000 },
};

const workflows = GUNSPEC_TOOLS.filter((tool) => tool.kind === 'workflow');

describe('workflows', () => {
  it('declares steps and a request ceiling on every workflow', () => {
    expect(workflows.length).toBeGreaterThan(0);
    for (const workflow of workflows) {
      expect(workflow.steps?.length, workflow.name).toBeGreaterThan(0);
      expect(workflow.maxCalls, workflow.name).toBeGreaterThanOrEqual(workflow.steps?.length ?? 0);
    }
  });

  it('is listed before the single-call tools', () => {
    const firstTool = GUNSPEC_TOOLS.findIndex((tool) => tool.kind !== 'workflow');
    expect(GUNSPEC_TOOLS.slice(0, firstTool).every((tool) => tool.kind === 'workflow')).toBe(true);
  });

  for (const workflow of workflows) {
    it(`${workflow.name} calls only declared steps and stays within ${workflow.maxCalls} requests`, async () => {
      const { client, calls } = recordingClient(FULL);
      await executeTool(client, workflow.name, WIDEST[workflow.name] ?? workflow.example);
      /* `vendor.clickUrl` builds a URL and makes no request. */
      const requests = calls.filter((call) => call !== 'vendor.clickUrl');
      const declared = new Set(workflow.steps?.map((step) => step.call));
      for (const call of requests) expect(declared.has(call), `${workflow.name} made undeclared call ${call}`).toBe(true);
      expect(requests.length).toBeLessThanOrEqual(workflow.maxCalls ?? 0);
    });
  }
});

describe('gunspec_identify_firearm', () => {
  it('returns candidates instead of guessing when the name is ambiguous', async () => {
    const { client, calls } = recordingClient({
      'firearms.resolve': () => ({
        data: { query: 'G19', status: 'ambiguous', firearmId: null, alternatives: [{ firearmId: 'glock-19-gen5', name: 'Glock 19 Gen5', manufacturerName: 'Glock' }] },
      }),
    });
    const result = (await executeTool(client, 'gunspec_identify_firearm', { name: 'G19' })) as { resolved: boolean; candidates: unknown[] };
    expect(result.resolved).toBe(false);
    expect(result.candidates).toEqual([{ id: 'glock-19-gen5', name: 'Glock 19 Gen5', manufacturer: 'Glock' }]);
    expect(calls).toEqual(['firearms.resolve']);
  });
});

describe('gunspec_cartridge_profile', () => {
  it('reports a step the plan does not cover as a gap and still answers', async () => {
    const refused = new PermissionError('FORBIDDEN', 'Builder plan required', 'req', new Headers(), {
      reason: 'PLAN_REQUIRED',
      details: { requiredTier: 'builder' },
    });
    const { client } = recordingClient({
      ...FULL,
      'calibers.getFamily': () => Promise.reject(refused),
      'calibers.getAmmunition': () => Promise.reject(refused),
    });
    const result = (await executeTool(client, 'gunspec_cartridge_profile', { caliber: '7-62x51mm-nato' })) as {
      resolved: boolean; firearmsChambered: number; lineage: unknown; gaps: Array<{ step: string; reason: string; requiredTier?: string }>;
    };
    expect(result.resolved).toBe(true);
    expect(result.firearmsChambered).toBe(12);
    expect(result.lineage).toBeNull();
    expect(result.gaps).toEqual([
      { step: 'calibers.getFamily', reason: 'PLAN_REQUIRED', message: 'Builder plan required', requiredTier: 'builder' },
      { step: 'calibers.getAmmunition', reason: 'PLAN_REQUIRED', message: 'Builder plan required', requiredTier: 'builder' },
    ]);
  });
});

describe('gunspec_compare_by_name', () => {
  it('does not call compare when fewer than two names resolve', async () => {
    const { client, calls } = recordingClient({
      'firearms.resolve': (q) =>
        q === 'glock 17' ? resolved('glock-g17') : { data: { query: q, status: 'unresolved', firearmId: null, alternatives: [] } },
    });
    const result = (await executeTool(client, 'gunspec_compare_by_name', { names: ['glock 17', 'nothing'] })) as { compared: boolean };
    expect(result.compared).toBe(false);
    expect(calls).not.toContain('firearms.compare');
  });

  it('is found by name', () => {
    expect(getTool('gunspec_compare_by_name')?.kind).toBe('workflow');
  });

  /* An AK-47 and an M4A1 both hold 30 rounds; the leader used to be whichever
     was named first. */
  const comparing = (field: string, values: Array<number | null>) =>
    recordingClient({
      'firearms.resolve': (q) => resolved(String(q)),
      'firearms.compare': (params) => {
        const ids = String((params as { ids: string }).ids).split(',');
        const known = values.filter((v): v is number => v != null);
        return {
          data: {
            items: ids.map((id) => firearm(id).data),
            deltas: [{ field, values, min: Math.min(...known), max: Math.max(...known), percentDiff: 0 }],
          },
        };
      },
    });
  type Leaders = { leaders: Record<string, { id: string; tiedWith: Array<{ id: string }> } | null> };

  it('names no leader when every firearm holds the same value', async () => {
    const { client } = comparing('magazineCapacity', [30, 30]);
    const result = (await executeTool(client, 'gunspec_compare_by_name', { names: ['ak-47', 'm4a1'] })) as Leaders;
    expect(result.leaders.highestCapacity).toBeNull();
  });

  it('names every firearm tied for the lead', async () => {
    const { client } = comparing('magazineCapacity', [30, 20, 30]);
    const result = (await executeTool(client, 'gunspec_compare_by_name', { names: ['a', 'b', 'c'] })) as Leaders;
    expect(result.leaders.highestCapacity?.id).toBe('a');
    expect(result.leaders.highestCapacity?.tiedWith.map((t) => t.id)).toEqual(['c']);
  });

  it('names a single leader with nobody tied', async () => {
    const { client } = comparing('weightEmptyG', [3470, 2886]);
    const result = (await executeTool(client, 'gunspec_compare_by_name', { names: ['ak-47', 'm4a1'] })) as Leaders;
    expect(result.leaders.lightest?.id).toBe('m4a1');
    expect(result.leaders.lightest?.tiedWith).toEqual([]);
  });
});

describe('gunspec_firearm_image', () => {
  const credit = { source: 'AI generated', author: 'GunSpec', sourceUrl: null, license: 'GunSpec generated' };
  const item = (id: number, kind: string, mimeType: string | null, extra: Record<string, unknown> = {}) => ({
    id, kind, mimeType, url: `https://api.gunspec.io/v1/firearms/glock-g19/media/${id}`, width: 1536, height: 1024, alt: `${kind} ${id}`, credit, ...extra,
  });
  /* A real VP8X header for a 400 x 267 WebP: what a render's thumbnail starts with. */
  const webp400 = Uint8Array.from([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58,
    0x0a, 0x00, 0x00, 0x00, 0x10, 0x00, 0x00, 0x00, 0x8f, 0x01, 0x00, 0x0a, 0x01, 0x00,
  ]);
  const file = (body: Uint8Array, contentType = 'image/webp', url = 'https://api.gunspec.io/v1/firearms/glock-g19/media/6586') =>
    ({ body, contentType, url, requestId: 'req', headers: new Headers() });
  const run = (answers: Record<string, Handler>, args: Record<string, unknown>) => {
    const recorded = recordingClient(answers);
    return { ...recorded, result: executeTool(recorded.client, 'gunspec_firearm_image', args) };
  };

  it('is a builder workflow with read-only annotations and the fixed name', () => {
    const tool = getTool('gunspec_firearm_image');
    expect(tool?.kind).toBe('workflow');
    expect(tool?.tier).toBe('builder');
    expect(tool?.title).toBe('Get a firearm picture');
    expect(tool?.readOnly).toBe(true);
    expect(tool?.inputSchema.properties.maxBytes).toMatchObject({ type: 'integer', maximum: 350_000, default: 350_000 });
  });

  it('returns the first render, the size the API chose and the header\'s pixel size', async () => {
    const downloads: unknown[] = [];
    const { result } = run({
      'firearms.listMedia': () => ({ data: [item(1471, 'silhouette', 'image/svg+xml'), item(6586, 'render', 'image/webp'), item(6590, 'render', 'image/webp')] }),
      'firearms.downloadMedia': (...args) => { downloads.push(args); return file(webp400); },
    }, { id: 'glock-g19', maxBytes: 20_000 });
    const image = (await result) as Record<string, unknown>;
    expect(downloads).toEqual([['glock-g19', 6586, { max_bytes: 20_000 }]]);
    expect(image).toEqual({
      firearmId: 'glock-g19',
      imageId: 6586,
      kind: 'render',
      mimeType: 'image/webp',
      width: 400,
      height: 267,
      bytes: webp400.length,
      data: btoa(String.fromCharCode(...webp400)),
      alt: 'render 6586',
      credit: { author: 'GunSpec', source: 'AI generated', sourceUrl: null, license: 'GunSpec generated' },
      rights: null,
    });
  });

  it('carries the item\'s sourceUrl and rights, so a caller decides from rights.republish', async () => {
    const rights = { owner: 'third_party', republish: 'with_credit', license: 'CC BY-SA 4.0' };
    const { result } = run({
      'firearms.listMedia': () => ({
        data: [item(9, 'photo', 'image/jpeg', { credit: { source: 'Wikimedia Commons', author: 'Jane', sourceUrl: 'https://commons.example/x', license: 'CC BY-SA 4.0' }, rights })],
      }),
      'firearms.downloadMedia': () => file(webp400),
    }, { id: 'glock-g19' });
    const image = (await result) as { credit: Record<string, unknown>; rights: unknown };
    expect(image.credit.sourceUrl).toBe('https://commons.example/x');
    expect(image.rights).toEqual(rights);
  });

  it('falls back to a photograph when there is no render, and never offers the silhouette', async () => {
    const { result, calls } = run({
      'firearms.listMedia': () => ({ data: [item(1, 'silhouette', 'image/svg+xml'), item(2, 'photo', 'image/jpeg')] }),
      'firearms.downloadMedia': () => file(Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x02, 0x58, 0x03]), 'image/jpeg'),
    }, { id: 'glock-g19' });
    const image = (await result) as { imageId: number; kind: string; width: number; height: number; mimeType: string };
    expect(image).toMatchObject({ imageId: 2, kind: 'photo', mimeType: 'image/jpeg', width: 600, height: 300 });
    expect(calls).toEqual(['firearms.listMedia', 'firearms.downloadMedia']);
  });

  it('prefers a photograph when asked, and falls back to a render', async () => {
    const pick = async (data: unknown[]) => {
      const { result } = run({ 'firearms.listMedia': () => ({ data }), 'firearms.downloadMedia': () => file(webp400) }, { id: 'x', kind: 'photo' });
      return ((await result) as { imageId: number }).imageId;
    };
    expect(await pick([item(1, 'render', 'image/webp'), item(2, 'photo', 'image/jpeg')])).toBe(2);
    expect(await pick([item(1, 'render', 'image/webp')])).toBe(1);
  });

  it('fails as a not-found tool error when the firearm has no render or photograph', async () => {
    const { result, calls } = run({ 'firearms.listMedia': () => ({ data: [item(1, 'silhouette', 'image/svg+xml')], requestId: 'req', headers: new Headers() }) }, { id: 'glock-g19' });
    await expect(result).rejects.toBeInstanceOf(NotFoundError);
    await expect(result).rejects.toThrow('glock-g19 has no render or photograph to send.');
    expect(calls).toEqual(['firearms.listMedia']);
  });

  it('asks once more for the thumbnail when an older API ignores the limit', async () => {
    const sizes: unknown[] = [];
    const { result } = run({
      'firearms.listMedia': () => ({ data: [item(6586, 'render', 'image/webp')] }),
      'firearms.downloadMedia': (_id, _sel, params) => { sizes.push(params); return file((params as { size?: string }).size === 'thumb' ? webp400 : new Uint8Array(174_640)); },
    }, { id: 'glock-g19', maxBytes: 100_000 });
    expect(((await result) as { bytes: number }).bytes).toBe(webp400.length);
    expect(sizes).toEqual([{ max_bytes: 100_000 }, { size: 'thumb', max_bytes: 100_000 }]);
  });

  it('fails clearly when a picture hosted elsewhere is over the limit', async () => {
    const { result, calls } = run({
      'firearms.listMedia': () => ({ data: [item(2, 'photo', 'image/jpeg')] }),
      'firearms.downloadMedia': () => file(new Uint8Array(500_000), 'image/jpeg', 'https://assets.gunspec.io/firearms/photos/x.jpg'),
    }, { id: 'x' });
    await expect(result).rejects.toBeInstanceOf(BadRequestError);
    await expect(result).rejects.toThrow('The photo of x is 500000 bytes and no smaller size is stored; maxBytes is 350000.');
    expect(calls).toEqual(['firearms.listMedia', 'firearms.downloadMedia']);
  });

  it('passes the API\'s own refusal through when no stored size fits', async () => {
    const refused = new BadRequestError('VALIDATION_ERROR', 'No size of this picture is 100 bytes or smaller: the smallest is 16040 bytes.', 'req', new Headers());
    const { result } = run({
      'firearms.listMedia': () => ({ data: [item(6586, 'render', 'image/webp')] }),
      'firearms.downloadMedia': () => Promise.reject(refused),
    }, { id: 'glock-g19', maxBytes: 100 });
    await expect(result).rejects.toBe(refused);
  });
});
