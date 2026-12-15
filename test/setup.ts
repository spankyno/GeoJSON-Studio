// Unit tests call the (synchronous) union functions directly, so load the lazy clipper once up front.
import { loadClipper } from '../core/geometry/clipper';

await loadClipper();

// Messages are looked up at call time: load the Spanish dictionary so existing tests keep asserting the original texts.
import { setLocale } from '../i18n';

await setLocale('es');
