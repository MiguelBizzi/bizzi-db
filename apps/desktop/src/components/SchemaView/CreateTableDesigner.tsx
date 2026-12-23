import React, { useMemo, useState } from "react";
import { columnTypesFor, dialectModule } from "@db/database";
import { Check, Plus, Table2, Trash2 } from "lucide-react";
import { ErrorNotice } from "../ui/ErrorNotice";
import type {
  CollectionValidator,
  DatabaseDialect,
  TableSchema,
} from "../../types";
import {
  validateCollectionName,
  validateDatabaseName,
} from "../../lib/document/collectionName";
import {
  fieldErrors,
  validatorFromFields,
  type ValidatorField,
} from "../../lib/document/validator";
import { accessDdlFor, tableDdlFor } from "../../lib/ddl/registry";
import { createTableScript } from "../../lib/accessChanges";
import {
  emptyNewTableColumn,
  validateNewTable,
  type NewTableColumn,
} from "../../lib/schemaChange";
import { creatableSchemas } from "../../lib/schemaScope";
import { Checkbox } from "../ui/Checkbox";
import { Select } from "../ui/Select";
import { ColumnDraftFields } from "./ColumnDraftFields";
import { ValidatorFieldsEditor } from "../DocumentView/ValidatorFieldsEditor";
import { useTabFormState } from "../../lib/tabFormState";
import { useI18n } from "../../i18n";

interface SqlTableDesignerProps {
  tabId?: string;
  tables: TableSchema[];
  dialect: DatabaseDialect;
  disabled?: boolean;
  onExecute: (sql: string) => Promise<{ error?: string }>;
  onCreated?: (table: { schema: string; name: string }) => void;
}

export interface CollectionDesignerMode {
  /** Databases that already hold a collection. */
  databases: string[];
  /** `validator` is `null` for a plain collection. */
  onCreate: (
    database: string,
    name: string,
    validator: CollectionValidator | null,
  ) => Promise<{ error?: string }>;
}

type CreateTableDesignerProps =
  | (SqlTableDesignerProps & { collectionMode?: undefined })
  | { tabId?: string; disabled?: boolean; collectionMode: CollectionDesignerMode };

const inputClass =
  "w-full px-3 py-2 bg-background border border-border rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary disabled:opacity-50";
const labelClass =
  "block text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground mb-1";

function initialColumns(dialect: DatabaseDialect): NewTableColumn[] {
  const types = columnTypesFor(dialect) ?? [];
  const typeId = types.some((type) => type.id === "bigserial") ? "bigserial" : "bigint";
  return [
    {
      ...emptyNewTableColumn(),
      name: "id",
      typeId,
      nullable: false,
      primaryKey: true,
      defaultValue: typeId === "bigint" ? "AUTO_INCREMENT" : "",
    },
  ];
}

export const CreateTableDesigner: React.FC<CreateTableDesignerProps> = (props) =>
  props.collectionMode ? (
    <CollectionDesigner
      tabId={props.tabId}
      disabled={props.disabled}
      mode={props.collectionMode}
    />
  ) : (
    <SqlTableDesigner {...props} />
  );

const SqlTableDesigner: React.FC<SqlTableDesignerProps> = ({
  tabId,
  tables,
  dialect,
  disabled,
  onExecute,
  onCreated,
}) => {
  const { t } = useI18n();
  const types = useMemo(() => columnTypesFor(dialect) ?? [], [dialect]);
  const schemas = useMemo(() => {
    const names = creatableSchemas(tables);
    const fallback = dialectModule(dialect)?.defaultSchema ?? "public";
    if (fallback && !names.includes(fallback)) names.unshift(fallback);
    return names;
  }, [tables, dialect]);

  const requireSchema = Boolean(dialectModule(dialect)?.requiresSchemaOnCreate);
  const [schema, setSchema] = useTabFormState(
    tabId,
    "schema",
    schemas[0] ?? (requireSchema ? "" : "public"),
  );
  const [name, setName] = useTabFormState(tabId, "name", "");
  const [columns, setColumns] = useTabFormState<NewTableColumn[]>(
    tabId,
    "columns",
    initialColumns(dialect),
  );
  const [showErrors, setShowErrors] = useTabFormState(tabId, "showErrors", false);
  const [rowSecurity, setRowSecurity] = useTabFormState(tabId, "rowSecurity", true);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const ref = { schema, name };
  const validation = useMemo(
    () => validateNewTable(ref, columns, types, tables, { requireSchema }, t),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema, name, columns, types, tables, t],
  );
  const valid =
    !validation.table &&
    !validation.form &&
    validation.columns.every((errors) => Object.keys(errors).length === 0);
  const sql = useMemo(
    () =>
      name.trim() && columns.length > 0 && columns.every((c) => c.name.trim())
        ? createTableScript(
            tableDdlFor(dialect)?.buildCreateTableSql(ref, columns, types) ?? "",
            ref,
            dialect,
            rowSecurity,
          )
        : "",
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema, name, columns, types, rowSecurity],
  );
  const readOnly = disabled || types.length === 0;

  const updateColumn = (index: number, next: NewTableColumn) =>
    setColumns((prev) => prev.map((c, i) => (i === index ? next : c)));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || readOnly) return;
    setShowErrors(true);
    setSubmitError(null);
    if (!valid || !sql) return;
    setSubmitting(true);
    try {
      const result = await onExecute(sql);
      if (result.error) {
        setSubmitError(result.error);
        return;
      }
      onCreated?.({ schema, name: name.trim() });
      setName("");
      setColumns(initialColumns(dialect));
      setRowSecurity(true);
      setShowErrors(false);
    } catch (error: unknown) {
      setSubmitError(
        error instanceof Error ? error.message : t("schema.createTable.failed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex-1 flex flex-col h-full bg-background overflow-hidden font-sans text-foreground"
    >
      <div className="p-4 bg-card border-b border-border flex items-center justify-between shrink-0 gap-3">
        <div className="flex items-center gap-3 font-label min-w-0">
          <Table2 className="w-5 h-5 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-foreground">
              {t("schema.createTable.heading")}
            </div>
            <div className="text-xs text-muted-foreground">
              {t("schema.createTable.subtitle")}
            </div>
          </div>
        </div>
        <button
          type="submit"
          disabled={submitting || readOnly || (showErrors && !valid)}
          className="pressable flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:opacity-90 text-primary-foreground font-bold text-xs shadow-md transition-colors disabled:opacity-50 shrink-0"
        >
          <Check className="w-4 h-4" />
          <span>{submitting ? t("schema.createTable.creating") : t("schema.createTable.create")}</span>
        </button>
      </div>

      {submitError && (
        <ErrorNotice message={submitError} className="px-4 py-2 text-[0.6875rem] font-label border-b bg-rose-500/10 text-rose-300 border-rose-500/20" />
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-[12rem_1fr] gap-3 max-w-2xl">
          <div>
            <label className={labelClass} htmlFor="new-table-schema">
              {t("common.terms.schema")}
            </label>
            <Select
              id="new-table-schema"
              className="font-mono"
              value={schema}
              disabled={readOnly}
              aria-label={t("common.terms.schema")}
              options={schemas.map((s) => ({ value: s, label: s }))}
              onChange={setSchema}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="new-table-name">
              {t("schema.createTable.tableName")}
            </label>
            <input
              id="new-table-name"
              type="text"
              autoFocus
              value={name}
              disabled={readOnly}
              placeholder={t("schema.createTable.tablePlaceholder")}
              onChange={(event) => setName(event.target.value)}
              className={inputClass}
            />
            {showErrors && validation.table && (
              <div className="mt-1 text-[0.6875rem] text-rose-300">
                {validation.table}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className={labelClass}>{t("schema.createTable.columns")}</div>
            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                setColumns((prev) => [...prev, emptyNewTableColumn()])
              }
              className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background hover:bg-accent border border-border text-xs font-medium disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t("schema.addColumn")}</span>
            </button>
          </div>
          {showErrors && validation.form && (
            <div className="text-[0.6875rem] text-rose-300">{validation.form}</div>
          )}

          {columns.map((column, index) => {
            const errors = showErrors ? (validation.columns[index] ?? {}) : {};
            return (
              <div
                key={index}
                className="rounded-xl border border-border bg-card p-3 space-y-3"
              >
                <div className="flex items-end gap-3">
                  <div className="flex-1 min-w-0">
                    <label
                      className={labelClass}
                      htmlFor={`new-column-name-${index}`}
                    >
                      {t("schema.columnFields.name")}
                    </label>
                    <input
                      id={`new-column-name-${index}`}
                      type="text"
                      value={column.name}
                      disabled={readOnly}
                      placeholder={t("schema.columnFields.namePlaceholder")}
                      onChange={(event) =>
                        updateColumn(index, {
                          ...column,
                          name: event.target.value,
                        })
                      }
                      className={inputClass}
                    />
                    {errors.name && (
                      <div className="mt-1 text-[0.6875rem] text-rose-300">
                        {errors.name}
                      </div>
                    )}
                  </div>
                  <label className="flex items-center gap-2 text-xs font-label pb-2.5 shrink-0">
                    <Checkbox
                      checked={column.primaryKey}
                      aria-label={t("schema.createTable.primaryKey")}
                      onCheckedChange={(checked) =>
                        updateColumn(index, {
                          ...column,
                          primaryKey: checked,
                          nullable: checked ? false : column.nullable,
                        })
                      }
                    />
                    {t("schema.createTable.primaryKey")}
                  </label>
                  <button
                    type="button"
                    disabled={readOnly || columns.length === 1}
                    onClick={() =>
                      setColumns((prev) => prev.filter((_, i) => i !== index))
                    }
                    aria-label={t("schema.createTable.removeColumn")}
                    className="p-2 mb-0.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-rose-300 disabled:opacity-40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <ColumnDraftFields
                  draft={column}
                  types={types}
                  tables={tables}
                  onDeleteActions={dialectModule(dialect)?.foreignKeyActions}
                  errors={errors}
                  disabled={readOnly || submitting}
                  showName={false}
                  presets={dialectModule(dialect)?.defaultPresets}
                  onChange={(next) =>
                    updateColumn(index, { ...next, primaryKey: column.primaryKey })
                  }
                />
              </div>
            );
          })}
        </div>

        {accessDdlFor(dialect) && (
          <label className="flex items-center gap-2 text-xs font-label">
            <Checkbox
              checked={rowSecurity}
              onCheckedChange={setRowSecurity}
              aria-label={t("schema.createTable.rowSecurity")}
            />
            {t("schema.createTable.rowSecurity")}
          </label>
        )}

        <div className="rounded-xl bg-background border border-primary/20 p-2.5 space-y-1">
          <div className="text-[0.625rem] font-bold uppercase tracking-wider text-primary">
            {t("viewDesigner.sqlPreview")}
          </div>
          <pre className={`text-[0.6875rem] ${sql ? "font-mono" : "font-label"} text-foreground/90 whitespace-pre-wrap break-all leading-relaxed select-text`}>
            {sql || t("schema.createTable.preview")}
          </pre>
        </div>
      </div>
    </form>
  );
};

// A database name cannot contain a null character, so this never collides with a real one.
const NEW_DATABASE = "\0new";

const CollectionDesigner: React.FC<{
  tabId?: string;
  disabled?: boolean;
  mode: CollectionDesignerMode;
}> = ({ tabId, disabled, mode }) => {
  const { t } = useI18n();
  const { databases, onCreate } = mode;
  const [choice, setChoice] = useTabFormState(
    tabId,
    "database",
    databases[0] ?? NEW_DATABASE,
  );
  const [newDatabase, setNewDatabase] = useTabFormState(tabId, "newDatabase", "");
  const [name, setName] = useTabFormState(tabId, "name", "");
  const [fields, setFields] = useTabFormState<ValidatorField[]>(tabId, "fields", []);
  const [reject, setReject] = useTabFormState(tabId, "reject", false);
  const [showErrors, setShowErrors] = useTabFormState(tabId, "showErrors", false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const databaseOptions = useMemo(
    () => [
      ...databases.map((database) => ({ value: database, label: database })),
      { value: NEW_DATABASE, label: t("schema.createCollection.newDatabase") },
    ],
    [databases, t],
  );
  const creatingDatabase = choice === NEW_DATABASE;
  const database = creatingDatabase ? newDatabase.trim() : choice;
  const databaseError = validateDatabaseName(database, t);
  const nameError = validateCollectionName(name.trim(), t);
  const rowErrors = useMemo(() => fieldErrors(fields), [fields]);
  const valid =
    !databaseError && !nameError && rowErrors.every((error) => error === null);
  const validator = useMemo(
    () => validatorFromFields(fields, reject),
    [fields, reject],
  );
  const readOnly = Boolean(disabled);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || readOnly) return;
    setShowErrors(true);
    setSubmitError(null);
    if (!valid) return;
    setSubmitting(true);
    try {
      const result = await onCreate(database, name.trim(), validator);
      if (result.error) {
        setSubmitError(result.error);
        return;
      }
      setName("");
      setFields([]);
      setReject(false);
      setShowErrors(false);
      if (creatingDatabase) {
        setChoice(database);
        setNewDatabase("");
      }
    } catch (error: unknown) {
      setSubmitError(
        error instanceof Error ? error.message : t("schema.createCollection.failed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex-1 flex flex-col h-full bg-background overflow-hidden font-sans text-foreground"
    >
      <div className="p-4 bg-card border-b border-border flex items-center justify-between shrink-0 gap-3">
        <div className="flex items-center gap-3 font-label min-w-0">
          <Table2 className="w-5 h-5 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-foreground">
              {t("schema.createCollection.heading")}
            </div>
            <div className="text-xs text-muted-foreground">
              {t("schema.createCollection.subtitle")}
            </div>
          </div>
        </div>
        <button
          type="submit"
          disabled={submitting || readOnly || (showErrors && !valid)}
          className="pressable flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:opacity-90 text-primary-foreground font-bold text-xs shadow-md transition-colors disabled:opacity-50 shrink-0"
        >
          <Check className="w-4 h-4" />
          <span>{submitting ? t("schema.createTable.creating") : t("schema.createCollection.create")}</span>
        </button>
      </div>

      {submitError && (
        <ErrorNotice message={submitError} className="px-4 py-2 text-[0.6875rem] font-label border-b bg-rose-500/10 text-rose-300 border-rose-500/20" />
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-[12rem_1fr] gap-3 max-w-2xl">
          <div>
            <label className={labelClass} htmlFor="new-collection-database">
              {t("schema.createCollection.database")}
            </label>
            <Select
              id="new-collection-database"
              className="font-mono"
              value={choice}
              disabled={readOnly}
              aria-label={t("schema.createCollection.database")}
              searchable={databases.length > 8}
              options={databaseOptions}
              onChange={setChoice}
            />
            {creatingDatabase && (
              <input
                type="text"
                value={newDatabase}
                disabled={readOnly}
                placeholder={t("schema.createCollection.databasePlaceholder")}
                aria-label={t("schema.createCollection.newDatabaseName")}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                onChange={(event) => setNewDatabase(event.target.value)}
                className={`${inputClass} mt-1.5`}
              />
            )}
            {showErrors && databaseError && (
              <div className="mt-1 text-[0.6875rem] text-rose-300">{databaseError}</div>
            )}
          </div>
          <div>
            <label className={labelClass} htmlFor="new-collection-name">
              {t("schema.createCollection.collectionName")}
            </label>
            <input
              id="new-collection-name"
              type="text"
              autoFocus
              value={name}
              disabled={readOnly}
              placeholder={t("schema.createCollection.collectionPlaceholder")}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(event) => setName(event.target.value)}
              className={inputClass}
            />
            {showErrors && nameError && (
              <div className="mt-1 text-[0.6875rem] text-rose-300">{nameError}</div>
            )}
          </div>
        </div>

        <ValidatorFieldsEditor
          idPrefix="new-collection"
          fields={fields}
          reject={reject}
          disabled={readOnly}
          showErrors={showErrors}
          onFieldsChange={setFields}
          onRejectChange={setReject}
        />

        <div className="rounded-xl bg-background border border-primary/20 p-2.5 space-y-1">
          <div className="text-[0.625rem] font-bold uppercase tracking-wider text-primary">
            {t("schema.createCollection.validationPreview")}
          </div>
          <pre className={`text-[0.6875rem] ${validator ? "font-mono" : "font-label"} text-foreground/90 whitespace-pre-wrap break-all leading-relaxed select-text`}>
            {validator
              ? `{ "$jsonSchema": ${validator.schema} }\nvalidationLevel: ${validator.level}\nvalidationAction: ${validator.action}`
              : t("schema.createCollection.noFields")}
          </pre>
        </div>
      </div>
    </form>
  );
};
