import { describe, expect, it } from 'vitest';
import { geospatialService } from '../../services/geospatialService';
import { polygonalParts, type MultiPolygonCoords } from '../geometry/polygonOps';
import type { CleaningOperationId, CleaningParams, GeoFeature, Position } from '../../types/gis';

const UTM = 'EPSG:25830';
const X = 500000;
const Y = 4400000;

const params = (over: Partial<CleaningParams> = {}): CleaningParams => ({
  sliverAreaThreshold: 0.5, // hectares = 5 000 m²
  snapTolerance: 0.2, // metres
  duplicateCheckGeometry: true,
  duplicateCheckAttributes: false,
  mergeMaxGap: 1,
  ...over,
});

const feat = (id: string | number, geometry: GeoFeature['geometry'], properties: GeoFeature['properties'] = {}): GeoFeature => ({
  type: 'Feature',
  id,
  properties,
  geometry,
});
const rect = (x: number, y: number, w: number, h: number): Position[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
  [x, y],
];
const polyF = (id: string, x: number, y: number, w: number, h: number, props: GeoFeature['properties'] = {}) =>
  feat(id, { type: 'Polygon', coordinates: [rect(x, y, w, h)] }, props);
const line = (id: string, coords: Position[]) => feat(id, { type: 'LineString', coordinates: coords });

const preview = (features: GeoFeature[], op: CleaningOperationId, p = params(), crs = UTM) =>
  geospatialService.previewCleaning(features, op, p, crs);
const apply = (features: GeoFeature[], op: CleaningOperationId, p = params(), crs = UTM) =>
  geospatialService.applyCleaning(features, op, p, crs);

function area(f: GeoFeature): number {
  const parts: MultiPolygonCoords = polygonalParts(f.geometry) ?? [];
  let a = 0;
  for (const poly of parts) {
    poly.forEach((ring, i) => {
      let s = 0;
      for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) s += ring[j][0] * ring[k][1] - ring[k][0] * ring[j][1];
      a += (i === 0 ? 1 : -1) * Math.abs(s / 2);
    });
  }
  return a;
}

describe('remove-duplicates', () => {
  const sameGeom = (id: string, props: GeoFeature['properties'] = {}) => polyF(id, X, Y, 10, 10, props);

  it('flags every copy after the first, never the first', () => {
    const f = [sameGeom('a'), polyF('b', X + 50, Y, 10, 10), sameGeom('c'), sameGeom('d')];
    expect(preview(f, 'remove-duplicates').affectedFeatureIds).toEqual(['c', 'd']);
  });

  it('removes them on apply and keeps the first one with its attributes', () => {
    const f = [sameGeom('a', { name: 'first' }), sameGeom('b', { name: 'second' })];
    const out = apply(f, 'remove-duplicates');
    expect(out.map((x) => x.id)).toEqual(['a']);
    expect(out[0].properties).toEqual({ name: 'first' });
  });

  it('geometry-only (default) ignores attributes', () => {
    const f = [sameGeom('a', { k: 1 }), sameGeom('b', { k: 2 })];
    expect(preview(f, 'remove-duplicates').affectedFeatureIds).toEqual(['b']);
  });

  it('with "compare attributes" too, differing attributes are NOT duplicates', () => {
    const p = params({ duplicateCheckAttributes: true });
    const f = [sameGeom('a', { k: 1 }), sameGeom('b', { k: 2 }), sameGeom('c', { k: 1 })];
    expect(preview(f, 'remove-duplicates', p).affectedFeatureIds).toEqual(['c']);
  });

  it('attribute order does not matter', () => {
    const p = params({ duplicateCheckAttributes: true });
    const f = [sameGeom('a', { x: 1, y: 2 }), sameGeom('b', { y: 2, x: 1 })];
    expect(preview(f, 'remove-duplicates', p).affectedFeatureIds).toEqual(['b']);
  });

  it('attributes-only mode ignores geometry', () => {
    const p = params({ duplicateCheckGeometry: false, duplicateCheckAttributes: true });
    const f = [polyF('a', X, Y, 10, 10, { k: 1 }), polyF('b', X + 500, Y, 20, 20, { k: 1 })];
    expect(preview(f, 'remove-duplicates', p).affectedFeatureIds).toEqual(['b']);
  });

  it('with both criteria off nothing is a duplicate', () => {
    const p = params({ duplicateCheckGeometry: false, duplicateCheckAttributes: false });
    expect(preview([sameGeom('a'), sameGeom('b')], 'remove-duplicates', p).affectedFeatureIds).toEqual([]);
  });

  it('features without geometry are not duplicates of each other (remove-empty handles them)', () => {
    const f = [feat('n1', null), feat('n2', null)];
    expect(preview(f, 'remove-duplicates').affectedFeatureIds).toEqual([]);
    expect(preview(f, 'remove-empty').affectedFeatureIds).toEqual(['n1', 'n2']);
  });

  it('detects duplicate points and lines', () => {
    const f = [
      feat('p1', { type: 'Point', coordinates: [X, Y] }),
      feat('p2', { type: 'Point', coordinates: [X, Y] }),
      line('l1', [
        [X, Y],
        [X + 5, Y],
      ]),
      line('l2', [
        [X, Y],
        [X + 5, Y],
      ]),
    ];
    expect(preview(f, 'remove-duplicates').affectedFeatureIds).toEqual(['p2', 'l2']);
  });

  it('is fast with 20 000 features (it used to compare every pair)', () => {
    const f = Array.from({ length: 20_000 }, (_, i) => feat(i, { type: 'Point', coordinates: [X + i, Y] }));
    f.push(feat('dup', { type: 'Point', coordinates: [X + 5, Y] }));
    const t0 = performance.now();
    const r = preview(f, 'remove-duplicates');
    expect(r.affectedFeatureIds).toEqual(['dup']);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe('detect-overlapping-lines', () => {
  it('flags a line that doubles back over itself', () => {
    const f = [
      line('back', [
        [X, Y],
        [X + 100, Y],
        [X + 50, Y],
      ]),
    ];
    expect(preview(f, 'detect-overlapping-lines').affectedFeatureIds).toEqual(['back']);
  });

  it('does not flag lines that merely continue straight or turn', () => {
    const f = [
      line('straight', [
        [X, Y],
        [X + 50, Y],
        [X + 100, Y],
      ]),
      line('turn', [
        [X, Y + 1000],
        [X + 50, Y + 1000],
        [X + 50, Y + 1050],
      ]), // elsewhere: no shared stretch
    ];
    expect(preview(f, 'detect-overlapping-lines').affectedFeatureIds).toEqual([]);
  });

  it('the tolerance is in metres whatever the CRS (degrees here)', () => {
    // a point 1 m beside the previous segment: outside 0.2 m tolerance
    const mPerDeg = 111_000 * Math.cos((40 * Math.PI) / 180);
    const lon = -3.7;
    const lat = 40;
    const dy = 1 / 111_000; // 1 m in latitude
    const near = line('1m', [
      [lon, lat],
      [lon + 100 / mPerDeg, lat],
      [lon + 50 / mPerDeg, lat + dy],
    ]);
    const tiny = line('1cm', [
      [lon, lat],
      [lon + 100 / mPerDeg, lat],
      [lon + 50 / mPerDeg, lat + dy / 100],
    ]);
    expect(preview([near], 'detect-overlapping-lines', params(), 'EPSG:4326').affectedFeatureIds).toEqual([]);
    expect(preview([tiny], 'detect-overlapping-lines', params(), 'EPSG:4326').affectedFeatureIds).toEqual(['1cm']);
  });

  it('is diagnostic only: apply leaves the geometry untouched', () => {
    const f = [
      line('back', [
        [X, Y],
        [X + 100, Y],
        [X + 50, Y],
      ]),
    ];
    expect(apply(f, 'detect-overlapping-lines')).toEqual(f);
  });

  it('ignores polygons and points', () => {
    expect(
      preview([polyF('p', X, Y, 10, 10), feat('pt', { type: 'Point', coordinates: [X, Y] })], 'detect-overlapping-lines')
        .affectedFeatureIds,
    ).toEqual([]);
  });
});

describe('detect-invalid / repair-polygons', () => {
  const open: Position[] = [
    [X, Y],
    [X + 10, Y],
    [X + 10, Y + 10],
    [X, Y + 10],
  ]; // not closed
  const hole: Position[] = [
    [X + 2, Y + 2],
    [X + 2, Y + 8],
    [X + 8, Y + 8],
    [X + 8, Y + 2],
    [X + 2, Y + 2],
  ];

  it('a valid polygon (with a hole) is not flagged', () => {
    const f = [feat('ok', { type: 'Polygon', coordinates: [rect(X, Y, 10, 10), hole] })];
    expect(preview(f, 'detect-invalid').affectedFeatureIds).toEqual([]);
  });

  it('flags an unclosed outer ring, an unclosed hole and rings with fewer than 4 vertices', () => {
    const f = [
      feat('open', { type: 'Polygon', coordinates: [open] }),
      feat('openHole', { type: 'Polygon', coordinates: [rect(X, Y, 10, 10), hole.slice(0, 4)] }),
      feat('short', {
        type: 'Polygon',
        coordinates: [
          [
            [X, Y],
            [X + 1, Y],
            [X, Y],
          ],
        ],
      }),
      polyF('ok', X + 100, Y, 10, 10),
    ];
    expect(preview(f, 'detect-invalid').affectedFeatureIds).toEqual(['open', 'openHole', 'short']);
  });

  it('flags an invalid part inside a MultiPolygon', () => {
    const f = [feat('mp', { type: 'MultiPolygon', coordinates: [[rect(X, Y, 10, 10)], [open]] })];
    expect(preview(f, 'detect-invalid').affectedFeatureIds).toEqual(['mp']);
  });

  it('flags NaN / infinite coordinates', () => {
    const bad = feat('nan', {
      type: 'Polygon',
      coordinates: [
        [
          [X, Y],
          [X + 10, Number.NaN],
          [X + 10, Y + 10],
          [X, Y],
        ],
      ],
    });
    const inf = feat('inf', {
      type: 'Polygon',
      coordinates: [
        [
          [X, Y],
          [Number.POSITIVE_INFINITY, Y],
          [X + 10, Y + 10],
          [X, Y],
        ],
      ],
    });
    expect(preview([bad, inf], 'detect-invalid').affectedFeatureIds).toEqual(['nan', 'inf']);
  });

  it('lines, points and null geometries are not flagged', () => {
    const f = [
      line('l', [
        [X, Y],
        [X + 1, Y],
      ]),
      feat('p', { type: 'Point', coordinates: [X, Y] }),
      feat('n', null),
    ];
    expect(preview(f, 'detect-invalid').affectedFeatureIds).toEqual([]);
  });

  it('detect-invalid never changes geometry', () => {
    const f = [feat('open', { type: 'Polygon', coordinates: [open] })];
    expect(apply(f, 'detect-invalid')).toEqual(f);
  });

  it('repair-polygons closes outer rings AND holes, in Polygon and MultiPolygon, without touching valid ones', () => {
    const valid = polyF('ok', X + 100, Y, 10, 10);
    const f = [
      feat('open', { type: 'Polygon', coordinates: [open, hole.slice(0, 4)] }),
      feat('mp', { type: 'MultiPolygon', coordinates: [[open]] }),
      valid,
    ];
    const out = apply(f, 'repair-polygons');
    const rings = out[0].geometry!.coordinates as Position[][];
    expect(rings).toHaveLength(2); // the hole is kept
    for (const r of rings) expect(r[0]).toEqual(r[r.length - 1]);
    const mp = (out[1].geometry!.coordinates as Position[][][])[0][0];
    expect(mp[0]).toEqual(mp[mp.length - 1]);
    expect(out[2]).toEqual(valid);
    expect(preview(out, 'detect-invalid').affectedFeatureIds).toEqual([]);
  });
});

describe('fix-self-intersections', () => {
  const hole: Position[] = [
    [X + 2, Y + 2],
    [X + 2, Y + 8],
    [X + 8, Y + 8],
    [X + 8, Y + 2],
    [X + 2, Y + 2],
  ];
  // figure of eight touching itself at (X+5, Y+5)
  const eight: Position[] = [
    [X, Y],
    [X + 10, Y],
    [X + 5, Y + 5],
    [X + 10, Y + 10],
    [X, Y + 10],
    [X + 5, Y + 5],
    [X, Y],
  ];

  it('a normal closed polygon is NOT reported (its closing vertex repeats the first one)', () => {
    expect(preview([polyF('p', X, Y, 10, 10)], 'fix-self-intersections').affectedFeatureIds).toEqual([]);
  });

  it('a polygon with a hole is not reported and apply does not touch it', () => {
    const f = [feat('donut', { type: 'Polygon', coordinates: [rect(X, Y, 10, 10), hole] })];
    expect(preview(f, 'fix-self-intersections').affectedFeatureIds).toEqual([]);
    expect(apply(f, 'fix-self-intersections')).toEqual(f);
  });

  it('a closed line is not reported', () => {
    expect(preview([line('loop', rect(X, Y, 10, 10))], 'fix-self-intersections').affectedFeatureIds).toEqual([]);
  });

  it('reports a ring that touches itself at a repeated vertex', () => {
    expect(preview([feat('8', { type: 'Polygon', coordinates: [eight] })], 'fix-self-intersections').affectedFeatureIds).toEqual(['8']);
  });

  it('the fix drops the repeated vertex, keeps the ring closed, and KEEPS THE HOLES', () => {
    const f = [feat('8', { type: 'Polygon', coordinates: [eight, hole] })];
    const out = apply(f, 'fix-self-intersections');
    const rings = out[0].geometry!.coordinates as Position[][];
    expect(rings).toHaveLength(2); // used to lose the hole (outer+hole merged into one ring)
    expect(rings[0]).toHaveLength(6);
    expect(rings[0][0]).toEqual(rings[0][rings[0].length - 1]);
    expect(rings[1]).toEqual(hole);
    expect(preview(out, 'fix-self-intersections').affectedFeatureIds).toEqual([]);
  });

  it('works on every part of a MultiPolygon', () => {
    const f = [feat('mp', { type: 'MultiPolygon', coordinates: [[rect(X + 100, Y, 10, 10)], [eight]] })];
    expect(preview(f, 'fix-self-intersections').affectedFeatureIds).toEqual(['mp']);
    const out = apply(f, 'fix-self-intersections');
    const parts = out[0].geometry!.coordinates as Position[][][];
    expect(parts).toHaveLength(2);
    expect(parts[0][0]).toEqual(rect(X + 100, Y, 10, 10));
    expect(parts[1][0]).toHaveLength(6);
  });

  it('lines that revisit a vertex are fixed too', () => {
    const f = [
      line('l', [
        [X, Y],
        [X + 10, Y],
        [X + 10, Y + 10],
        [X + 10, Y],
        [X + 20, Y],
      ]),
    ];
    expect(preview(f, 'fix-self-intersections').affectedFeatureIds).toEqual(['l']);
    const out = apply(f, 'fix-self-intersections');
    expect((out[0].geometry!.coordinates as Position[]).length).toBe(4);
  });
});

describe('remove-slivers: real merge into the neighbour', () => {
  // big 100x100 (10 000 m²) and a 100x10 sliver (1 000 m²) glued to its top edge
  const big = polyF('big', X, Y, 100, 100, { name: 'big' });
  const sliver = polyF('sliver', X, Y + 100, 100, 10, { name: 'sliver' });

  it('flags only polygons below the threshold', () => {
    expect(preview([big, sliver], 'remove-slivers').affectedFeatureIds).toEqual(['sliver']);
    expect(preview([big, sliver], 'remove-slivers', params({ sliverAreaThreshold: 0.05 })).affectedFeatureIds).toEqual([]);
  });

  it('the neighbour absorbs the sliver: total area is conserved and the border disappears', () => {
    const out = apply([big, sliver], 'remove-slivers');
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe('big');
    expect(out[0].geometry?.type).toBe('Polygon');
    expect(area(out[0])).toBeCloseTo(11_000, 4);
    expect((out[0].geometry!.coordinates as Position[][])[0]).toHaveLength(5); // plain 100x110 rectangle
    expect(out[0].properties).toMatchObject({ name: 'big', _merged_slivers: 'sliver' });
  });

  it('merges into the neighbour with the LONGEST shared border', () => {
    const left = polyF('left', X, Y, 100, 100); // shares 100 m with the sliver (its whole top)
    const right = polyF('right', X + 100, Y + 100, 100, 100); // shares only 10 m (the sliver's right side)
    const out = apply([left, right, sliver], 'remove-slivers');
    expect(out.map((f) => f.id)).toEqual(['left', 'right']);
    expect(area(out[0])).toBeCloseTo(11_000, 4);
    expect(area(out[1])).toBeCloseTo(10_000, 4);
  });

  it('picks a touching neighbour, not a huge polygon that is merely far away', () => {
    const small = polyF('small', X, Y, 100, 100);
    const hugeFar = polyF('hugeFar', X + 50_000, Y + 50_000, 10_000, 10_000);
    const out = apply([hugeFar, small, sliver], 'remove-slivers');
    const byId = new Map(out.map((f) => [f.id, f]));
    expect(area(byId.get('small')!)).toBeCloseTo(11_000, 4);
    expect(area(byId.get('hugeFar')!)).toBeCloseTo(1e8, 0);
    expect(byId.get('hugeFar')!.properties?._merged_slivers).toBeUndefined();
  });

  it('chains of slivers end up in the big polygon', () => {
    const s2 = polyF('s2', X, Y + 110, 100, 10); // touches only the first sliver
    const out = apply([big, sliver, s2], 'remove-slivers');
    expect(out).toHaveLength(1);
    expect(area(out[0])).toBeCloseTo(12_000, 4);
  });

  it('a sliver that touches nothing is removed', () => {
    const lonely = polyF('lonely', X + 5000, Y + 5000, 100, 10);
    const out = apply([big, lonely], 'remove-slivers');
    expect(out.map((f) => f.id)).toEqual(['big']);
    expect(area(out[0])).toBeCloseTo(10_000, 4);
  });

  it('keeps holes of the neighbour', () => {
    const hole: Position[] = [
      [X + 40, Y + 40],
      [X + 40, Y + 60],
      [X + 60, Y + 60],
      [X + 60, Y + 40],
      [X + 40, Y + 40],
    ];
    const donut = feat('donut', { type: 'Polygon', coordinates: [rect(X, Y, 100, 100), hole] });
    const out = apply([donut, sliver], 'remove-slivers');
    expect((out[0].geometry!.coordinates as Position[][]).length).toBe(2);
    expect(area(out[0])).toBeCloseTo(10_000 - 400 + 1000, 4);
  });

  it('a MultiPolygon neighbour stays a MultiPolygon', () => {
    const multi = feat('multi', { type: 'MultiPolygon', coordinates: [[rect(X, Y, 100, 100)], [rect(X + 1000, Y, 100, 100)]] });
    const out = apply([multi, sliver], 'remove-slivers');
    expect(out[0].geometry?.type).toBe('MultiPolygon');
    expect((out[0].geometry!.coordinates as unknown[]).length).toBe(2);
    expect(area(out[0])).toBeCloseTo(21_000, 4);
  });

  it('works in a geographic CRS (area threshold still in real hectares)', () => {
    const lon = -3.7;
    const lat = 40.4;
    const d = 0.001; // ~ 85 m x 111 m
    const bigG = polyF('bigG', lon, lat, d, d);
    const slv = polyF('slv', lon, lat + d, d, d / 20); // ~ 85 x 5.5 m = 470 m² < 5 000 m²
    const r = preview([bigG, slv], 'remove-slivers', params(), 'EPSG:4326');
    expect(r.affectedFeatureIds).toEqual(['slv']);
    const out = apply([bigG, slv], 'remove-slivers', params(), 'EPSG:4326');
    expect(out).toHaveLength(1);
    expect(area(out[0])).toBeCloseTo(d * d + (d * d) / 20, 10);
  });

  it('does not mutate its input', () => {
    const input = [big, sliver];
    const snap = JSON.parse(JSON.stringify(input));
    apply(input, 'remove-slivers');
    expect(input).toEqual(snap);
  });
});

describe('remove-redundant-vertices', () => {
  it('drops consecutive vertices closer than the tolerance and keeps rings closed', () => {
    const ring: Position[] = [
      [X, Y],
      [X + 0.05, Y],
      [X + 10, Y],
      [X + 10, Y + 10],
      [X, Y + 10],
      [X, Y],
    ];
    const out = apply([feat('p', { type: 'Polygon', coordinates: [ring] })], 'remove-redundant-vertices');
    const r = (out[0].geometry!.coordinates as Position[][])[0];
    expect(r).toHaveLength(5);
    expect(r[0]).toEqual(r[r.length - 1]);
  });
});

describe('remove-slivers report (applyCleaningDetailed)', () => {
  const big = polyF('big', X, Y, 100, 100);
  const sliver = polyF('sliver', X, Y + 100, 100, 10);
  const lonely = (id: string, n: number) => polyF(id, X + 5000 + n * 500, Y + 5000, 100, 10);

  it('tells how many slivers were merged and raises no warning', () => {
    const r = geospatialService.applyCleaningDetailed([big, sliver], 'remove-slivers', params(), UTM);
    expect(r.features).toHaveLength(1);
    expect(r.notes).toEqual(['1 sliver(s) fusionado(s) con el vecino con el que comparten más borde.']);
    expect(r.warnings).toEqual([]);
  });

  it('warns, with the ids, about slivers REMOVED because they touch nothing', () => {
    const r = geospatialService.applyCleaningDetailed([big, sliver, lonely('L1', 0), lonely('L2', 1)], 'remove-slivers', params(), UTM);
    expect(r.features.map((f) => f.id)).toEqual(['big']);
    expect(r.notes).toHaveLength(1); // the merged one
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/2 sliver\(s\) ELIMINADO\(S\)/);
    expect(r.warnings[0]).toContain('#L1');
    expect(r.warnings[0]).toContain('#L2');
    expect(r.warnings[0]).toContain('deshacer');
  });

  it('only removed slivers: warning but no "merged" note', () => {
    const r = geospatialService.applyCleaningDetailed([big, lonely('L1', 0)], 'remove-slivers', params(), UTM);
    expect(r.notes).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });

  it('lists at most 10 ids and counts the rest', () => {
    const many = Array.from({ length: 13 }, (_, i) => lonely(`S${i}`, i));
    const r = geospatialService.applyCleaningDetailed([big, ...many], 'remove-slivers', params(), UTM);
    expect(r.warnings[0]).toMatch(/13 sliver\(s\) ELIMINADO\(S\)/);
    expect(r.warnings[0]).toContain('#S9');
    expect(r.warnings[0]).not.toContain('#S10');
    expect(r.warnings[0]).toContain('y 3 más');
  });

  it('a chain that ends up merged is not reported as removed', () => {
    const s2 = polyF('s2', X, Y + 110, 100, 10);
    const r = geospatialService.applyCleaningDetailed([big, sliver, s2], 'remove-slivers', params(), UTM);
    expect(r.warnings).toEqual([]);
    expect(r.notes[0]).toMatch(/^2 sliver/);
  });

  it('gives the same features as applyCleaning', () => {
    const f = [big, sliver, lonely('L1', 0)];
    expect(geospatialService.applyCleaningDetailed(f, 'remove-slivers', params(), UTM).features).toEqual(
      geospatialService.applyCleaning(f, 'remove-slivers', params(), UTM),
    );
  });

  it('other operations come with an empty report and the same result', () => {
    const f = [polyF('a', X, Y, 10, 10), polyF('b', X, Y, 10, 10)];
    const r = geospatialService.applyCleaningDetailed(f, 'remove-duplicates', params(), UTM);
    expect(r.features.map((x) => x.id)).toEqual(['a']);
    expect(r.notes).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('the diagnostic announces that isolated slivers will be removed', () => {
    const r = preview([big, sliver], 'remove-slivers');
    expect(r.details[0]).toMatch(/no toquen a ningún polígono se eliminarán/);
  });

  it('the report also travels through the worker message', async () => {
    const { handleWorkerMessage } = await import('../../workers/geoWorker');
    const out = handleWorkerMessage({
      id: '1',
      type: 'clean',
      features: [big, sliver, lonely('L1', 0)],
      operationId: 'remove-slivers',
      params: params(),
      crs: UTM,
    });
    expect(out.ok).toBe(true);
    const res = (out as { result: { features: GeoFeature[]; notes: string[]; warnings: string[] } }).result;
    expect(res.features).toHaveLength(1);
    expect(res.notes).toHaveLength(1);
    expect(res.warnings[0]).toContain('#L1');
  });
});
