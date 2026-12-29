import React, { useEffect, useMemo, useState } from "react";
import { OverlayPresence } from "../ui/OverlayPresence";
import { Modal, ModalPanel } from "../ui/Modal";
import { AlertTriangle, Check, Pencil, X } from "lucide-react";
import { ErrorNotice } from "../ui/ErrorNotice";
import { dialectModule, type ColumnTypeDef } from "@db/database";
import type { ColumnDefinition, DatabaseDialect, TableSchema } from "../../types";
import { tableDdlFor } from "../../lib/ddl/registry";
import {
  alterWarnings,
  draftFromColumn,
  validateColumnDraft,
  type ColumnDraft,
} from "../../lib/schemaChange";
import { ColumnDraftFields } from "./ColumnDraftFields";
import { useI18n } from "../../i18n";
import { useWorkspaceCovered } from "../../lib/settings/workspaceCovered";

interface EditColumnModalProps {
  isOpen: boolean;
  dialect: DatabaseDialect;
  table: TableSchema;
  tables: TableSchema[];
  types: ColumnTypeDef[];
  column: ColumnDefinition | null;
  disabled?: boolean;
  onClose: () => void;
  onExecute: (sql: string) => Promise<{ error?: string }>;
}

const EditColumnModalBody: React.FC<EditColumnModalProps> = ({
  isOpen,
  dialect,
  table,
  tables,
  types,
  column,
  disabled,
  onClose,
  onExecute,
}) => {
  const { t } = useI18n();
  const [draft, setDraft] = useState<ColumnDraft>(() =>
    column
      ? draftFromColumn(column, types)
      : draftFromColumn({ name: "", type: "text" }, types),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen || !column) return;
    setDraft(draftFromColumn(column, types));
    setErrors({});
    setSubmitError(null);
    setSubmitting(false);
  }, [isOpen, column]);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (!isOpen || covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, covered, onClose]);

  const sql = useMemo(
    () =>
      column
        ? (tableDdlFor(dialect)?.buildAlterColumnSql(table, column, draft, types) ?? "")
        : "",
    [dialect, table, column, draft, types],
  );
  const warnings = useMemo(
    () => (column ? alterWarnings(column, draft, types, t) : []),
    [column, draft, types, t],
  );
  const draftErrors = column
    ? validateColumnDraft(draft, table, types, { excludeName: column.name, tables }, t)
    : {};
  const valid =
    column != null && column.generated == null && Object.keys(draftErrors).length === 0;

  if (!isOpen || !column) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || disabled || !sql) return;
    const nextErrors = validateColumnDraft(draft, table, types, {
      excludeName: column.name,
      tables,
    }, t);
    setErrors(nextErrors);
    setSubmitError(null);
    if (Object.keys(nextErrors).length > 0) return;
    setSubmitting(true);
    try {
      const result = await onExecute(sql);
      if (result.error) {
        setSubmitError(result.error);
        return;
      }
      onClose();
    } catch (error: unknown) {
      setSubmitError(
        error instanceof Error ? error.message : t("schema.editColumn.failed"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal>
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-column-title"
        className="w-full max-w-xl max-h-[90vh] bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-background/60 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Pencil className="w-4 h-4 text-primary shrink-0" />
            <span
              id="edit-column-title"
              className="font-label text-xs font-bold text-foreground truncate"
            >
              {t("schema.editColumn.title", { name: column.name })}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t("schema.editColumn.close")}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {submitError && (
          <ErrorNotice message={submitError} className="field-message px-4 py-2 text-[0.6875rem] font-label border-b bg-rose-500/10 text-rose-300 border-rose-500/20" />
        )}

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <p className="text-[0.6875rem] text-muted-foreground font-label leading-relaxed">
              {t("schema.editColumn.hint")}
            </p>
            {warnings.length > 0 && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[0.6875rem] font-label space-y-1">
                {warnings.map((warning) => (
                  <div key={warning} className="flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{warning}</span>
                  </div>
                ))}
              </div>
            )}
            {column.generated != null && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[0.6875rem] font-label">
                {t("schema.editColumn.generated")}
              </div>
            )}
            <ColumnDraftFields
              draft={draft}
              types={types}
              tables={tables}
              errors={
                draftErrors.foreignKey
                  ? { ...errors, foreignKey: draftErrors.foreignKey }
                  : errors
              }
              disabled={disabled || submitting || column.generated != null}
              onDeleteActions={dialectModule(dialect)?.foreignKeyActions}
              presets={dialectModule(dialect)?.defaultPresets}
              onChange={(next) => {
                setDraft(next);
                setErrors({});
              }}
            />
          </div>

          <footer className="px-4 py-3 border-t border-border bg-background/60 space-y-2.5 shrink-0">
            <div className="rounded-xl bg-background border border-primary/20 p-2.5 space-y-1">
              <div className="text-[0.625rem] font-bold uppercase tracking-wider text-primary">
                {t("viewDesigner.sqlPreview")}
              </div>
              <pre className={`text-data-sm ${sql ? "font-mono" : "font-label"} text-foreground/90 whitespace-pre-wrap break-all leading-relaxed max-h-28 overflow-y-auto`}>
                {sql || t("viewDesigner.noChanges")}
              </pre>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="pressable px-3 py-1.5 rounded-lg hover:bg-accent text-muted-foreground text-xs transition-colors"
              >
                {t("common.actions.cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting || disabled || !valid || !sql}
                className="pressable flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-primary hover:opacity-90 text-primary-foreground text-xs font-semibold shadow-md transition-colors disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{submitting ? t("schema.staging") : t("schema.editColumn.stage")}</span>
              </button>
            </div>
          </footer>
        </form>
      </ModalPanel>
    </Modal>
  );
};

export const EditColumnModal: React.FC<EditColumnModalProps> = (props) => (
  <OverlayPresence isOpen={Boolean(props.isOpen && props.column)}>
    <EditColumnModalBody {...props} />
  </OverlayPresence>
);
