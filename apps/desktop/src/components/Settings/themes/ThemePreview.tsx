import { memo, useMemo, type CSSProperties } from 'react';
import { previewVars } from '../../../lib/appearance/preview';
import type { Mode, Theme } from '../../../lib/appearance/theme';
import { SqlText, type SqlPart } from './SqlText';

const TABLES = ['orders', 'customers', 'products'];
const SQL: SqlPart[] = [
  ['SELECT', 'syntax-keyword'],
  [' '],
  ['max', 'syntax-function'],
  ['(', 'syntax-punctuation'],
  ['id'],
  [')', 'syntax-punctuation'],
  [' '],
  ['FROM', 'syntax-keyword'],
  [' orders'],
];
const ROWS = [
  { id: 41, customer: 'Ana', status: 'paid', tone: 'text-emerald-400' },
  { id: 42, customer: 'Luis', status: 'open', tone: 'text-amber-400' },
  { id: 43, customer: 'Mei', status: 'late', tone: 'text-rose-400' },
];

interface ThemePreviewProps {
  theme: Theme;
  mode: Mode;
}

/** A small workspace drawn in `theme`, whatever theme and mode the page around it is in. */
export const ThemePreview = memo(function ThemePreview({ theme, mode }: ThemePreviewProps) {
  const vars = useMemo(() => previewVars(theme, mode), [theme, mode]);
  return (
    <div
      aria-hidden
      style={vars as CSSProperties}
      className="flex h-28 w-full overflow-hidden bg-background text-left font-sans text-[0.5rem] leading-none font-normal text-foreground select-none"
    >
      <div className="w-[31%] shrink-0 space-y-0.5 border-r border-sidebar-border bg-sidebar p-1 font-mono text-sidebar-foreground">
        {TABLES.map((name, index) => (
          <div key={name} className={`overflow-hidden rounded-[0.1875rem] p-1 whitespace-nowrap ${index === 0 ? 'bg-primary/20 text-primary' : ''}`}>
            {name}
          </div>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-5 shrink-0 items-center justify-between border-b border-border px-1">
          <span className="rounded-[0.1875rem] bg-accent px-1.5 py-0.5 font-medium text-accent-foreground">{TABLES[0]}</span>
          <span className="h-2 w-4 rounded-[0.1875rem] bg-primary" />
        </div>
        <div className="flex h-6 shrink-0 items-center overflow-hidden border-b border-border px-2 font-mono whitespace-pre">
          <SqlText parts={SQL} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col divide-y divide-border font-mono">
          {ROWS.map(({ id, customer, status, tone }) => (
            <div key={id} className="grid flex-1 grid-cols-[1.25rem_1fr_auto] items-center gap-1 px-2">
              <span className="text-muted-foreground">{id}</span>
              <span className="truncate">{customer}</span>
              <span className={tone}>{status}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});
