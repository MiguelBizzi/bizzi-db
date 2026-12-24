import React, { useEffect, useRef, useState } from "react";
import { OverlayPresence } from "../ui/OverlayPresence";
import { Drawer, DrawerPanel } from "../ui/Drawer";
import { Check, Clock, FileJson, Key, Link, Plus, Trash2, X } from "lucide-react";
import { ErrorNotice } from "../ui/ErrorNotice";
import type { ColumnDefinition, DatabaseDialect, TableSchema } from "../../types";
import { Select } from "../ui/Select";
import { ForeignKeyField } from "./ForeignKeyField";
import type { FkLookupFn } from "./ForeignKeySheet";
import { insertSqlFor } from "../../lib/ddl/registry";
import { MessageError } from "../../lib/messageError";
import {
  enumValuesFor,
  hasDefault,
  initialFieldState,
  initialFields,
  isBooleanType,
  isLongTextType,
  isNullable,
  isRequired,
  isTimestampType,
  validateFields,
  type InsertExtraField,
  type InsertFieldMode,
  type InsertFieldState,
  type InsertFormPreview,
  type InsertPreview,
} from "../../lib/insertRow";
import { resolveReferencedTable } from "../../lib/foreignKeyLookup";
import type { Paradigm } from "@db/shared";
import { workspaceCopy } from "../../lib/vocabulary";
import { shortColumnType } from "../../lib/columnTypeDisplay";
import { useI18n, type T } from "../../i18n";
import { useWorkspaceCovered } from "../../lib/settings/workspaceCovered";

interface InsertRowDrawerProps {
  isOpen: boolean;
  table: TableSchema;
  dialect: DatabaseDialect;
  tables: TableSchema[];
  onClose: () => void;
  onInsert: (sql: string) => Promise<{ error?: string }>;
  onLookup: FkLookupFn;
  /** Builds the statement the preview shows and `onInsert` runs; may throw to report an invalid value. */
  statementFor?: (
    table: TableSchema,
    fields: Record<string, InsertFieldState>,
    extra: InsertExtraField[],
  ) => string;
  statementLabel?: string;
  /** Offers "Add field" rows and a value type per field, from `types`. */
  extraFields?: { types: TypeOption[] };
  initialFields?: Record<string, InsertFieldState>;
  paradigm?: Paradigm;
  /** Offers "Write as JSON", which hands the insert to a text editor along with the form's statement. */
  onWriteAsJson?: (form: InsertFormPreview) => void;
}

interface TypeOption {
  value: string;
  label: string;
}

const inputClass =
  "w-full px-3 py-2 bg-background border border-border rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed";

const InsertRowDrawerBody: React.FC<InsertRowDrawerProps> = ({
  isOpen,
  table,
  dialect,
  tables,
  onClose,
  onInsert,
  onLookup,
  statementFor,
  statementLabel,
  extraFields,
  initialFields: startFields,
  paradigm = "relational",
  onWriteAsJson,
}) => {
  const { t } = useI18n();
  const freshFields = () => startFields ?? initialFields(table.columns);
  const [fields, setFields] = useState<Record<string, InsertFieldState>>(freshFields);
  const [extra, setExtra] = useState<InsertExtraField[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [armed, setArmed] = useState(false);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFields(freshFields());
    setExtra([]);
    setErrors({});
    setSubmitError(null);
    setSubmitting(false);
    setArmed(false);
    requestAnimationFrame(() => panelRef.current?.focus());
    // A new open or another table resets the form; fields passed while it is open do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, table.id]);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (!isOpen || covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, covered, onClose]);

  useEffect(() => {
    if (!armed) return;
    const timeout = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(timeout);
  }, [armed]);

  const statementOf = (
    values: Record<string, InsertFieldState>,
    added: InsertExtraField[],
  ): InsertPreview => {
    if (!statementFor) return { text: insertSqlFor(table, values, dialect) };
    try {
      return { text: statementFor(table, values, added) };
    } catch (error: unknown) {
      if (error instanceof MessageError) return { error: error.text(t) };
      return { error: error instanceof Error ? error.message : String(error) };
    }
  };
  const statement = statementOf(fields, extra);
  const requiredCount = table.columns.filter(isRequired).length;
  const missingRequired = table.columns.filter((column) => {
    const field = fields[column.name];
    return (
      isRequired(column) && field?.mode === "value" && field.input.trim() === ""
    );
  }).length;

  if (!isOpen) return null;

  const patchField = (name: string, next: Partial<InsertFieldState>) => {
    setArmed(false);
    setFields((prev) => ({
      ...prev,
      [name]: { ...(prev[name] ?? { mode: "value", input: "" }), ...next },
    }));
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const { [name]: _, ...rest } = prev;
      return rest;
    });
  };

  const setMode = (name: string, mode: InsertFieldMode) => {
    patchField(name, { mode });
  };

  const patchExtra = (index: number, next: Partial<InsertExtraField>) => {
    setArmed(false);
    setExtra((prev) => prev.map((field, i) => (i === index ? { ...field, ...next } : field)));
  };

  const addExtra = () => {
    setArmed(false);
    setExtra((prev) => [...prev, { name: "", type: extraFields?.types[0]?.value ?? "", value: "" }]);
    requestAnimationFrame(() => document.getElementById(`insert-extra-${extra.length}`)?.focus());
  };

  const removeExtra = (index: number) => {
    setArmed(false);
    setExtra((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    // A custom builder checks values itself and reports through `statement.error`.
    const nextErrors = statementFor ? {} : validateFields(table.columns, fields, t);
    setErrors(nextErrors);
    setSubmitError(null);
    if (Object.keys(nextErrors).length > 0) {
      setArmed(false);
      const first = table.columns.find((column) => nextErrors[column.name]);
      if (first) {
        document.getElementById(`insert-field-${first.name}`)?.focus();
      }
      return;
    }
    if (statement.error !== undefined) {
      setSubmitError(statement.error);
      setArmed(false);
      return;
    }
    if (!armed) {
      setArmed(true);
      return;
    }
    setSubmitting(true);
    try {
      const result = await onInsert(statement.text);
      if (result.error) {
        setSubmitError(result.error);
        setArmed(false);
        return;
      }
      onClose();
    } catch (error: unknown) {
      setSubmitError(
        error instanceof Error ? error.message : workspaceCopy(paradigm, t).insertFailed,
      );
      setArmed(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer onScrimClick={onClose}>
      <DrawerPanel
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="insert-row-title"
        className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-popover border-l border-border shadow-2xl flex flex-col font-sans text-popover-foreground outline-none"
      >
        <header className="px-4 py-3 border-b border-border bg-background/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Plus className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div
                id="insert-row-title"
                className="font-label text-xs font-bold text-foreground"
              >
                {workspaceCopy(paradigm, t).title}
              </div>
              <div className="text-[0.625rem] text-muted-foreground font-mono truncate">
                {table.schema}.{table.name}
                {requiredCount > 0
                  ? ` · ${t('table.insert.requiredFields', {
                      count: requiredCount,
                      amount: String(requiredCount),
                    })}`
                  : ""}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onWriteAsJson && (
              <button
                type="button"
                onClick={() => onWriteAsJson({ current: statement, initial: statementOf(freshFields(), []) })}
                className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-border bg-background hover:bg-accent text-[0.6875rem] font-medium text-foreground transition-colors"
              >
                <FileJson className="w-3.5 h-3.5 text-emerald-400" />
                {t('table.insert.writeAsJson')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
              aria-label={workspaceCopy(paradigm, t).closeLabel}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {submitError && (
          <ErrorNotice message={submitError} className="field-message px-4 py-2 text-[0.6875rem] font-label border-b bg-rose-500/10 text-rose-300 border-rose-500/20" />
        )}

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {table.columns.filter((column) => column.generated == null && column.type.trim().toLowerCase() !== "rowversion").map((column) => (
              <ColumnField
                key={column.name}
                column={column}
                sourceTable={table}
                tables={tables}
                dialect={dialect}
                valueTypes={extraFields?.types}
                field={fields[column.name] ?? startFields?.[column.name] ?? initialFieldState(column)}
                error={errors[column.name]}
                onModeChange={(mode) => setMode(column.name, mode)}
                onInputChange={(input) =>
                  patchField(column.name, { mode: "value", input })
                }
                onValueTypeChange={(valueType) => patchField(column.name, { valueType })}
                onLookup={onLookup}
              />
            ))}
            {extraFields &&
              extra.map((field, index) => (
                <ExtraFieldRow
                  key={index}
                  index={index}
                  field={field}
                  types={extraFields.types}
                  onChange={(next) => patchExtra(index, next)}
                  onRemove={() => removeExtra(index)}
                />
              ))}
            {extraFields && (
              <button
                type="button"
                onClick={addExtra}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('table.insert.addField')}
              </button>
            )}
          </div>

          <footer className="px-4 py-3 border-t border-border bg-background/60 space-y-2.5 shrink-0">
            <div className="rounded-xl bg-background border border-emerald-500/20 p-2.5 space-y-1">
              <div className="text-[0.625rem] font-bold uppercase tracking-wider text-emerald-400">
                {statementLabel ?? t('table.insert.sqlPreview')}
              </div>
              {statement.error !== undefined ? (
                <p className="field-message text-[0.6875rem] font-label text-rose-300">{statement.error}</p>
              ) : (
                <pre className="text-data-sm font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed">
                  {statement.text}
                </pre>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[0.625rem] text-muted-foreground font-label">
                {missingRequired > 0
                  ? t('table.insert.requiredRemaining', {
                      count: missingRequired,
                      amount: String(missingRequired),
                    })
                  : armed
                    ? t('table.insert.clickAgain')
                    : t('table.insert.review')}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-2.5 py-1.5 rounded-lg bg-background hover:bg-accent text-foreground border border-border text-xs font-medium transition-colors"
                >
                  {t('common.actions.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shadow-md transition-colors disabled:opacity-50 ${
                    armed
                      ? "bg-emerald-400 text-emerald-950"
                      : "bg-emerald-600 hover:bg-emerald-500 text-white"
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {submitting
                      ? t('table.insert.inserting')
                      : armed
                        ? t('table.insert.confirm')
                        : workspaceCopy(paradigm, t).insertTitle}
                  </span>
                </button>
              </div>
            </div>
          </footer>
        </form>
      </DrawerPanel>
    </Drawer>
  );
};

export const InsertRowDrawer: React.FC<InsertRowDrawerProps> = (props) => (
  <OverlayPresence isOpen={props.isOpen}>
    <InsertRowDrawerBody {...props} />
  </OverlayPresence>
);

function ColumnField({
  column,
  sourceTable,
  tables,
  dialect,
  field,
  error,
  valueTypes,
  onModeChange,
  onInputChange,
  onValueTypeChange,
  onLookup,
}: {
  column: ColumnDefinition;
  sourceTable: TableSchema;
  tables: TableSchema[];
  dialect: DatabaseDialect;
  field: InsertFieldState;
  error?: string;
  valueTypes?: TypeOption[];
  onModeChange: (mode: InsertFieldMode) => void;
  onInputChange: (input: string) => void;
  onValueTypeChange: (valueType: string) => void;
  onLookup: FkLookupFn;
}) {
  const { t } = useI18n();
  const required = isRequired(column);
  const nullable = isNullable(column);
  const withDefault = hasDefault(column) || column.identity != null;
  // With per-field value types the input follows the picked type, not the column's.
  const typed = valueTypes !== undefined;
  const timestamp = isTimestampType(typed ? field.valueType ?? column.type : column.type);
  const enums = typed ? [] : enumValuesFor(column);
  const booleanField = !typed && isBooleanType(column.type);
  const longText = typed ? isJsonValueType(field.valueType) : isLongTextType(column.type);
  const disabled = field.mode !== "value";
  const fieldId = `insert-field-${column.name}`;
  const invalid = Boolean(error);
  const referencedTable = column.foreignKey
    ? resolveReferencedTable(tables, sourceTable, column.foreignKey, dialect)
    : undefined;
  const fkHint = column.foreignKey
    ? ` · → ${
        column.foreignKey.targetSchema
          ? `${column.foreignKey.targetSchema}.`
          : ""
      }${column.foreignKey.targetTable}.${column.foreignKey.targetColumn}`
    : "";

  return (
    <div
      className={`rounded-xl border bg-background p-3 space-y-2 ${
        invalid ? "border-rose-500/40" : "border-border"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <label htmlFor={fieldId} className="min-w-0">
          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground">
            {column.isPrimary && (
              <Key className="w-3 h-3 text-amber-400 shrink-0" />
            )}
            {column.foreignKey && (
              <Link className="w-3 h-3 text-primary shrink-0" />
            )}
            <span className="truncate">{column.name}</span>
            {required && <span className="text-destructive">*</span>}
          </div>
          <div
            className="text-[0.625rem] text-muted-foreground font-mono mt-0.5 truncate"
            title={column.type}
          >
            {shortColumnType(column.type)}
            {fkHint}
            {column.defaultValue
              ? ` · DEFAULT ${truncate(column.defaultValue, 40)}`
              : ""}
            {!nullable ? " · NOT NULL" : ` · ${t('table.insert.nullable')}`}
          </div>
        </label>
        <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
          {valueTypes && (
            <div className="w-32">
              <Select
                value={field.valueType ?? ""}
                options={valueTypes}
                onChange={onValueTypeChange}
                placeholder={t('table.insert.typePlaceholder')}
                aria-label={t('table.insert.typeLabel', { column: column.name })}
              />
            </div>
          )}
          {withDefault && (
            <ModeChip
              active={field.mode === "default"}
              onClick={() =>
                onModeChange(field.mode === "default" ? "value" : "default")
              }
              label={t('table.insert.modeDefault')}
            />
          )}
          {nullable && (
            <ModeChip
              active={field.mode === "null"}
              onClick={() =>
                onModeChange(field.mode === "null" ? "value" : "null")
              }
              label={<span className="font-mono">NULL</span>}
            />
          )}
          {timestamp && (
            <ModeChip
              active={field.mode === "now"}
              onClick={() =>
                onModeChange(field.mode === "now" ? "value" : "now")
              }
              label={t('table.insert.modeNow')}
              icon={<Clock className="w-3 h-3" />}
            />
          )}
        </div>
      </div>

      {column.foreignKey && referencedTable && !typed ? (
        <ForeignKeyField
          id={fieldId}
          value={field.input}
          disabled={disabled}
          nullable={nullable}
          sourceLabel={`${sourceTable.name}.${column.name}`}
          targetColumn={column.foreignKey.targetColumn}
          referencedTable={referencedTable}
          dialect={dialect}
          onChange={onInputChange}
          onSetNull={() => onModeChange("null")}
          onLookup={onLookup}
        />
      ) : enums.length > 0 ? (
        <Select
          id={fieldId}
          value={(field.mode === "value" ? field.input : "") as string}
          options={enums.map((value) => ({ value, label: value }))}
          onChange={onInputChange}
          placeholder={t('table.insert.selectValue')}
          searchable={enums.length > 8}
          disabled={disabled}
          aria-label={column.name}
        />
      ) : booleanField ? (
        <Select
          id={fieldId}
          value={(field.mode === "value" ? field.input : "") as string}
          options={[
            { value: "true", label: "TRUE" }, // i18n-ignore: SQL literal
            { value: "false", label: "FALSE" }, // i18n-ignore: SQL literal
          ]}
          onChange={onInputChange}
          placeholder={t('table.insert.selectValue')}
          disabled={disabled}
          aria-label={column.name}
        />
      ) : longText ? (
        <textarea
          id={fieldId}
          disabled={disabled}
          rows={typed || column.type.toLowerCase().includes("json") ? 4 : 3}
          value={disabled ? modePlaceholder(field.mode, column) : field.input}
          onChange={(event) => onInputChange(event.target.value)}
          placeholder={placeholderFor(column, t)}
          className={`${inputClass} resize-y min-h-18 ${disabled ? '' : 'placeholder:font-label'}`}
        />
      ) : (
        <input
          id={fieldId}
          disabled={disabled}
          type="text"
          value={disabled ? modePlaceholder(field.mode, column) : field.input}
          onChange={(event) => onInputChange(event.target.value)}
          placeholder={placeholderFor(column, t)}
          className={`${inputClass} ${disabled ? '' : 'placeholder:font-label'}`}
        />
      )}

      {error && <p className="field-message text-[0.6875rem] text-rose-300 font-label">{error}</p>}
    </div>
  );
}

const isJsonValueType = (type: string | undefined) => type === "ejson";

function ExtraFieldRow({
  index,
  field,
  types,
  onChange,
  onRemove,
}: {
  index: number;
  field: InsertExtraField;
  types: TypeOption[];
  onChange: (next: Partial<InsertExtraField>) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const noValue = field.type === "null";
  const valueId = `insert-extra-value-${index}`;
  return (
    <div className="rounded-xl border border-border bg-background p-3 space-y-2">
      <div className="flex items-center gap-2">
        <input
          id={`insert-extra-${index}`}
          type="text"
          value={field.name}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder={t('table.insert.fieldName')}
          aria-label={t('table.insert.newFieldName')}
          className={inputClass}
        />
        <div className="w-32 shrink-0">
          <Select
            value={field.type}
            options={types}
            onChange={(type) => onChange({ type })}
            aria-label={t('table.insert.newFieldType')}
          />
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground shrink-0"
          aria-label={t('table.insert.removeField')}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      {isJsonValueType(field.type) ? (
        <textarea
          id={valueId}
          rows={4}
          value={field.value}
          onChange={(event) => onChange({ value: event.target.value })}
          placeholder={t('table.insert.jsonPlaceholder')}
          aria-label={t('table.insert.newFieldValue')}
          className={`${inputClass} resize-y min-h-18`}
        />
      ) : (
        <input
          id={valueId}
          type="text"
          disabled={noValue}
          value={noValue ? "null" : field.value}
          onChange={(event) => onChange({ value: event.target.value })}
          placeholder={t('table.insert.valuePlaceholder')}
          aria-label={t('table.insert.newFieldValue')}
          className={inputClass}
        />
      )}
    </div>
  );
}

function ModeChip({
  active,
  onClick,
  label,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[0.625rem] font-semibold font-label border transition-colors ${
        active
          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
          : "bg-muted text-muted-foreground border-border hover:text-foreground"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function placeholderFor(column: ColumnDefinition, t: T): string {
  if (isRequired(column)) return t('table.insert.required');
  if (hasDefault(column)) return t('table.insert.useDefault');
  return t('table.insert.enterValue');
}

function modePlaceholder(
  mode: InsertFieldMode,
  column: ColumnDefinition,
): string {
  if (mode === "null") return "NULL";
  if (mode === "now") return "now()";
  if (mode === "default") return column.defaultValue || "DEFAULT";
  return "";
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
