import { useI18n } from '../../../i18n';
import { useAppearance } from '../../../lib/appearance/appearance';
import { gridMetrics } from '../../../lib/gridMetrics';
import { SqlText, type SqlPart } from './SqlText';

const SQL: SqlPart[] = [
  ['-- orders', 'syntax-comment'],
  ['\n'],
  ['SELECT', 'syntax-keyword'],
  [' id, customer, '],
  ['round', 'syntax-function'],
  ['(', 'syntax-punctuation'],
  ['total, '],
  ['2', 'syntax-constant'],
  [')\n', 'syntax-punctuation'],
  ['FROM', 'syntax-keyword'],
  [' orders '],
  ['WHERE', 'syntax-keyword'],
  [' status '],
  ['<>', 'syntax-operator'],
  [' '],
  ["'draft'", 'syntax-string'],
];
const ROWS = [
  ['1041', 'Ana Souza', '128.50'],
  ['1042', 'Luis Prado', '64.00'],
];

export function TypographySample() {
  const { t } = useI18n();
  const { preferences } = useAppearance();
  const { rowHeight } = gridMetrics(preferences.codeSize);
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background">
      <div className="p-4">
        <p className="text-base font-semibold">{t('settings.themes.sample.heading')}</p>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{t('settings.themes.sample.text')}</p>
      </div>
      <pre className="border-t border-border px-4 py-3 font-mono text-data whitespace-pre-wrap">
        <SqlText parts={SQL} />
      </pre>
      {ROWS.map(([id, customer, total]) => (
        <div
          key={id}
          style={{ lineHeight: `${rowHeight}px` }}
          className="grid grid-cols-[1fr_2fr_1fr] divide-x divide-border border-t border-border font-mono text-data"
        >
          <span className="truncate px-4">{id}</span>
          <span className="truncate px-4">{customer}</span>
          <span className="truncate px-4 text-right">{total}</span>
        </div>
      ))}
    </div>
  );
}
