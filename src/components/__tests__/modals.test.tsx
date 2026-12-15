// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from '../modals/ConfirmDialog';
import { CrsSelectModal } from '../modals/CrsSelectModal';
import { PreferencesModal } from '../modals/PreferencesModal';
import { PrivacyModal } from '../modals/PrivacyModal';
import { useStudioStore } from '../../store/useStudioStore';
import { setLocale } from '../../i18n';
import { makeLayer, resetStore } from '../../test/fixtures';

beforeEach(() => {
  localStorage.clear();
  resetStore();
});
afterEach(async () => {
  await setLocale('es');
});

describe('ConfirmDialog', () => {
  it('renders nothing while there is no pending confirmation', () => {
    const { container } = render(<ConfirmDialog />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the request, runs onConfirm and closes when confirmed', async () => {
    const onConfirm = vi.fn();
    useStudioStore.getState().requestConfirm({
      title: 'Eliminar capa',
      message: 'Se perderán 4 registros',
      confirmLabel: 'Eliminar',
      destructive: true,
      onConfirm,
    });
    render(<ConfirmDialog />);
    expect(screen.getByText('Eliminar capa')).toBeInTheDocument();
    expect(screen.getByText('Se perderán 4 registros')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(useStudioStore.getState().confirmDialog).toBeNull();
  });

  it('cancelling closes it WITHOUT running onConfirm', async () => {
    const onConfirm = vi.fn();
    useStudioStore.getState().requestConfirm({ title: 'T', message: 'M', confirmLabel: 'Sí', destructive: false, onConfirm });
    render(<ConfirmDialog />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(useStudioStore.getState().confirmDialog).toBeNull();
    expect(screen.queryByText('T')).not.toBeInTheDocument();
  });
});

describe('PreferencesModal', () => {
  it('changes the interface language and every label follows', async () => {
    render(<PreferencesModal />);
    expect(screen.getByText('Tema de interfaz')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Idioma'), 'en');
    await waitFor(() => expect(screen.getByText('Interface theme')).toBeInTheDocument());
    expect(screen.queryByText('Tema de interfaz')).not.toBeInTheDocument();
  });

  it('writes the chosen options to the store', async () => {
    render(<PreferencesModal />);
    await userEvent.click(screen.getByRole('button', { name: 'Claro' }));
    expect(useStudioStore.getState().theme).toBe('light');

    await userEvent.selectOptions(screen.getByDisplayValue('25 filas'), '50');
    expect(useStudioStore.getState().preferences.tablePageSize).toBe(50);

    const confirmDestructive = screen.getByRole('checkbox', { name: /operaciones destructivas/i });
    expect(confirmDestructive).toBeChecked();
    await userEvent.click(confirmDestructive);
    expect(useStudioStore.getState().preferences.confirmDestructive).toBe(false);
  });

  it('closes through the X button', async () => {
    useStudioStore.getState().setActiveModal('preferences');
    render(<PreferencesModal />);
    // the only button without a text label is the close one
    const close = screen.getAllByRole('button').find((b) => !b.textContent?.trim());
    await userEvent.click(close!);
    expect(useStudioStore.getState().activeModal).toBeNull();
  });
});

describe('CrsSelectModal', () => {
  /** A layer whose coordinates look like UTM, so the user is asked for the zone. */
  const utmLayer = () =>
    makeLayer({
      id: 'utm',
      name: 'Parcelas',
      crs: 'EPSG:25830',
      features: [
        { type: 'Feature', id: 1, properties: {}, geometry: { type: 'Point', coordinates: [440000, 4474000] } },
        { type: 'Feature', id: 2, properties: {}, geometry: { type: 'Point', coordinates: [441000, 4475000] } },
      ],
    });

  beforeEach(() => {
    resetStore([utmLayer()]);
    useStudioStore.setState({ crsPromptQueue: ['utm'], activeModal: 'crs-select' });
  });

  it('is a labelled modal dialog listing the candidate zones with where the layer would land', () => {
    render(<CrsSelectModal />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('heading', { name: /Parcelas/ })).toBeInTheDocument();
    const radios = screen.getAllByRole('radio');
    expect(radios.length).toBeGreaterThan(3);
    // every option shows a "lat° N, lon° O/E" hint instead of the placeholder dash
    expect(screen.getAllByText(/° [NS], [\d.]+° [EO]/).length).toBe(radios.length);
    // the layer's current CRS is pre-selected
    expect(screen.getByRole('radio', { name: /EPSG:25830/ })).toBeChecked();
  });

  it('applies the zone picked by the user and closes the prompt', async () => {
    render(<CrsSelectModal />);
    await userEvent.click(screen.getByRole('radio', { name: /EPSG:25829/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar huso' }));
    const st = useStudioStore.getState();
    expect(st.layers[0].crs).toBe('EPSG:25829');
    expect(st.crsPromptQueue).toEqual([]);
    expect(st.activeModal).toBeNull();
  });

  it('"keep" leaves the CRS untouched and moves on to the next queued layer', async () => {
    const second = makeLayer({ id: 'utm2', name: 'Calles', crs: 'EPSG:25830', features: utmLayer().features });
    resetStore([utmLayer(), second]);
    useStudioStore.setState({ crsPromptQueue: ['utm', 'utm2'], activeModal: 'crs-select' });
    render(<CrsSelectModal />);
    expect(screen.getByText(/Quedan 1 capa/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Mantener/ }));
    const st = useStudioStore.getState();
    expect(st.layers[0].crs).toBe('EPSG:25830');
    expect(st.crsPromptQueue).toEqual(['utm2']);
    expect(st.activeModal).toBe('crs-select');
    expect(await screen.findByRole('heading', { name: /Calles/ })).toBeInTheDocument();
  });

  it('renders nothing when the queued layer no longer exists', () => {
    useStudioStore.setState({ crsPromptQueue: ['gone'] });
    const { container } = render(<CrsSelectModal />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('PrivacyModal', () => {
  it('loads the Spanish policy lazily and closes', async () => {
    useStudioStore.getState().setActiveModal('privacy');
    render(<PrivacyModal />);
    expect(screen.getByRole('heading', { name: 'Política de Privacidad' })).toBeInTheDocument();
    // the long text arrives through a lazy import of the .md file
    expect(await screen.findByRole('heading', { name: /Responsable del tratamiento/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(useStudioStore.getState().activeModal).toBeNull();
  });

  it('shows the English policy (not the Spanish one) when the language is English', async () => {
    await setLocale('en');
    render(<PrivacyModal />);
    expect(screen.getByRole('heading', { name: 'Privacy Policy' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /Data controller/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Responsable del tratamiento/ })).not.toBeInTheDocument();
  });
});
