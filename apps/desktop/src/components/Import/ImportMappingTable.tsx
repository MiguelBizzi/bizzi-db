import { useId, useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { TableSchema } from '../../types';
import { insertValueTypes } from '../../lib/document/documentInsert';
import type { FieldType } from '../../lib/import/documentRows';
import type { FieldChoice, ImportSession, ImportState } from '../../lib/import/importSession';
import { mappableColumns, type ColumnMapping } from '../../lib/import/mapping';
import { cutText, fileCell, type PreviewCell } from '../../lib/import/previewRows';
import { WINDOWED_FROM } from '../../lib/selectList';
import { Checkbox } from '../ui/Checkbox';
import { Select, type SelectOption } from '../ui/Select';
import { PreviewValue } from './ImportPreview';
import { useScrollWindow } from './useScrollWindow';

const ROW_REM = 2.25;
const LIST_REM = 14;
/** `Select` values are text, and no column has an empty name. */
const SKIP = '';

const ROW = 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-3 items-center px-3';

export function ImportMappingTable({
  table,
  state,
  session,
}: {
  /** Absent for a collection. */
  table: TableSchema | undefined;
  state: ImportState;
  session: Pick<ImportSession, 'setMapping' | 'setField'>;
}) {
  const { t } = useI18n();
  const columns = state.summary?.columns ?? [];
  const cells = state.firstRows[0]?.cells;
  const { start, end, onScroll } = useScrollWindow('y', ROW_REM, LIST_REM, columns.length);

  const columnOptions = useMemo<SelectOption[]>(
    () =>
      table
        ? [
            { value: SKIP, label: t('import.mapping.skip') },
            ...mappableColumns(table).map(({ name }) => ({ value: name, label: name })),
          ]
        : [],
    [table, t]
  );
  const typeOptions = useMemo<SelectOption<FieldType>[]>(
    () => [
      { value: 'auto', label: t('import.mapping.automatic') },
      ...insertValueTypes(t).flatMap(({ value, label }) => (value === 'null' ? [] : [{ value, label }])),
    ],
    [t]
  );
  const twiceNote = useId();
  const usedTwice = useMemo(() => repeated(state.mapping), [state.mapping]);

  return (
    <div role="table" aria-label={t('import.mapping.title')} aria-rowcount={columns.length + 1} className="rounded-xl border border-border overflow-hidden">
      <span id={twiceNote} hidden>
        {t('import.mapping.usedTwice')}
      </span>
      <div role="row" className={`${ROW} py-1.5 bg-background/60 border-b border-border text-[0.625rem] font-bold text-muted-foreground font-label`}>
        <span role="columnheader">{t('import.mapping.fileColumn')}</span>
        <span role="columnheader">{t('import.mapping.firstValue')}</span>
        {table ? (
          <span role="columnheader">{t('import.mapping.tableColumn')}</span>
        ) : (
          <span role="columnheader">
            {t('import.mapping.field')} / {t('import.mapping.type')}
          </span>
        )}
      </div>
      <div
        role="rowgroup"
        onScroll={onScroll}
        className="overflow-y-auto"
        style={{ maxHeight: `${LIST_REM}rem` }}
      >
        <div style={{ height: `${start * ROW_REM}rem` }} />
        {columns.slice(start, end).map((column, i) => {
          const source = start + i;
          const name = cutText(column);
          const field = state.fields[source];
          const isRepeated = usedTwice.has(state.mapping[source] ?? SKIP);
          return (
            <div role="row" aria-rowindex={source + 2} key={source} className={ROW} style={{ height: `${ROW_REM}rem` }}>
              <span role="cell" title={name} className="truncate font-mono text-data-sm text-foreground">
                {name}
              </span>
              <FirstValue cell={cells ? fileCell(cells[source]) : undefined} />
              <div role="cell" className="min-w-0" title={isRepeated ? t('import.mapping.usedTwice') : undefined}>
                {table ? (
                  <Select
                    size="sm"
                    longList
                    searchable={columnOptions.length > WINDOWED_FROM / 4}
                    aria-label={t('import.mapping.columnFor', { name })}
                    aria-describedby={isRepeated ? twiceNote : undefined}
                    value={state.mapping[source] ?? SKIP}
                    options={columnOptions}
                    onChange={(value) => session.setMapping(source, value === SKIP ? null : value)}
                    className={isRepeated ? 'rounded-lg ring-1 ring-rose-500/60' : ''}
                  />
                ) : field ? (
                  <FieldControls
                    name={name}
                    field={field}
                    typeOptions={typeOptions}
                    onChange={(part) => session.setField(source, part)}
                  />
                ) : null}
              </div>
            </div>
          );
        })}
        <div style={{ height: `${(columns.length - end) * ROW_REM}rem` }} />
      </div>
    </div>
  );
}

function repeated(mapping: ColumnMapping): Set<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const column of mapping) {
    if (column === null) continue;
    if (seen.has(column)) twice.add(column);
    seen.add(column);
  }
  return twice;
}

function FirstValue({ cell }: { cell: PreviewCell | undefined }) {
  return (
    <span role="cell" title={cell?.text} className="truncate font-mono text-data-sm text-muted-foreground">
      {cell && <PreviewValue cell={cell} />}
    </span>
  );
}

function FieldControls({
  name,
  field,
  typeOptions,
  onChange,
}: {
  name: string;
  field: FieldChoice;
  typeOptions: SelectOption<FieldType>[];
  onChange: (part: Partial<Pick<FieldChoice, 'path' | 'type' | 'included'>>) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        checked={field.included}
        onCheckedChange={(included) => onChange({ included })}
        aria-label={t('import.mapping.include', { name })}
      />
      <input
        type="text"
        value={field.path}
        disabled={!field.included}
        onChange={(event) => onChange({ path: event.target.value })}
        aria-label={t('import.mapping.fieldFor', { name })}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        className="flex-1 min-w-0 h-7 px-2 bg-background border border-border rounded-lg text-xs font-mono text-foreground focus:outline-none focus:border-primary disabled:opacity-50"
      />
      <Select
        size="sm"
        className="w-32 shrink-0"
        aria-label={t('import.mapping.typeFor', { name })}
        value={field.type}
        options={typeOptions}
        disabled={!field.included}
        onChange={(type) => onChange({ type })}
      />
    </div>
  );
}
