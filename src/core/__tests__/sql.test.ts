import { describe, expect, it } from 'vitest';
import { dataOperationsService } from '../../services/dataOperationsService';
import { GeoFeature } from '../../types/gis';

const features: GeoFeature[] = [
  {
    type: 'Feature',
    id: 1,
    properties: { name: 'A', population: 100, region: 'Norte' },
    geometry: null,
  },
  {
    type: 'Feature',
    id: 2,
    properties: { name: 'B', population: 200, region: 'Sur' },
    geometry: null,
  },
  {
    type: 'Feature',
    id: 3,
    properties: { name: 'C', population: 300, region: 'Norte' },
    geometry: null,
  },
];

describe('executeSql', () => {
  it('SELECT *', () => {
    const { result } = dataOperationsService.executeSql('SELECT * FROM features', features);
    expect(result.type).toBe('SELECT');
    expect(result.rows.length).toBe(3);
  });

  it('WHERE AND ORDER BY LIMIT', () => {
    const { result } = dataOperationsService.executeSql(
      "SELECT * FROM features WHERE properties.region = 'Norte' ORDER BY properties.population DESC LIMIT 1",
      features
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].population).toBe(300);
  });

  it('COUNT(*)', () => {
    const { result } = dataOperationsService.executeSql(
      "SELECT COUNT(*) FROM features WHERE properties.region = 'Norte'",
      features
    );
    expect(result.rows[0].count).toBe(2);
  });

  it('SUM', () => {
    const { result } = dataOperationsService.executeSql(
      'SELECT SUM(properties.population) FROM features',
      features
    );
    expect(result.rows[0].sum).toBe(600);
  });

  it('IN list', () => {
    const { result } = dataOperationsService.executeSql(
      "SELECT * FROM features WHERE properties.name IN ('A', 'C')",
      features
    );
    expect(result.rows.length).toBe(2);
  });

  it('UPDATE', () => {
    const { updatedFeatures, result } = dataOperationsService.executeSql(
      "UPDATE features SET properties.region = 'Centro' WHERE properties.name = 'A'",
      features
    );
    expect(result.affectedCount).toBe(1);
    expect(updatedFeatures?.find((f) => f.properties?.name === 'A')?.properties?.region).toBe(
      'Centro'
    );
  });
});
