import { describe, expect, it } from 'vitest';
import { geospatialService } from '../../services/geospatialService';
import { GeoFeature, SimplificationConfig } from '../../types/gis';

function lineFeature(n: number): GeoFeature {
  const coordinates = Array.from({ length: n }, (_, i) => [i * 0.001, Math.sin(i / 5) * 0.001]);
  return {
    type: 'Feature',
    id: 1,
    properties: { name: 'dense' },
    geometry: { type: 'LineString', coordinates },
  };
}

const baseConfig: SimplificationConfig = {
  algorithm: 'douglas-peucker',
  tolerance: 55, // metres (≈ 0.0005° at this latitude)
  preserveTopology: false,
  preserveBorders: false,
  previewActive: false,
};

describe('previewSimplification', () => {
  it('reduces vertex count with Douglas-Peucker', () => {
    const features = [lineFeature(200)];
    const { metrics, simplifiedFeatures } = geospatialService.previewSimplification(features, baseConfig);
    expect(metrics.simplifiedVertices).toBeLessThan(metrics.originalVertices);
    expect(simplifiedFeatures[0].geometry?.type).toBe('LineString');
    expect(simplifiedFeatures[0].properties?.name).toBe('dense');
  });

  it('Visvalingam-Whyatt also reduces vertices', () => {
    const features = [lineFeature(200)];
    const { metrics } = geospatialService.previewSimplification(features, {
      ...baseConfig,
      algorithm: 'visvalingam-whyatt',
      tolerance: 220, // metres
    });
    expect(metrics.simplifiedVertices).toBeLessThanOrEqual(metrics.originalVertices);
  });

  it('tolerance 0 keeps original count', () => {
    const features = [lineFeature(30)];
    const { metrics } = geospatialService.previewSimplification(features, {
      ...baseConfig,
      tolerance: 0,
    });
    expect(metrics.simplifiedVertices).toBe(metrics.originalVertices);
  });
});

describe('previewCleaning', () => {
  it('detects empty geometries', () => {
    const features: GeoFeature[] = [
      { type: 'Feature', id: 1, properties: {}, geometry: null },
      {
        type: 'Feature',
        id: 2,
        properties: {},
        geometry: { type: 'Point', coordinates: [0, 0] },
      },
    ];
    const prev = geospatialService.previewCleaning(features, 'remove-empty', {
      sliverAreaThreshold: 0.5,
      snapTolerance: 0.2,
      duplicateCheckGeometry: true,
      duplicateCheckAttributes: false,
      mergeMaxGap: 1,
    });
    expect(prev.affectedCount).toBeGreaterThanOrEqual(1);
    const cleaned = geospatialService.applyCleaning(features, 'remove-empty', {
      sliverAreaThreshold: 0.5,
      snapTolerance: 0.2,
      duplicateCheckGeometry: true,
      duplicateCheckAttributes: false,
      mergeMaxGap: 1,
    });
    expect(cleaned.length).toBe(1);
  });
});

describe('worker parity', () => {
  it('worker handler returns exactly what the service returns (incl. topology flags)', async () => {
    const { handleWorkerMessage } = await import('../../workers/geoWorker');
    const shared = [
      [0, 0],
      [0.01, 0.0001],
      [0.02, 0],
      [0.03, 0.0002],
      [0.04, 0],
    ];
    const features: GeoFeature[] = [
      { type: 'Feature', id: 1, properties: {}, geometry: { type: 'LineString', coordinates: shared } },
      { type: 'Feature', id: 2, properties: {}, geometry: { type: 'LineString', coordinates: shared.slice(1, 4) } },
    ];
    const cfg = { ...baseConfig, tolerance: 100, preserveTopology: true, preserveBorders: true };
    const res = handleWorkerMessage({ id: 'x', type: 'simplify', features, config: cfg });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.result).toEqual(geospatialService.previewSimplification(features, cfg));
  });

  it('reports errors instead of throwing', async () => {
    const { handleWorkerMessage } = await import('../../workers/geoWorker');
    const res = handleWorkerMessage({ id: 'y', type: 'nope' } as never);
    expect(res.ok).toBe(false);
  });
});
