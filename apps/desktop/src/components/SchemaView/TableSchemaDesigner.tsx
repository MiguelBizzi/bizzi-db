import React, { useEffect, useMemo, useState } from "react";
import { columnTypesFor } from "@db/database";
import type {
  ColumnDefinition,
  DatabaseDialect,
  IndexDefinition,
  TableSchema,
} from "../../types";
import {
  ChevronRight,
  Edit3,
  Key,
  ListTree,
  Lock,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { tableStatParts } from "../../lib/format";
import { accessDdlFor, tableDdlFor } from "../../lib/ddl/registry";
import { dialectModule } from "@db/database";
import { objectDdlFor } from "../../lib/ddl/registry";
import {
  describeIndex,
  formatIndexSize,
  indexInsights,
} from "../../lib/indexInsights";
import { useMenuModalGate } from "../../lib/commands/useMenuModalGate";
import { useI18n } from "../../i18n";
import { SqlCodeViewer } from "../SqlEditor/SqlCodeViewer";
import {
  columnAddKey,
  columnChangeKey,
  indexChangeKey,
  type StagedSchemaChange,
} from "../../lib/schemaQueue";
import { AddColumnDrawer } from "./AddColumnDrawer";
import { EditColumnModal } from "./EditColumnModal";
import { DeleteColumnModal } from "./DeleteColumnModal";
import { IndexDrawer } from "./IndexDrawer";
import { DropIndexModal } from "./DropIndexModal";
import { PoliciesPanel } from "./PoliciesPanel";
import { shortcutLabel } from "../../lib/commands/shortcutLabel";
import { ReadOnlyNotice } from "../ui/ReadOnlyNotice";
import { managedByMessage } from "../../lib/schemaScope";

const BADGE = "px-1.5 py-0.5 rounded border text-[0.625rem] whitespace-nowrap";
const PENDING_BADGE = `${BADGE} font-label bg-amber-500/10 text-amber-400 border-amber-500/30`;
const SQL_TOKEN = {
  primaryKey: "PK",
  foreignKey: "FK",
  notNull: "NOT NULL",
  unique: "UNIQUE",
  uniqueConstraint: "UNIQUE CONSTRAINT",
  exclude: "EXCLUDE",
} as const;
const CONSTRAINT_BADGE = {
  primary: { token: SQL_TOKEN.primaryKey, className: "bg-amber-500/10 text-amber-400 border-amber-500/30" },
  unique: { token: SQL_TOKEN.uniqueConstraint, className: "bg-purple-500/10 text-purple-400 border-purple-500/30" },
  exclusion: { token: SQL_TOKEN.exclude, className: "bg-purple-500/10 text-purple-400 border-purple-500/30" },
} as const;

function keyLabel(index: IndexDefinition): string {
  if (!index.keys?.length) return index.columns.join(", ");
  return index.keys
    .map((key) => {
      const base = key.isExpression ? `(${key.expression})` : key.expression;
      const nulls =
        key.nullsFirst === undefined ? "" : key.nullsFirst ? " NULLS FIRST" : " NULLS LAST";
      return `${base}${key.descending ? " DESC" : ""}${nulls}`;
    })
    .join(", ");
}

interface TableSchemaDesignerProps {
  table: TableSchema;
  tables: TableSchema[];
  dialect: DatabaseDialect;
  disabled?: boolean;
  serverVersionNum?: number;
  newIndexRequested?: boolean;
  newIndexColumns?: string[];
  onNewIndexRequestHandled?: () => void;
  onExecute: (sql: string) => Promise<{ error?: string }>;
  onStage: (change: StagedSchemaChange) => void;
  stagedKeys?: ReadonlySet<string>;
  stagedChanges: StagedSchemaChange[];
  onUnstage: (key: string) => void;
  onNewPolicy: (table: TableSchema) => void;
}

export const TableSchemaDesigner: React.FC<TableSchemaDesignerProps> = ({
  table,
  tables,
  dialect,
  disabled,
  serverVersionNum,
  newIndexRequested,
  newIndexColumns,
  onNewIndexRequestHandled,
  onExecute,
  onStage,
  stagedKeys,
  stagedChanges,
  onUnstage,
  onNewPolicy,
}) => {
  const { t, format, systemFormat } = useI18n();
  const [activeTab, setActiveTab] = useState<
    "columns" | "indexes" | "policies" | "ddl"
  >("columns");
  const [indexEditor, setIndexEditor] = useState<
    { index: IndexDefinition | null; columns?: string[] } | null
  >(null);
  const [dropIndex, setDropIndex] = useState<IndexDefinition | null>(null);
  const [expandedIndex, setExpandedIndex] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editColumn, setEditColumn] = useState<ColumnDefinition | null>(null);
  const [deleteColumn, setDeleteColumn] = useState<ColumnDefinition | null>(
    null,
  );
  const types = useMemo(() => columnTypesFor(dialect) ?? [], [dialect]);
  const platformOwned = Boolean(table.managed);
  const readOnly = platformOwned || Boolean(table.isView) || disabled || types.length === 0;
  const columns = table.columns;
  const indexes = table.indexes;
  const objectDdl = objectDdlFor(dialect);
  const tableName = `${table.schema}.${table.name}`;
  const hasPolicies = !table.isView && Boolean(accessDdlFor(dialect));
  // Indexes can be managed on tables and materialized views, but the schema
  // doesn't tell the two kinds of view apart, so views stay read-only here.
  const indexesReadOnly = platformOwned || Boolean(table.isView) || disabled || !objectDdl;
  const insights = useMemo(
    () =>
      indexInsights(table, {
        invalidIndexes: dialectModule(dialect)?.capabilities.invalidIndexes !== false,
      }, t, format),
    [table, dialect, t, format],
  );

  useEffect(() => {
    if (!newIndexRequested) return;
    setActiveTab("indexes");
    if (!indexesReadOnly) setIndexEditor({ index: null, columns: newIndexColumns });
    onNewIndexRequestHandled?.();
  }, [newIndexRequested, newIndexColumns, indexesReadOnly, onNewIndexRequestHandled]);

  useMenuModalGate(
    `schema:${table.id}`,
    addOpen ||
      editColumn != null ||
      deleteColumn != null ||
      indexEditor != null ||
      dropIndex != null,
  );

  const tabClass = (id: typeof activeTab) =>
    `flex-1 py-2.5 px-4 font-semibold border-b-2 transition-colors ${
      activeTab === id
        ? "border-primary text-primary"
        : "border-transparent text-muted-foreground hover:text-foreground"
    }`;

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden font-sans select-none text-foreground">
      <div className="p-4 bg-card border-b border-border flex items-center justify-between shrink-0 gap-3">
        <div className="flex items-center gap-3 font-label min-w-0">
          <Edit3 className="w-5 h-5 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-foreground truncate">
              {t("schema.designer.title", { name: tableName })}
            </div>
            <div className="text-xs font-mono text-muted-foreground">
              {[
                table.isView
                  ? t("schema.designer.viewReadOnly")
                  : t("schema.designer.schemaOf", { schema: table.schema }),
                ...tableStatParts(table, t, format, systemFormat),
              ].join(" • ")}
            </div>
          </div>
        </div>
        {activeTab === "policies" ? (
          <button
            type="button"
            disabled={disabled}
            title={shortcutLabel("file.newPolicy")}
            onClick={() => onNewPolicy(table)}
            className="pressable flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:opacity-90 text-primary-foreground font-bold text-xs shadow-md transition-colors disabled:opacity-50 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t("schema.policies.newPolicy")}</span>
          </button>
        ) : platformOwned ? null : activeTab === "indexes" ? (
          <button
            type="button"
            disabled={indexesReadOnly}
            onClick={() => setIndexEditor({ index: null })}
            className="pressable flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:opacity-90 text-primary-foreground font-bold text-xs shadow-md transition-colors disabled:opacity-50 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t("schema.designer.newIndex")}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={readOnly}
            onClick={() => setAddOpen(true)}
            className="pressable flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:opacity-90 text-primary-foreground font-bold text-xs shadow-md transition-colors disabled:opacity-50 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t("schema.addColumn")}</span>
          </button>
        )}
      </div>

      {platformOwned && <ReadOnlyNotice message={managedByMessage(dialect, t)} />}

      <div className="flex w-full border-b border-border bg-background font-label text-xs">
        <button
          type="button"
          onClick={() => setActiveTab("columns")}
          className={tabClass("columns")}
        >
          {t("schema.designer.tabs.columns", { count: String(columns.length) })}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("indexes")}
          className={tabClass("indexes")}
        >
          {t("schema.designer.tabs.indexes", { count: String(indexes.length) })}
        </button>
        {hasPolicies && (
          <button
            type="button"
            onClick={() => setActiveTab("policies")}
            className={tabClass("policies")}
          >
            {table.policies
              ? t("schema.designer.tabs.policiesCount", { count: String(table.policies.length) })
              : t("schema.designer.tabs.policies")}
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab("ddl")}
          className={tabClass("ddl")}
        >
          {t("schema.designer.tabs.ddl")}
        </button>
      </div>

      <div className="flex-1 overflow-auto p-4">
        {activeTab === "columns" && (
          <div className="font-label text-xs">
            <div className="border border-border rounded-xl overflow-hidden bg-card">
              <table className="w-full text-left border-collapse">
                <thead className="bg-background border-b border-border">
                  <tr>
                    <th className="p-3">{t("schema.designer.columnHead.name")}</th>
                    <th className="p-3">{t("schema.designer.columnHead.type")}</th>
                    <th className="p-3">{t("schema.designer.columnHead.attributes")}</th>
                    <th className="p-3">{t("schema.designer.columnHead.default")}</th>
                    <th className="p-3 text-right">{t("schema.designer.columnHead.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono">
                  {columns.map((column) => (
                    <tr
                      key={column.name}
                      className="hover:bg-accent/60 transition-colors"
                    >
                      <td className="p-3 font-bold text-foreground">
                        <span className="inline-flex items-center gap-2">
                          {column.isPrimary && (
                            <Key className="w-3.5 h-3.5 text-amber-400" />
                          )}
                          <span>{column.name}</span>
                          {stagedKeys?.has(columnChangeKey(table, column.name)) && (
                            <span className={PENDING_BADGE} title={t("schema.designer.pendingColumn")}>
                              {t("schema.designer.pendingBadge")}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="p-3 text-primary">{column.type}</td>
                      <td className="p-3 space-x-1">
                        {column.isPrimary && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/30 text-[0.625rem]">
                            {SQL_TOKEN.primaryKey}
                          </span>
                        )}
                        {column.isNullable === false && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/30 text-[0.625rem]">
                            {SQL_TOKEN.notNull}
                          </span>
                        )}
                        {column.isUnique && (
                          <span className="px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 border border-purple-500/30 text-[0.625rem]">
                            {SQL_TOKEN.unique}
                          </span>
                        )}
                        {column.foreignKey && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/30 text-[0.625rem]">
                            {SQL_TOKEN.foreignKey}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-muted-foreground font-mono">
                        {column.defaultValue || "—"}
                      </td>
                      <td className="p-3 text-right">
                        {!platformOwned && (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => setEditColumn(column)}
                              className="p-1 hover:bg-muted text-muted-foreground hover:text-foreground rounded transition-colors disabled:opacity-40"
                              aria-label={t("schema.designer.editItem", { name: column.name })}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {!column.isPrimary && (
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() => setDeleteColumn(column)}
                                className="p-1 hover:bg-muted text-muted-foreground hover:text-destructive rounded transition-colors disabled:opacity-40"
                                aria-label={t("schema.designer.deleteItem", { name: column.name })}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "indexes" && (
          <div className="font-label text-xs">
            {indexes.length === 0 ? (
              <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground space-y-2">
                <ListTree className="w-6 h-6 mx-auto opacity-60" />
                <div>{t("schema.designer.noIndexes")}</div>
                <div className="text-[0.6875rem]">
                  {t("schema.designer.noIndexesHint")}
                </div>
              </div>
            ) : (
              <div className="border border-border rounded-xl overflow-hidden bg-card">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-background border-b border-border">
                    <tr>
                      <th className="p-3 w-6" aria-label={t("schema.designer.indexHead.expand")} />
                      <th className="p-3">{t("schema.designer.indexHead.name")}</th>
                      <th className="p-3">{t("schema.designer.indexHead.keys")}</th>
                      <th className="p-3">{t("schema.designer.indexHead.method")}</th>
                      <th className="p-3 text-right">{t("schema.designer.indexHead.size")}</th>
                      <th className="p-3 text-right">{t("schema.designer.indexHead.scans")}</th>
                      <th className="p-3 text-right">{t("schema.designer.columnHead.actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono">
                    {indexes.map((index) => {
                      const expanded = expandedIndex === index.name;
                      const notes = insights.get(index.name) ?? [];
                      const managed = index.constraint;
                      const lockedReason = managed
                        ? t("schema.designer.managedBy", { name: managed.name })
                        : undefined;
                      return (
                        <React.Fragment key={index.name}>
                          <tr
                            className="hover:bg-accent/60 transition-colors cursor-pointer"
                            onClick={() => setExpandedIndex(expanded ? null : index.name)}
                          >
                            <td className="p-3 text-muted-foreground">
                              <ChevronRight
                                className={`w-3.5 h-3.5 transition-transform ${expanded ? "rotate-90" : ""}`}
                              />
                            </td>
                            <td className="p-3">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-foreground">{index.name}</span>
                                {stagedKeys?.has(indexChangeKey(table, index.name)) && (
                                  <span className={PENDING_BADGE} title={t("schema.designer.pendingIndex")}>
                                    {t("schema.designer.pendingBadge")}
                                  </span>
                                )}
                                {managed && (
                                  <span className={`${BADGE} ${CONSTRAINT_BADGE[managed.kind].className}`}>
                                    {CONSTRAINT_BADGE[managed.kind].token}
                                  </span>
                                )}
                                {index.isUnique && !managed && (
                                  <span className={`${BADGE} bg-emerald-500/10 text-emerald-400 border-emerald-500/30`}>
                                    {SQL_TOKEN.unique}
                                  </span>
                                )}
                                {index.predicate && (
                                  <span className={`${BADGE} bg-sky-500/10 text-sky-400 border-sky-500/30 font-label`}>
                                    {t("schema.designer.partial")}
                                  </span>
                                )}
                                {notes.map((note) => (
                                  <span
                                    key={note.kind}
                                    title={note.message}
                                    className={`${BADGE} font-label ${
                                      note.kind === "invalid"
                                        ? "bg-rose-500/10 text-rose-400 border-rose-500/30"
                                        : "bg-amber-500/10 text-amber-400 border-amber-500/30"
                                    }`}
                                  >
                                    {note.label.toUpperCase()}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="p-3 text-primary">
                              {keyLabel(index)}
                              {index.includeColumns && index.includeColumns.length > 0 && (
                                <span className="text-muted-foreground">
                                  {" "}
                                  {`INCLUDE (${index.includeColumns.join(", ")})`}
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-muted-foreground">{index.type}</td>
                            <td className="p-3 text-right text-muted-foreground tabular-nums">
                              {index.sizeBytes != null ? formatIndexSize(index.sizeBytes, format) : "—"}
                            </td>
                            <td className="p-3 text-right text-muted-foreground tabular-nums">
                              {index.scans != null ? systemFormat.number(index.scans) : "—"}
                            </td>
                            <td className="p-3 text-right" onClick={(event) => event.stopPropagation()}>
                              <div className="inline-flex items-center gap-1">
                                {managed ? (
                                  <span
                                    className="p-1 text-muted-foreground"
                                    title={t("schema.designer.managedTitle", { name: managed.name })}
                                    aria-label={lockedReason}
                                  >
                                    <Lock className="w-3.5 h-3.5" />
                                  </span>
                                ) : platformOwned ? null : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={indexesReadOnly}
                                      onClick={() => setIndexEditor({ index })}
                                      className="p-1 hover:bg-muted text-muted-foreground hover:text-foreground rounded transition-colors disabled:opacity-40"
                                      aria-label={t("schema.designer.editItem", { name: index.name })}
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={indexesReadOnly}
                                      onClick={() => setDropIndex(index)}
                                      className="p-1 hover:bg-muted text-muted-foreground hover:text-destructive rounded transition-colors disabled:opacity-40"
                                      aria-label={t("schema.designer.deleteItem", { name: index.name })}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                          {expanded && (
                            <tr className="bg-background/40">
                              <td />
                              <td colSpan={6} className="p-3 pt-1 space-y-2">
                                <p className="text-muted-foreground font-sans text-xs">
                                  {describeIndex(index, t)}
                                  {managed && ` ${t("schema.designer.managedNote", { name: managed.name })}`}
                                </p>
                                {notes.map((note) => (
                                  <p
                                    key={note.kind}
                                    className={`font-sans text-xs ${
                                      note.kind === "invalid" ? "text-rose-300" : "text-amber-300"
                                    }`}
                                  >
                                    <span className="font-bold">{note.label}:</span> {note.message}
                                  </p>
                                ))}
                                {index.definition && (
                                  <div className="rounded-lg border border-border bg-card overflow-hidden">
                                    <SqlCodeViewer
                                      value={`${index.definition};`}
                                      dialect={dialect}
                                      lineNumbers={false}
                                      aria-label={t("schema.designer.definitionLabel", { name: index.name })}
                                    />
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {indexes.some((index) => index.scans != null) && (
              <p className="mt-2 text-[0.625rem] text-muted-foreground font-sans">
                {t("schema.designer.scansNote", { engine: dialectModule(dialect)?.label ?? dialect })}
              </p>
            )}
          </div>
        )}

        {activeTab === "policies" && (
          <PoliciesPanel
            table={table}
            dialect={dialect}
            disabled={disabled}
            stagedChanges={stagedChanges}
            onStage={onStage}
            onUnstage={onUnstage}
          />
        )}

        {activeTab === "ddl" && (
          <div className="font-mono text-data">
            <pre className="p-4 bg-card border border-border rounded-xl text-foreground overflow-x-auto leading-relaxed">
              {tableDdlFor(dialect)?.buildTableDdlPreview(table)}
            </pre>
          </div>
        )}
      </div>

      <AddColumnDrawer
        isOpen={addOpen}
        dialect={dialect}
        table={table}
        tables={tables}
        types={types}
        disabled={disabled}
        onClose={() => setAddOpen(false)}
        onExecute={async (sql, columnName) => {
          onStage({
            key: columnAddKey(table, columnName),
            objectKind: "column",
            action: "add",
            schema: table.schema,
            name: columnName,
            parent: `${table.schema}.${table.name}`,
            title: t("schema.staged.addColumn", { name: columnName, table: table.name }),
            sql,
            transactional: dialectModule(dialect)?.capabilities.transactionalDdl !== false,
            warnings: [],
          });
          return {};
        }}
      />
      <EditColumnModal
        isOpen={editColumn != null}
        dialect={dialect}
        table={table}
        tables={tables}
        types={types}
        column={editColumn}
        disabled={disabled}
        onClose={() => setEditColumn(null)}
        onExecute={async (sql) => {
          if (!editColumn) return {};
          onStage({
            key: columnChangeKey(table, editColumn.name),
            objectKind: "column",
            action: "alter",
            schema: table.schema,
            name: editColumn.name,
            parent: `${table.schema}.${table.name}`,
            title: t("schema.staged.editColumn", { name: editColumn.name, table: table.name }),
            sql,
            transactional: dialectModule(dialect)?.capabilities.transactionalDdl !== false,
            warnings: [],
          });
          return {};
        }}
      />
      <IndexDrawer
        isOpen={indexEditor != null}
        table={table}
        tables={tables}
        dialect={dialect}
        serverVersionNum={serverVersionNum}
        index={indexEditor?.index ?? null}
        columns={indexEditor?.columns}
        disabled={disabled}
        onClose={() => setIndexEditor(null)}
        onExecute={onExecute}
        onStage={onStage}
      />
      <DropIndexModal
        isOpen={dropIndex != null}
        table={table}
        dialect={dialect}
        index={dropIndex}
        disabled={disabled}
        onClose={() => setDropIndex(null)}
        onStage={onStage}
      />
      <DeleteColumnModal
        isOpen={deleteColumn != null}
        dialect={dialect}
        table={table}
        column={deleteColumn}
        disabled={disabled}
        onClose={() => setDeleteColumn(null)}
        onExecute={async (sql) => {
          if (!deleteColumn) return {};
          onStage({
            key: columnChangeKey(table, deleteColumn.name),
            objectKind: "column",
            action: "drop",
            schema: table.schema,
            name: deleteColumn.name,
            parent: `${table.schema}.${table.name}`,
            title: t("schema.staged.deleteColumn", { name: deleteColumn.name, table: table.name }),
            sql,
            transactional: dialectModule(dialect)?.capabilities.transactionalDdl !== false,
            warnings: [],
          });
          return {};
        }}
      />
    </div>
  );
};
