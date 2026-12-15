// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttributeTable } from '../bottom/AttributeTable';
import { ConfirmDialog } from '../modals/ConfirmDialog';
import { useStudioStore } from '../../store/useStudioStore';
import { makeLayer, point, resetStore } from '../../test/fixtures';

/** Text of the first data column ("name") of every body row, in display order. */
const names = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[2].textContent);

const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
const layerNow = () => useStudioStore.getState().layers[0];

beforeEach(() => resetStore());

describe('AttributeTable · content', () => {
  it('asks for a layer when there is none', () => {
    resetStore([]);
    render(<AttributeTable />);
    expect(screen.getByText('Selecciona una capa para visualizar su tabla de atributos.')).toBeInTheDocument();
  });

  it('shows one column per property, the geometry type, the record count and null values', () => {
    render(<AttributeTable />);
    for (const col of ['name', 'population', 'district']) expect(screen.getByRole('button', { name: col })).toBeInTheDocument();
    expect(names()).toEqual(['Centro', 'Retiro', 'Latina', 'Moncloa']);
    expect(screen.getByText('4 registros')).toBeInTheDocument();
    expect(within(rowOf('Centro')).getByText('Point')).toBeInTheDocument();
    expect(within(rowOf('Moncloa')).getByText('null')).toBeInTheDocument();
  });

  it('uses the singular for one record and a message when nothing matches', async () => {
    render(<AttributeTable />);
    const search = screen.getByPlaceholderText('Buscar en atributos...');
    await userEvent.type(search, 'retiro');
    expect(names()).toEqual(['Retiro']);
    expect(screen.getByText('1 registro')).toBeInTheDocument();

    await userEvent.clear(search);
    await userEvent.type(search, 'zzz');
    expect(screen.getByText('No hay registros que coincidan con el criterio actual.')).toBeInTheDocument();
  });

  it('honours the filter coming from the Data tab', () => {
    useStudioStore.setState({ filteredFeatureIds: ['2', '3'] });
    render(<AttributeTable />);
    expect(names()).toEqual(['Retiro', 'Latina']);
  });
});

describe('AttributeTable · sorting, columns and paging', () => {
  it('sorts ascending, then descending, then back to the original order; numbers numerically, nulls last', async () => {
    render(<AttributeTable />);
    const header = screen.getByRole('button', { name: 'population' });

    await userEvent.click(header);
    expect(names()).toEqual(['Retiro', 'Centro', 'Latina', 'Moncloa']); // 120k, 140k, 260k, null
    await userEvent.click(header);
    expect(names()).toEqual(['Latina', 'Centro', 'Retiro', 'Moncloa']); // null still last
    await userEvent.click(header);
    expect(names()).toEqual(['Centro', 'Retiro', 'Latina', 'Moncloa']);
  });

  it('sorts text with the language rules (ñ is its own letter in Spanish)', async () => {
    resetStore([
      makeLayer({
        features: [point(1, { name: 'Ñora' }), point(2, { name: 'Zamora' }), point(3, { name: 'Nerja' }), point(4, { name: 'Ávila' })],
      }),
    ]);
    render(<AttributeTable />);
    await userEvent.click(screen.getByRole('button', { name: 'name' }));
    expect(names()).toEqual(['Ávila', 'Nerja', 'Ñora', 'Zamora']);
  });

  it('hides and shows columns from the Columns menu', async () => {
    render(<AttributeTable />);
    await userEvent.click(screen.getByRole('button', { name: 'Columnas' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'district' }));
    expect(screen.queryByRole('button', { name: 'district' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'name' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'district' }));
    expect(screen.getByRole('button', { name: 'district' })).toBeInTheDocument();
  });

  it('pages by the "rows per page" preference and disables the buttons at both ends', async () => {
    useStudioStore.setState({ preferences: { ...useStudioStore.getState().preferences, tablePageSize: 3 } });
    render(<AttributeTable />);
    expect(names()).toEqual(['Centro', 'Retiro', 'Latina']);
    expect(screen.getByText('1/2')).toBeInTheDocument();

    const [prev, next] = screen.getAllByRole('button').filter((b) => b.querySelector('svg.lucide-chevron-left, svg.lucide-chevron-right'));
    expect(prev).toBeDisabled();
    await userEvent.click(next);
    expect(names()).toEqual(['Moncloa']);
    expect(next).toBeDisabled();
    await userEvent.click(prev);
    expect(names()).toHaveLength(3);
  });

  it('switches to windowed rendering above 200 records (only a slice reaches the DOM)', () => {
    const many = Array.from({ length: 500 }, (_, i) => point(i + 1, { name: `Feature ${i + 1}`, n: i }));
    resetStore([makeLayer({ features: many })]);
    render(<AttributeTable />);
    expect(screen.getByText(/500 registros · virtual/)).toBeInTheDocument();
    const rendered = screen.getAllByRole('row').length;
    expect(rendered).toBeGreaterThan(10);
    expect(rendered).toBeLessThan(80);
  });
});

describe('AttributeTable · selection', () => {
  it('selecting rows updates the store and "only selected" narrows the table', async () => {
    render(<AttributeTable />);
    await userEvent.click(within(rowOf('Retiro')).getAllByRole('checkbox')[0]);
    await userEvent.click(within(rowOf('Latina')).getAllByRole('checkbox')[0]);
    expect(useStudioStore.getState().selectedFeatureIds).toEqual(['2', '3']);

    await userEvent.click(screen.getByRole('button', { name: 'Solo seleccionados' }));
    expect(names()).toEqual(['Retiro', 'Latina']);
  });

  it('the header checkbox selects every row of the page and clears them again', async () => {
    render(<AttributeTable />);
    const [all] = screen.getAllByRole('checkbox');
    await userEvent.click(all);
    expect(useStudioStore.getState().selectedFeatureIds.sort()).toEqual(['1', '2', '3', '4']);
    await userEvent.click(all);
    expect(useStudioStore.getState().selectedFeatureIds).toEqual([]);
  });

  it('clicking a row selects it and opens it in the inspector', async () => {
    render(<AttributeTable />);
    await userEvent.click(screen.getByText('Latina'));
    const st = useStudioStore.getState();
    expect(st.selectedFeatureIds).toEqual(['3']);
    expect(st.inspectedFeatureKey).toBe('3');
  });
});

describe('AttributeTable · editing', () => {
  const editCell = async (rowName: string, cellText: string, value: string, key = '{Enter}') => {
    // grab the row first: while editing, the cell shows an <input>, so its text can no longer be found
    const row = rowOf(rowName);
    await userEvent.dblClick(within(row).getByText(cellText));
    const input = within(row).getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, `${value}${key}`);
  };

  it('double-click edits a cell; the text is stored as a number when it is one', async () => {
    render(<AttributeTable />);
    await editCell('Centro', '140000', '150000');
    expect(layerNow().features[0].properties.population).toBe(150000);
    expect(within(rowOf('Centro')).getByText('150000')).toBeInTheDocument();
  });

  it('parses true / false / null and keeps other text as text', async () => {
    render(<AttributeTable />);
    await editCell('Centro', 'Norte', 'true');
    expect(layerNow().features[0].properties.district).toBe(true);
    await editCell('Retiro', 'Sur', 'NULL');
    expect(layerNow().features[1].properties.district).toBeNull();
    await editCell('Latina', 'Latina', 'La Latina');
    expect(layerNow().features[2].properties.name).toBe('La Latina');
  });

  it('Escape discards the edit', async () => {
    render(<AttributeTable />);
    await editCell('Centro', 'Centro', 'cambiado', '{Escape}');
    expect(layerNow().features[0].properties.name).toBe('Centro');
    expect(within(rowOf('Centro')).queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('a locked layer cannot be edited or have rows deleted', async () => {
    resetStore([makeLayer({ locked: true })]);
    render(<AttributeTable />);
    await userEvent.dblClick(screen.getByText('Centro'));
    expect(within(rowOf('Centro')).queryByRole('textbox')).not.toBeInTheDocument();
    for (const b of screen.getAllByTitle('Eliminar registro')) expect(b).toBeDisabled();
  });
});

describe('AttributeTable · deleting', () => {
  it('the row button deletes one record and records it for undo', async () => {
    render(<AttributeTable />);
    await userEvent.click(within(rowOf('Retiro')).getByTitle('Eliminar registro'));
    expect(names()).toEqual(['Centro', 'Latina', 'Moncloa']);
    expect(layerNow().features).toHaveLength(3);

    useStudioStore.getState().undo();
    expect(layerNow().features).toHaveLength(4);
  });

  it('deleting the selection asks for confirmation first, and only deletes after accepting', async () => {
    render(
      <>
        <AttributeTable />
        <ConfirmDialog />
      </>,
    );
    await userEvent.click(within(rowOf('Centro')).getAllByRole('checkbox')[0]);
    await userEvent.click(within(rowOf('Moncloa')).getAllByRole('checkbox')[0]);
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar (2)' }));

    expect(layerNow().features).toHaveLength(4); // nothing yet
    expect(await screen.findByText('Eliminar registros seleccionados')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Eliminar registros' }));
    expect(layerNow().features.map((f) => f.properties.name)).toEqual(['Retiro', 'Latina']);
    expect(names()).toEqual(['Retiro', 'Latina']);
    expect(useStudioStore.getState().selectedFeatureIds).toEqual([]);
  });

  it('cancelling the confirmation keeps every record', async () => {
    render(
      <>
        <AttributeTable />
        <ConfirmDialog />
      </>,
    );
    await userEvent.click(within(rowOf('Centro')).getAllByRole('checkbox')[0]);
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar (1)' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(layerNow().features).toHaveLength(4);
  });
});
