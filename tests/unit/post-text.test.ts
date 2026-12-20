import { describe, it, expect, vi } from 'vitest';
import { executeTool, getTool } from '../../src/tools';
import { GunSpec } from '../../src/client';
import { FIXTURE_KEY } from '../helpers/keys';

/* `gunspec_firearm_post_text` and `firearms.summary`, against a fixture of the API's answer. */

const SUMMARY = {
  id: 'glock-g17-gen5',
  style: 'post',
  locale: 'fr',
  text: 'Le Glock 17 Gen5 est un pistolet de Glock, présenté en 2017.',
  hashtags: ['#Glock17Gen5', '#Glock', '#Pistolet'],
  url: 'https://gunspec.io/firearms/glock-g17-gen5',
  facts: { name: 'Glock 17 Gen5', maker: 'Glock', year: 2017, calibre: null, otherCalibres: 0, action: null, capacity: null, weightEmptyG: null, overallLengthMm: null, category: 'pistol' },
};

function client() {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: SUMMARY }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  return { gunspec: new GunSpec({ apiKey: FIXTURE_KEY, fetch: fetchMock as unknown as typeof fetch, retry: { maxRetries: 0 } }), fetchMock };
}

describe('firearms.summary', () => {
  it('asks /v1/firearms/{id}/summary with style and locale', async () => {
    const { gunspec, fetchMock } = client();
    const { data } = await gunspec.firearms.summary('glock-g17-gen5', { locale: 'fr' });
    expect(data.text).toBe(SUMMARY.text);
    const url = new URL(String(fetchMock.mock.calls.at(-1)![0]));
    expect(url.pathname).toBe('/v1/firearms/glock-g17-gen5/summary');
    expect(url.searchParams.get('locale')).toBe('fr');
  });
});

describe('gunspec_firearm_post_text', () => {
  it('is a read-only explorer tool with a locale enum', () => {
    const tool = getTool('gunspec_firearm_post_text');
    expect(tool).toMatchObject({ tier: 'explorer', readOnly: true });
    expect(tool?.inputSchema.properties.locale).toMatchObject({ enum: ['en', 'fr', 'de'] });
    expect(tool?.description).toMatch(/template/);
  });

  it('returns the text, hashtags, link and facts', async () => {
    const { gunspec, fetchMock } = client();
    const result = await executeTool(gunspec, 'gunspec_firearm_post_text', { id: 'glock-g17-gen5', locale: 'fr' });
    expect(result).toEqual({ text: SUMMARY.text, hashtags: SUMMARY.hashtags, url: SUMMARY.url, locale: 'fr', facts: SUMMARY.facts });
    expect(new URL(String(fetchMock.mock.calls.at(-1)![0])).searchParams.get('style')).toBe('post');
  });
});
