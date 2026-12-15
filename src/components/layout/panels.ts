/**
 * The tool panels that are not on screen at start-up. They are separate chunks, fetched when the
 * tab is first opened (or earlier, in idle time: see PREFETCH_PANELS).
 * The tabs that ARE visible at start (Datos, Tabla de atributos) stay in the main bundle.
 */
import { lazyNamed } from '../common/lazy';

export const GeometryToolTab = lazyNamed(() => import('../tools/GeometryToolTab'), 'GeometryToolTab');
export const SimplificationToolTab = lazyNamed(() => import('../tools/SimplificationToolTab'), 'SimplificationToolTab');
export const CleaningToolTab = lazyNamed(() => import('../tools/CleaningToolTab'), 'CleaningToolTab');
export const FieldsToolTab = lazyNamed(() => import('../tools/FieldsToolTab'), 'FieldsToolTab');
export const StatsToolTab = lazyNamed(() => import('../tools/StatsToolTab'), 'StatsToolTab');

export const SqlConsole = lazyNamed(() => import('../bottom/SqlConsole'), 'SqlConsole');
export const OperationsConsole = lazyNamed(() => import('../bottom/OperationsConsole'), 'OperationsConsole');
export const StatsBottomTab = lazyNamed(() => import('../bottom/StatsBottomTab'), 'StatsBottomTab');
export const ChangelogTab = lazyNamed(() => import('../bottom/ChangelogTab'), 'ChangelogTab');

export const PREFETCH_PANELS = [
  GeometryToolTab,
  SimplificationToolTab,
  CleaningToolTab,
  FieldsToolTab,
  StatsToolTab,
  SqlConsole,
  OperationsConsole,
  StatsBottomTab,
  ChangelogTab,
].map((c) => c.preload);
