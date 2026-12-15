import { Fragment, type ReactNode } from 'react';
import type { MessageKey, Params } from './index';
import { useT } from './react';

type Tags = Record<string, (children: ReactNode) => ReactNode>;

/**
 * A message with inline markup, e.g. `Centre of the <b>layer</b>: see <code>x</code>`. The translator keeps the
 * tags and moves them wherever the sentence needs them; the component decides how each tag looks:
 *
 *   <Trans k="crsSelect.explicacion" tags={{ b: (c) => <strong>{c}</strong> }} />
 *
 * Only simple, non-nested tags are supported (`<name>text</name>`); anything else is shown as text.
 */
export function Trans({ k, values, tags = {} }: { k: MessageKey; values?: Params; tags?: Tags }) {
  const { t } = useT();
  return <>{renderTags(t(k, values), tags)}</>;
}

export function renderTags(text: string, tags: Tags): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /<(\w+)>([\s\S]*?)<\/\1>/g;
  let last = 0;
  let i = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const render = tags[m[1]];
    out.push(<Fragment key={i++}>{render ? render(m[2]) : m[0]}</Fragment>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
