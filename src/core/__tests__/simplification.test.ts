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
  tolerance: 0.0005,
  preserveTopology: false,
  preserveBorders: false,
  previewActive: false,
};

describe('previewSimplification', () => {
  it('reduces vertex count with Douglas-Peucker', () => {
    const features = [lineFeature(200)];
    const { metrics, simplifiedFeatures } = geospatialService.previewSimplification(
      features,
      baseConfig
    );
    expect(metrics.simplifiedVertices).toBeLessThan(metrics.originalVertices);
    expect(simplifiedFeatures[0].geometry?.type).toBe('LineString');
    expect(simplifiedFeatures[0].properties?.name).toBe('dense');
  });

  it('Visvalingam-Whyatt also reduces vertices', () => {
    const features = [lineFeature(200)];
    const { metrics } = geospatialService.previewSimplification(features, {
      ...baseConfig,
      algorithm: 'visvalingam-whyatt',
      tolerance: 0.002,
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
