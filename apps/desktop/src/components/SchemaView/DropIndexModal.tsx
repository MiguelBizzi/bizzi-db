import React, { useEffect, useState } from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { dialectMeta } from "@db/database";
import type { DatabaseDialect, IndexDefinition, TableSchema } from "../../types";
import { OverlayPresence } from "../ui/OverlayPresence";
import { Modal, ModalPanel } from "../ui/Modal";
import { Checkbox } from "../ui/Checkbox";
import { canConfirmDelete } from "../../lib/schemaChange";
import { useI18n } from "../../i18n";
import { objectDdlFor } from "../../lib/ddl/registry";
import { planScript } from "../../lib/ddl/types";
import { indexChangeKey, stagedFromPlan, type StagedSchemaChange } from "../../lib/schemaQueue";
import { useWorkspaceCovered } from "../../lib/settings/workspaceCovered";

interface DropIndexModalProps {
  isOpen: boolean;
  table: TableSchema;
  dialect: DatabaseDialect;
  index: IndexDefinition | null;
  disabled?: boolean;
  onClose: () => void;
  onStage: (change: StagedSchemaChange) => void;
}

const DropIndexModalBody: React.FC<DropIndexModalProps> = ({
  isOpen,
  table,
  dialect,
  index,
  disabled,
  onClose,
  onStage,
}) => {
  const { t, rich } = useI18n();
  const [typed, setTyped] = useState("");
  const [concurrently, setConcurrently] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTyped("");
    setConcurrently(false);
  }, [isOpen, index?.name]);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (!isOpen || covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, covered, onClose]);

  const ddl = objectDdlFor(dialect);
  if (!isOpen || !index || !ddl) return null;

  const supportsConcurrent = Boolean(dialectMeta(dialect)?.objects.indexes.concurrent);
  const result = ddl.dropIndex(index, table, { concurrently }, t);
  const sql = result.ok ? planScript(result, dialect) : "";
  const matched = canConfirmDelete(typed, index.name);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled || !matched || !result.ok) return;
    onStage(
      stagedFromPlan(result, {
        key: indexChangeKey(table, index.name),
        objectKind: "index",
        action: "drop",
        schema: table.schema,
        name: index.name,
        parent: `${table.schema}.${table.name}`,
        title: t("schema.staged.deleteIndex", { name: index.name }),
      }, dialect),
    );
    onClose();
  };

  return (
    <Modal>
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="drop-index-title"
        className="w-full max-w-md bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-background/60">
          <div className="flex items-center gap-2 min-w-0">
            <Trash2 className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
            <span id="drop-index-title" className="font-label text-xs font-bold text-foreground truncate">
              {t("schema.dropIndex.title")}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t("schema.dropIndex.close")}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          {!result.ok ? (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[0.6875rem] font-label flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{result.reason}</span>
            </div>
          ) : (
            <>
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-[0.6875rem] font-label flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {rich(
                    "schema.dropIndex.warning",
                    { b: (chunk) => <span className="font-mono font-bold">{chunk}</span> },
                    { name: index.name },
                  )}
                </span>
              </div>

              <div>
                <label
                  htmlFor="drop-index-confirm"
                  className="block text-[0.625rem] font-bold tracking-wide text-muted-foreground mb-1"
                >
                  {rich(
                    "schema.typeToConfirm",
                    { code: (chunk) => <span className="font-mono text-foreground normal-case">{chunk}</span> },
                    { name: index.name },
                  )}
                </label>
                <input
                  id="drop-index-confirm"
                  type="text"
                  value={typed}
                  disabled={disabled}
                  onChange={(event) => setTyped(event.target.value)}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full px-3 py-2 bg-background border border-rose-500 rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground outline-none focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-inset focus:ring-rose-500"
                />
              </div>

              {supportsConcurrent && (
                <label className="flex items-start gap-2 text-xs text-foreground cursor-pointer">
                  <span className="mt-0.5">
                    <Checkbox
                      checked={concurrently}
                      onCheckedChange={setConcurrently}
                      aria-label={t("schema.dropIndex.concurrentlyAria")}
                    />
                  </span>
                  <span>
                    <span className="font-mono">{"CONCURRENTLY"}</span>
                    <span className="block text-[0.625rem] text-muted-foreground">
                      {t("schema.dropIndex.concurrentlyHint")}
                    </span>
                  </span>
                </label>
              )}

              <div className="rounded-xl bg-background border border-rose-500/20 p-2.5 space-y-1">
                <div className="text-[0.625rem] font-bold uppercase tracking-wider text-rose-300">
                  {t("viewDesigner.sqlPreview")}
                </div>
                <pre className="text-data-sm font-mono text-foreground/90 whitespace-pre-wrap break-all">
                  {sql}
                </pre>
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="pressable px-3 py-1.5 rounded-lg hover:bg-accent text-muted-foreground text-xs transition-colors"
            >
              {t("common.actions.cancel")}
            </button>
            <button
              type="submit"
              disabled={!matched || disabled || !result.ok}
              className="pressable flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-md transition-colors disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t("schema.stageDelete")}</span>
            </button>
          </div>
        </form>
      </ModalPanel>
    </Modal>
  );
};

export const DropIndexModal: React.FC<DropIndexModalProps> = (props) => (
  <OverlayPresence isOpen={Boolean(props.isOpen && props.index)}>
    <DropIndexModalBody {...props} />
  </OverlayPresence>
);
