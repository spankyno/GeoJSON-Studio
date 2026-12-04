import { describe, expect, it } from 'vitest';
import {
  lonLatToWebMercator,
  transformPosition,
  webMercatorToLonLat,
} from '../projections/crs';

describe('Web Mercator', () => {
  it('round-trips Madrid approx', () => {
    const lon = -3.7038;
    const lat = 40.4168;
    const [x, y] = lonLatToWebMercator(lon, lat);
    const [lo, la] = webMercatorToLonLat(x, y);
    expect(lo).toBeCloseTo(lon, 5);
    expect(la).toBeCloseTo(lat, 5);
  });
});

describe('transformPosition', () => {
  it('4326 to 3857', () => {
    const [x, y] = transformPosition([-3.7, 40.4], 'EPSG:4326', 'EPSG:3857');
    expect(Math.abs(x)).toBeGreaterThan(100000);
    expect(Math.abs(y)).toBeGreaterThan(100000);
  });

  it('identity when same CRS', () => {
    const p = transformPosition([-3.7, 40.4], 'EPSG:4326', 'EPSG:4326');
    expect(p[0]).toBe(-3.7);
    expect(p[1]).toBe(40.4);
  });

  it('produces UTM-like easting for 25830', () => {
    const [e, n] = transformPosition([-3.7, 40.4], 'EPSG:4326', 'EPSG:25830');
    expect(e).toBeGreaterThan(200000);
    expect(e).toBeLessThan(800000);
    expect(n).toBeGreaterThan(4000000);
  });
});

import {
  CRS_REGISTRY,
  detectCrs,
  fromWgs84,
  isGeographicCrs,
  isSupportedCrs,
  normalizeCrs,
  toWgs84,
} from '../projections/crs';
import { areaToM2, distanceM, getMetricFrame } from '../projections/frame';

describe('CRS registry', () => {
  it('includes every requested EPSG code', () => {
    for (const n of [4083, 4082, 4081, 32628, 4258, 3035, 3042]) {
      expect(isSupportedCrs(`EPSG:${n}`)).toBe(true);
    }
  });

  it('round-trips every CRS in the registry within 1 cm', () => {
    // Points valid for all of them (Canary Islands are inside UTM 28 and Europe-LAEA is fine there too)
    const pts: Array<[number, number]> = [[-15.4, 28.1], [-3.7038, 40.4168]];
    for (const def of CRS_REGISTRY) {
      for (const [lon, lat] of pts) {
        // UTM zones are only accurate near their zone: use a point inside each zone
        const zoneMatch = def.proj4.match(/\+zone=(\d+)/);
        const [lo, la] = zoneMatch ? [(Number(zoneMatch[1]) - 1) * 6 - 180 + 3 + 1, 40] : [lon, lat];
        const [x, y] = fromWgs84(lo, la, def.code);
        const [lon2, lat2] = toWgs84([x, y], def.code);
        expect(lon2).toBeCloseTo(lo, 7);
        expect(lat2).toBeCloseTo(la, 7);
      }
    }
  });

  it('matches known reference values', () => {
    // Origin of the ETRS89-LAEA grid
    const [x, y] = fromWgs84(10, 52, 'EPSG:3035');
    expect(x).toBeCloseTo(4321000, 2);
    expect(y).toBeCloseTo(3210000, 2);
    // Central meridian of UTM 28 -> easting 500000 (WGS84 and REGCAN95 variants)
    for (const code of ['EPSG:32628', 'EPSG:4083']) {
      const [e, n] = fromWgs84(-15, 0, code);
      expect(e).toBeCloseTo(500000, 2);
      expect(n).toBeCloseTo(0, 2);
    }
    // Central meridian of UTM 27 (REGCAN95)
    expect(fromWgs84(-21, 0, 'EPSG:4082')[0]).toBeCloseTo(500000, 2);
    // Geographic ETRS89 / REGCAN95 coincide with WGS84 at the metre level
    for (const code of ['EPSG:4258', 'EPSG:4081']) {
      const [lo, la] = fromWgs84(-3.7, 40.4, code);
      expect(lo).toBeCloseTo(-3.7, 7); // 1e-7° ≈ 1 cm
      expect(la).toBeCloseTo(40.4, 7);
    }
  });

  it('EPSG:3042 uses the same X=E, Y=N numbers as 25830', () => {
    expect(fromWgs84(-3.7, 40.4, 'EPSG:3042')).toEqual(fromWgs84(-3.7, 40.4, 'EPSG:25830'));
  });

  it('gives a plausible UTM 30N position for Madrid (Puerta del Sol)', () => {
    const [e, n] = fromWgs84(-3.7038, 40.4168, 'EPSG:25830');
    expect(e).toBeGreaterThan(440000);
    expect(e).toBeLessThan(441000);
    expect(n).toBeGreaterThan(4474000);
    expect(n).toBeLessThan(4475000);
  });

  it('normalises common CRS spellings', () => {
    expect(normalizeCrs('urn:ogc:def:crs:OGC:1.3:CRS84')).toBe('EPSG:4326');
    expect(normalizeCrs('urn:ogc:def:crs:EPSG::25830')).toBe('EPSG:25830');
    expect(normalizeCrs('http://www.opengis.net/def/crs/EPSG/0/3035')).toBe('EPSG:3035');
    expect(normalizeCrs('epsg:32628')).toBe('EPSG:32628');
    expect(normalizeCrs('EPSG:900913')).toBe('EPSG:3857');
    expect(normalizeCrs('4083')).toBe('EPSG:4083');
    expect(normalizeCrs('urn:ogc:def:crs:EPSG:6.6:4326')).toBe('EPSG:4326');
  });

  it('classifies geographic vs projected', () => {
    expect(isGeographicCrs('EPSG:4258')).toBe(true);
    expect(isGeographicCrs('EPSG:3035')).toBe(false);
  });
});

describe('detectCrs', () => {
  const pt = (x: number, y: number) => [{ geometry: { coordinates: [x, y] } }];
  it('keeps degrees as WGS84 without warning', () => {
    expect(detectCrs(pt(-3.7, 40.4))).toEqual({ crs: 'EPSG:4326', assumed: false });
  });
  it('flags UTM-like and Web-Mercator-like coordinates as assumed', () => {
    const utm = detectCrs(pt(440300, 4474200));
    expect(utm.crs).toBe('EPSG:25830');
    expect(utm.assumed).toBe(true);
    expect(utm.warning).toBeTruthy();
    expect(detectCrs(pt(-412000, 4926000)).crs).toBe('EPSG:3857');
    expect(detectCrs(pt(460000, 3150000)).crs).toBe('EPSG:4083');
  });
  it('honours a declared CRS and reports unsupported ones', () => {
    expect(detectCrs(pt(1, 1), 'urn:ogc:def:crs:EPSG::3035').crs).toBe('EPSG:3035');
    expect(detectCrs(pt(1, 1), 'EPSG:2154').warning).toBeTruthy();
  });
});

describe('metric frame', () => {
  it('geographic: 1 degree of latitude ≈ 111 km and longitude shrinks with latitude', () => {
    const f = getMetricFrame([{ geometry: { coordinates: [-3.7, 40.4] } }], 'EPSG:4326');
    expect(f.sy).toBeGreaterThan(110900);
    expect(f.sy).toBeLessThan(111300);
    // Exact WGS84 length of one degree of longitude: N·cos(φ)·π/180
    const phi = (40.4 * Math.PI) / 180;
    const e2 = 0.00669437999014;
    const N = 6378137 / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
    expect(Math.abs(f.sx - (N * Math.cos(phi) * Math.PI) / 180)).toBeLessThan(1);
    expect(distanceM([0, 0], [0, 1], f)).toBeCloseTo(f.sy, 6);
  });
  it('UTM / LAEA: identity (already metres)', () => {
    const f = getMetricFrame([{ geometry: { coordinates: [440000, 4474000] } }], 'EPSG:25830');
    expect(f).toEqual({ sx: 1, sy: 1 });
  });
  it('Web Mercator: ground distance is shorter than the projected one by cos(lat)', () => {
    const [x, y] = fromWgs84(-3.7, 40.4, 'EPSG:3857');
    const f = getMetricFrame([{ geometry: { coordinates: [x, y] } }], 'EPSG:3857');
    expect(f.sx).toBeCloseTo(Math.cos((40.4 * Math.PI) / 180), 3);
  });
  it('the same square has the same area in m² whatever the CRS', () => {
    // ~1 km x 1 km square near Madrid expressed in degrees and in UTM
    const [e, n] = fromWgs84(-3.7, 40.4, 'EPSG:25830');
    const [lon2, lat2] = toWgs84([e + 1000, n + 1000], 'EPSG:25830');
    const geoF = getMetricFrame([{ geometry: { coordinates: [-3.7, 40.4] } }], 'EPSG:4326');
    const deg2 = (lon2 + 3.7) * (lat2 - 40.4);
    expect(areaToM2(deg2, geoF)).toBeGreaterThan(0.99e6);
    expect(areaToM2(deg2, geoF)).toBeLessThan(1.01e6);
  });
});
