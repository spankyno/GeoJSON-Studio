// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SqlConsole } from '../bottom/SqlConsole';
import { useStudioStore } from '../../store/useStudioStore';
import { makeLayer, resetStore } from '../../test/fixtures';

const editor = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const layerNow = () => useStudioStore.getState().layers[0];
const run = () => userEvent.click(screen.getByRole('button', { name: /Ejecutar/ }));

/** Replaces the editor content. `paste` is used because `{` and `[` are special keys for user.type. */
async function writeSql(sql: string) {
  await userEvent.clear(editor());
  await userEvent.click(editor());
  await userEvent.paste(sql);
}

beforeEach(() => resetStore());

describe('SqlConsole · running queries', () => {
  it('starts with a model query and an empty results area', () => {
    render(<SqlConsole />);
    expect(editor()).toHaveValue('SELECT * FROM features WHERE properties.population > 145000;');
    expect(
      screen.getByText('Ejecuta una consulta SQL para inspeccionar registros o modificar propiedades de la capa activa.'),
    ).toBeInTheDocument();
  });

  it('SELECT shows the matching rows in a table, with null written out, and logs the query', async () => {
    render(<SqlConsole />);
    await run();

    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'name' })).toBeInTheDocument();
    const body = within(table).getAllByRole('row').slice(1);
    expect(body).toHaveLength(1);
    expect(within(body[0]).getByText('Latina')).toBeInTheDocument();
    expect(within(body[0]).getByText('260000')).toBeInTheDocument();

    const log = useStudioStore.getState().operationsLog;
    expect(log[0]).toMatchObject({ category: 'sql', status: 'success' });
    // a SELECT never touches the layer
    expect(layerNow().features).toHaveLength(4);

    await writeSql('SELECT * FROM features WHERE properties.population IS NULL');
    await run();
    expect(within(screen.getByRole('table')).getByText('null')).toBeInTheDocument();
  });

  it('says so when a SELECT matches nothing', async () => {
    render(<SqlConsole />);
    await writeSql('SELECT * FROM features WHERE properties.population > 99999999');
    await run();
    expect(screen.getByText('La consulta SELECT devolvió 0 registros.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('Ctrl+Enter runs the query', async () => {
    render(<SqlConsole />);
    await userEvent.click(editor());
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('UPDATE edits the layer, reports the affected records and can be undone', async () => {
    render(<SqlConsole />);
    await writeSql("UPDATE features SET properties.name = 'Nuevo' WHERE properties.district = 'Sur'");
    await run();

    expect(layerNow().features.map((f) => f.properties.name)).toEqual(['Centro', 'Nuevo', 'Nuevo', 'Moncloa']);
    expect(screen.getByText(/^2 afectado\(s\)/)).toBeInTheDocument();
    expect(useStudioStore.getState().operationsLog[0]).toMatchObject({ category: 'sql', affectedRecords: 2 });

    useStudioStore.getState().undo();
    expect(layerNow().features.map((f) => f.properties.name)).toEqual(['Centro', 'Retiro', 'Latina', 'Moncloa']);
  });

  it('DELETE removes the matching records', async () => {
    render(<SqlConsole />);
    await writeSql('DELETE FROM features WHERE properties.population IS NULL');
    await run();
    expect(layerNow().features.map((f) => f.properties.name)).toEqual(['Centro', 'Retiro', 'Latina']);
  });

  it('a syntax error is shown, logged as an error, and leaves the data alone', async () => {
    render(<SqlConsole />);
    await writeSql('DROP TABLE features');
    await run();

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(layerNow().features).toHaveLength(4);
    expect(useStudioStore.getState().operationsLog[0]).toMatchObject({ category: 'sql', status: 'error', title: 'Error en consulta SQL' });
    expect(useStudioStore.getState().lastSqlResult?.type).toBe('ERROR');
  });

  it('an empty query is an error, not a no-op', async () => {
    render(<SqlConsole />);
    await userEvent.clear(editor());
    await run();
    expect(useStudioStore.getState().lastSqlResult?.type).toBe('ERROR');
  });

  it('refuses to modify a locked layer (but still lets you SELECT)', async () => {
    resetStore([makeLayer({ locked: true })]);
    render(<SqlConsole />);
    await writeSql('DELETE FROM features WHERE properties.population IS NULL');
    await run();
    expect(layerNow().features).toHaveLength(4);
    expect(useStudioStore.getState().toasts[0]).toMatchObject({ type: 'warning', title: 'Capa bloqueada' });

    await writeSql('SELECT * FROM features');
    await run();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(5);
  });

  it('does nothing without an active layer', async () => {
    resetStore([]);
    render(<SqlConsole />);
    await run();
    expect(useStudioStore.getState().lastSqlResult).toBeNull();
  });
});

describe('SqlConsole · editor helpers', () => {
  it('the "model syntax" drawer loads a sample query into the editor', async () => {
    render(<SqlConsole />);
    await userEvent.click(screen.getByRole('button', { name: 'Sintaxis modelo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar registros con población nula' }));
    expect(editor()).toHaveValue('DELETE FROM features WHERE properties.population IS NULL;');
    // the drawer is a toggle
    await userEvent.click(screen.getByRole('button', { name: 'Sintaxis modelo' }));
    expect(screen.queryByRole('button', { name: 'Eliminar registros con población nula' })).not.toBeInTheDocument();
  });

  it("autocomplete offers keywords and the layer's own fields, and completes the word being typed", async () => {
    render(<SqlConsole />);
    await writeSql('SELECT * FROM features WHERE properties.dis');
    await userEvent.click(screen.getByRole('button', { name: 'Autocompletar' }));

    const suggestion = screen.getByRole('button', { name: 'properties.district' });
    expect(screen.queryByRole('button', { name: 'properties.population' })).not.toBeInTheDocument(); // filtered by "dis"
    await userEvent.click(suggestion);
    expect(editor()).toHaveValue('SELECT * FROM features WHERE properties.district ');
    // the list closes after choosing
    expect(screen.queryByRole('button', { name: 'properties.district' })).not.toBeInTheDocument();
  });

  it('typing a dot opens the suggestions by itself', async () => {
    render(<SqlConsole />);
    await writeSql('SELECT * FROM features WHERE properties.');
    expect(await screen.findByRole('button', { name: 'properties.name' })).toBeInTheDocument();
  });

  it('numbers every line of the query', async () => {
    render(<SqlConsole />);
    await writeSql('SELECT *\nFROM features\nWHERE properties.id = 1');
    const gutter = screen.getByText('3');
    expect(gutter).toBeInTheDocument();
    expect(screen.getByText('1', { selector: 'div' })).toBeInTheDocument();
  });
});
