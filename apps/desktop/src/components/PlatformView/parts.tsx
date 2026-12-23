import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { PlatformSection } from '@db/shared';
import { useI18n } from '../../i18n';
import { metricValue } from '../../lib/platformOverview';
import { SkeletonBar } from './Skeleton';

export const ACTION =
  'shrink-0 px-2 py-1 rounded-lg border border-border bg-muted hover:bg-accent text-foreground text-[0.6875rem] transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-muted';
export const PENDING =
  'px-1.5 py-0.5 rounded border text-[0.625rem] bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30';
const BADGE = 'px-1.5 py-0.5 rounded border text-[0.625rem] whitespace-nowrap';
const TONES = {
  neutral: 'bg-muted text-muted-foreground border-border',
  good: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  danger: 'bg-destructive/10 text-destructive border-destructive/30',
};
const SHORT = 5;

export type Tone = keyof typeof TONES;

/** Without a section the value is still loading. */
export function useCount(section: PlatformSection | undefined) {
  const { format } = useI18n();
  return (key: string) => {
    if (!section) return undefined;
    const value = metricValue(section, key);
    return value === undefined ? '—' : format.number(value);
  };
}

export interface Metric {
  label: string;
  /** `undefined` draws a skeleton. */
  value: string | undefined;
  /** Said under a value that needs attention. */
  warning?: string;
  /** Said under a value that needs explaining. */
  note?: string;
}

export function Metrics({ items }: { items: Metric[] }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
      {items.map(({ label, value, warning, note }) => (
        <div key={label} className="p-3 rounded-xl bg-background border border-border space-y-1">
          <dt className="text-[0.625rem] text-muted-foreground break-words">{label}</dt>
          <dd className={`font-mono text-lg font-bold select-text break-words ${warning ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'}`}>
            {value ?? <SkeletonBar line="h-7" bar="h-4 w-12" />}
          </dd>
          {warning && <dd className="text-[0.625rem] text-amber-700 dark:text-amber-400">{warning}</dd>}
          {note && <dd className="text-[0.625rem] text-muted-foreground break-words">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Facts({ items }: { items: { label: string; value: ReactNode; title?: string }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2">
      {items.map(({ label, value, title }) => (
        <div key={label} className="min-w-0">
          <dt className="text-[0.625rem] text-muted-foreground">{label}</dt>
          <dd className="font-mono text-foreground break-all select-text" title={title}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`${BADGE} ${TONES[tone]}`}>{children}</span>;
}

export function Subheading({ children, count }: { children: ReactNode; count?: string }) {
  return (
    <h3 className="font-bold text-foreground">
      {children}
      {count !== undefined && <span className="ml-1.5 font-mono font-normal text-muted-foreground">{count}</span>}
    </h3>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground break-words">{children}</p>;
}

export function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="border border-dashed border-border rounded-xl p-4 text-center text-muted-foreground">
      {children}
    </div>
  );
}

export function Row({
  name,
  badge,
  detail,
  action,
}: {
  name: ReactNode;
  badge?: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li className="flex items-center justify-between gap-3 p-2.5">
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="min-w-0 font-mono font-bold text-foreground [overflow-wrap:anywhere] select-text">{name}</span>
          {badge}
        </div>
        {detail && <div className="text-[0.625rem] text-muted-foreground break-words select-text">{detail}</div>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 max-w-[50%]">{action}</div>}
    </li>
  );
}

/** The first few rows, and the rest on demand. `total` is larger when the server listed only a part. */
export function List<Item>({
  items,
  total = items.length,
  label,
  children,
}: {
  items: Item[];
  total?: number;
  /** Names the list for a screen reader. */
  label: string;
  children: (item: Item) => ReactNode;
}) {
  const { t, format } = useI18n();
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, SHORT);
  return (
    <div className="space-y-2">
      <ul aria-label={label} className="divide-y divide-border border border-border rounded-xl overflow-hidden">
        {shown.map(children)}
      </ul>
      {items.length > SHORT && (
        <button
          type="button"
          className={ACTION}
          aria-expanded={open}
          aria-label={t(open ? 'platform.showFewerOf' : 'platform.showAllOf', { list: label })}
          onClick={() => setOpen(!open)}
        >
          {open ? t('platform.showFewer') : t('platform.showAll', { amount: format.number(items.length) })}
        </button>
      )}
      {open && total > items.length && (
        <Note>{t('platform.listedOf', { shown: format.number(items.length), total: format.number(total) })}</Note>
      )}
    </div>
  );
}

/** A statement, or why there is none to show. `cut` says that the server has only its beginning. */
export function Statement({ text, cut }: { text: string | undefined; cut: boolean }) {
  const { t } = useI18n();
  const code = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const element = code.current;
    if (!element) return;
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, text]);

  if (text === undefined) {
    return (
      <span className="font-normal italic text-muted-foreground">{t('platform.performance.hiddenStatement')}</span>
    );
  }
  return (
    <span className="block space-y-1 font-normal">
      <code
        ref={code}
        {...(open && overflows && { tabIndex: 0, role: 'region', 'aria-label': t('platform.performance.statementText') })}
        className={`text-data whitespace-pre-wrap ${open ? 'block max-h-80 overflow-y-auto' : 'line-clamp-3'}`}
      >
        {text}
      </code>
      {cut && (
        <span className="block text-[0.625rem] text-muted-foreground">{t('platform.performance.cutStatement')}</span>
      )}
      {(open || overflows) && (
        <button type="button" className={ACTION} aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? 'platform.performance.collapseStatement' : 'platform.performance.expandStatement')}
        </button>
      )}
    </span>
  );
}
