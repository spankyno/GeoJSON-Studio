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
