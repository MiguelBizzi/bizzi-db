import type { ReactNode } from 'react';
import type { ColumnTypeDef } from '@db/database';
import type { TableSchema } from '../../types';
import { Checkbox } from '../ui/Checkbox';
import { Select } from '../ui/Select';
import {
  DEFAULT_VALUE_PRESETS,
  fkTargetOptions,
  foreignKeyActions,
  type ColumnDraft,
} from '../../lib/schemaChange';
import { useI18n } from '../../i18n';

const inputClass =
  'w-full px-3 py-2 bg-background border border-border rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed';

const labelClass = 'block text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground mb-1';

export function ColumnDraftFields({
  draft,
  types,
  tables,
  errors,
  disabled,
  showName = true,
  presets = DEFAULT_VALUE_PRESETS,
  onDeleteActions,
  onChange,
}: {
  draft: ColumnDraft;
  types: ColumnTypeDef[];
  tables: TableSchema[];
  errors: Record<string, string>;
  disabled?: boolean;
  showName?: boolean;
  presets?: readonly { label: string; sql: string }[];
  onDeleteActions?: readonly { value: string; label: string }[];
  onChange: (next: ColumnDraft) => void;
}) {
  const { t } = useI18n();
  // Dialect-supplied actions carry an English "Default" label for the empty value.
  const deleteActions = (onDeleteActions ?? foreignKeyActions(t)).map((action) =>
    action.value === '' ? { ...action, label: t('lib.columnDraft.defaultAction') } : action
  );
  const def = types.find((entry) => entry.id === draft.typeId);
  const fkOptions = fkTargetOptions(tables);
  const fkValue = draft.foreignKey
    ? `${draft.foreignKey.targetSchema}.${draft.foreignKey.targetTable}.${draft.foreignKey.targetColumn}`
    : '';

  const setType = (typeId: string) => {
    const next = types.find((entry) => entry.id === typeId);
    onChange({
      ...draft,
      typeId,
      length: next?.defaultLength ?? null,
      precision: next?.defaultPrecision ?? null,
      scale: next?.defaultScale ?? null,
      customType: typeId === 'custom' ? draft.customType : undefined,
    });
  };

  return (
    <div className="space-y-3">
      {showName && (
        <Field error={errors.name}>
          <label className={labelClass} htmlFor="column-draft-name">
            {t('schema.columnFields.name')}
          </label>
          <input
            id="column-draft-name"
            type="text"
            value={draft.name}
            disabled={disabled}
            placeholder={t('schema.columnFields.namePlaceholder')}
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
            className={inputClass}
          />
        </Field>
      )}

      <Field error={errors.type}>
        <label className={labelClass} htmlFor="column-draft-type">
          {t('schema.columnFields.dataType')}
        </label>
        <Select
          id="column-draft-type"
          className="font-mono"
          value={draft.typeId}
          searchable
          disabled={disabled}
          aria-label={t('schema.columnFields.columnType')}
          options={types.map((entry) => ({ value: entry.id, label: entry.label }))}
          onChange={setType}
        />
        {def?.params === 'length' && (
          <input
            type="number"
            min={def.minLength ?? 1}
            max={def.maxLength}
            disabled={disabled}
            value={draft.length ?? ''}
            onChange={(event) =>
              onChange({ ...draft, length: parseOptionalInt(event.target.value) })
            }
            aria-label={t('schema.columnFields.typeLength')}
            placeholder={t('schema.columnFields.length')}
            className={`placeholder:font-label ${inputClass} mt-2`}
          />
        )}
        {def?.params === 'precisionScale' && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <input
              type="number"
              min={1}
              disabled={disabled}
              value={draft.precision ?? ''}
              onChange={(event) =>
                onChange({ ...draft, precision: parseOptionalInt(event.target.value) })
              }
              aria-label={t('schema.columnFields.numericPrecision')}
              placeholder={t('schema.columnFields.precision')}
              className={`${inputClass} placeholder:font-label`}
            />
            <input
              type="number"
              min={0}
              disabled={disabled}
              value={draft.scale ?? ''}
              onChange={(event) =>
                onChange({ ...draft, scale: parseOptionalInt(event.target.value) })
              }
              aria-label={t('schema.columnFields.numericScale')}
              placeholder={t('schema.columnFields.scale')}
              className={`${inputClass} placeholder:font-label`}
            />
          </div>
        )}
        {def?.params === 'custom' && (
          <input
            type="text"
            disabled={disabled}
            value={draft.customType ?? ''}
            onChange={(event) => onChange({ ...draft, customType: event.target.value })}
            placeholder={t('schema.columnFields.customTypePlaceholder')}
            aria-label={t('schema.columnFields.customType')}
            className={`${inputClass} mt-2`}
          />
        )}
      </Field>

      <Field>
        <label className={labelClass} htmlFor="column-draft-default">
          {t('schema.columnFields.defaultValue')}
        </label>
        <input
          id="column-draft-default"
          type="text"
          disabled={disabled}
          value={draft.defaultValue}
          onChange={(event) => onChange({ ...draft, defaultValue: event.target.value })}
          placeholder={t('schema.columnFields.defaultPlaceholder')}
          className={inputClass}
        />
        <div className="flex flex-wrap gap-1 mt-1.5">
          {presets.map((preset) => (
            <button
              key={preset.sql}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...draft, defaultValue: preset.sql })}
              className={`px-1.5 py-0.5 rounded-md text-[0.625rem] font-semibold font-mono border transition-colors ${
                draft.defaultValue === preset.sql
                  ? 'bg-primary/20 text-primary border-primary/40'
                  : 'bg-muted text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </Field>

      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-1.5 text-xs text-foreground cursor-pointer">
          <Checkbox
            checked={draft.nullable}
            onCheckedChange={(checked) => onChange({ ...draft, nullable: checked })}
            aria-label={t('schema.columnFields.nullable')}
          />
          {t('schema.columnFields.nullable')}
        </label>
        <label className="flex items-center gap-1.5 text-xs text-foreground cursor-pointer">
          <Checkbox
            checked={draft.unique}
            onCheckedChange={(checked) => onChange({ ...draft, unique: checked })}
            aria-label={t('schema.columnFields.unique')}
          />
          {t('schema.columnFields.unique')}
        </label>
      </div>

      <Field>
        <label className={labelClass} htmlFor="column-draft-check">
          {t('schema.columnFields.checkConstraint')}
        </label>
        <input
          id="column-draft-check"
          type="text"
          disabled={disabled}
          value={draft.checkExpression}
          onChange={(event) => onChange({ ...draft, checkExpression: event.target.value })}
          placeholder={t('schema.columnFields.checkPlaceholder')}
          className={inputClass}
        />
      </Field>

      <Field error={errors.foreignKey}>
        <label className={labelClass} htmlFor="column-draft-fk">
          {t('schema.columnFields.foreignKey')}
        </label>
        <Select
          id="column-draft-fk"
          className={fkValue ? 'font-mono' : 'font-label'}
          value={fkValue}
          searchable
          disabled={disabled}
          placeholder={t('schema.columnFields.none')}
          aria-label={t('schema.columnFields.foreignKeyTarget')}
          options={[
            { value: '', label: t('schema.columnFields.none') },
            ...fkOptions.map((option) => ({ value: option.value, label: option.label })),
          ]}
          onChange={(value) => {
            if (!value) {
              onChange({ ...draft, foreignKey: null });
              return;
            }
            const option = fkOptions.find((entry) => entry.value === value);
            if (!option) return;
            onChange({
              ...draft,
              foreignKey: {
                targetSchema: option.targetSchema,
                targetTable: option.targetTable,
                targetColumn: option.targetColumn,
                onDelete: draft.foreignKey?.onDelete ?? '',
                onUpdate: draft.foreignKey?.onUpdate ?? '',
              },
            });
          }}
        />
        {draft.foreignKey && (
          <div className="mt-2">
            <label className={labelClass} htmlFor="column-draft-on-delete">
              {t('schema.columnFields.onDelete')}
            </label>
            <Select
              id="column-draft-on-delete"
              className="font-mono"
              value={draft.foreignKey.onDelete}
              disabled={disabled}
              aria-label={t('schema.columnFields.foreignKeyOnDelete')}
              options={deleteActions.map((action) => ({
                value: action.value,
                label: action.label,
              }))}
              onChange={(onDelete) =>
                onChange({
                  ...draft,
                  foreignKey: { ...draft.foreignKey!, onDelete },
                })
              }
            />
          </div>
        )}
      </Field>
    </div>
  );
}

function Field({ error, children }: { error?: string; children: ReactNode }) {
  return (
    <div>
      {children}
      {error && <p className="field-message mt-1 text-[0.6875rem] text-rose-300 font-label">{error}</p>}
    </div>
  );
}

function parseOptionalInt(raw: string): number | null {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}
