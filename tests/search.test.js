import { describe, it, expect } from 'vitest';
import { searchSchools, findAliasCandidates, parseOsmRef, baseSchoolName, SearchError } from '../src/data/nominatim.js';
import SCHOOL_ALIASES from '../src/data/schoolAliases.json' with { type: 'json' };

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const timeoutError = () => Object.assign(new Error('timeout'), { name: 'TimeoutError' });

/** 记录请求 URL 的假 fetch；answers 按顺序返回（函数会被调用） */
function fakeFetch(answers) {
  const urls = [];
  const impl = async (url) => {
    urls.push(new URL(url));
    const a = answers[Math.min(urls.length - 1, answers.length - 1)];
    return typeof a === 'function' ? a() : a;
  };
  return { impl, urls };
}

const nominatimRow = (over) => ({
  osm_type: 'way',
  osm_id: 1,
  lat: '30',
  lon: '114',
  type: 'university',
  name: '某大学',
  display_name: '某大学, 武汉市, 中国',
  address: { city: '武汉市', country: '中国' },
  boundingbox: ['29.9', '30.1', '113.9', '114.1'],
  ...over,
});

describe('school alias table', () => {
  it('has 北京航空航天大学 and 武汉大学 with their campus boundaries', () => {
    const byName = Object.fromEntries(SCHOOL_ALIASES.map((s) => [s.name, s]));
    expect(byName['北京航空航天大学'].osm).toEqual({ type: 'relation', id: 18849853 });
    expect(byName['武汉大学'].osm).toEqual({ type: 'relation', id: 10717504 });
    for (const s of SCHOOL_ALIASES) {
      expect(s.bbox.south).toBeLessThan(s.bbox.north);
      expect(s.bbox.west).toBeLessThan(s.bbox.east);
      expect(s.lat).toBeGreaterThan(s.bbox.south - 0.01);
      expect(s.lat).toBeLessThan(s.bbox.north + 0.01);
    }
  });

  it('matches Chinese names, short names, English names and abbreviations', () => {
    for (const q of [
      '北京航空航天大学',
      '北航',
      'Beihang University',
      'beihang university',
      'BUAA',
      '北京航空航天大学（学院路校区）',
    ]) {
      expect(findAliasCandidates(q, SCHOOL_ALIASES)[0]?.id, q).toBe('r18849853');
    }
    for (const q of ['武汉大学', '武大', 'Wuhan University', 'WHU']) {
      expect(findAliasCandidates(q, SCHOOL_ALIASES)[0]?.id, q).toBe('r10717504');
    }
  });

  it('does not match on a bare city name', () => {
    expect(findAliasCandidates('武汉', SCHOOL_ALIASES)).toEqual([]);
    expect(findAliasCandidates('北京', SCHOOL_ALIASES)).toEqual([]);
  });

  it('returns candidates in the same shape as Nominatim results', () => {
    const [c] = findAliasCandidates('武汉大学', SCHOOL_ALIASES);
    expect(c).toMatchObject({
      id: 'r10717504',
      name: '武汉大学',
      isSchool: true,
      kind: 'university',
      osm: { type: 'relation', id: 10717504 },
    });
    expect(c.bbox.north).toBeGreaterThan(c.bbox.south);
  });
});

describe('query helpers', () => {
  it('parses OSM ids and links', () => {
    expect(parseOsmRef('r10717504')).toEqual({ type: 'relation', id: 10717504 });
    expect(parseOsmRef('W 123')).toEqual({ type: 'way', id: 123 });
    expect(parseOsmRef('relation/18849853')).toEqual({ type: 'relation', id: 18849853 });
    expect(parseOsmRef('https://www.openstreetmap.org/way/30784020#map=16/39.96/116.36')).toEqual({
      type: 'way',
      id: 30784020,
    });
    expect(parseOsmRef('武汉大学')).toBeNull();
    expect(parseOsmRef('MIT')).toBeNull();
  });

  it('strips campus suffixes', () => {
    expect(baseSchoolName('北京航空航天大学（学院路校区）')).toBe('北京航空航天大学');
    expect(baseSchoolName('山东大学(青岛校区)')).toBe('山东大学');
    expect(baseSchoolName('四川大学江安校区')).toBe('四川大学');
    expect(baseSchoolName('武汉大学')).toBe('武汉大学');
  });
});

describe('searchSchools', () => {
  it('returns the built-in campus first even when Nominatim finds nothing (武汉大学)', async () => {
    const wrong = [nominatimRow({ osm_type: 'relation', osm_id: 10790904, name: '中国地质大学（武汉）' })];
    const { impl, urls } = fakeFetch([json(wrong)]);
    const list = await searchSchools('武汉大学', { fetchImpl: impl });
    expect(list[0]).toMatchObject({ id: 'r10717504', name: '武汉大学' });
    expect(list.map((c) => c.id)).toContain('r10790904');
    expect(urls.length).toBe(1); // 别名精确命中，不再追加变体查询
    expect(urls[0].pathname).toBe('/search');
    expect(urls[0].searchParams.get('q')).toBe('武汉大学');
  });

  it('adds amenity= and campus-stripped variants when nothing matches', async () => {
    const { impl, urls } = fakeFetch([json([]), json([]), json([])]);
    await searchSchools('青岛某某学院（西海岸校区）', { fetchImpl: impl });
    expect(urls[1].searchParams.get('amenity')).toBe('青岛某某学院');
    expect(urls[2].searchParams.get('q')).toBe('青岛某某学院 青岛');
  }, 10_000);

  it('falls back to built-in results when Nominatim times out', async () => {
    const { impl, urls } = fakeFetch([
      () => {
        throw timeoutError();
      },
    ]);
    const status = [];
    const list = await searchSchools('北京航空航天大学', {
      fetchImpl: impl,
      timeouts: [5, 5],
      onStatus: (t) => status.push(t),
    });
    expect(list.map((c) => c.id)).toEqual(['r18849853']);
    expect(urls.length).toBe(2); // 超时后重试一次
    expect(status[0]).toContain('重试');
  }, 10_000);

  it('reports a clear timeout error when nothing is found locally', async () => {
    const { impl } = fakeFetch([
      () => {
        throw timeoutError();
      },
    ]);
    const err = await searchSchools('某个不存在的学院', { fetchImpl: impl, timeouts: [5, 5] }).catch((e) => e);
    expect(err).toBeInstanceOf(SearchError);
    expect(err.code).toBe('timeout');
    expect(err.message).toContain('没有响应');
  }, 10_000);

  it('looks up an OSM id directly', async () => {
    const { impl, urls } = fakeFetch([
      json([nominatimRow({ osm_type: 'relation', osm_id: 10717504, name: '武汉大学' })]),
    ]);
    const list = await searchSchools('https://www.openstreetmap.org/relation/10717504', { fetchImpl: impl });
    expect(urls[0].pathname).toBe('/lookup');
    expect(urls[0].searchParams.get('osm_ids')).toBe('R10717504');
    expect(list[0]).toMatchObject({ id: 'r10717504', isSchool: true });
  });

  it('only searches once when the first answer already has the campus', async () => {
    const { impl, urls } = fakeFetch([
      json([nominatimRow({ osm_type: 'relation', osm_id: 7469216, name: '清华大学' })]),
    ]);
    const list = await searchSchools('清华大学', { fetchImpl: impl });
    expect(urls.length).toBe(1);
    expect(list[0].id).toBe('r7469216');
  });
});
