import { AlertTriangle, Shield, Trash2 } from "lucide-react";
import { useI18n } from "../../i18n";
import { policyDropChange, rowSecurityLabel, rowSecurityShown, rowSecurityStep } from "../../lib/accessChanges";
import { policyChangeKey, rowSecurityKey, type StagedSchemaChange } from "../../lib/schemaQueue";
import type { DatabaseDialect, TableSchema } from "../../types";
import { Switch } from "../ui/Switch";

const PENDING_BADGE =
  "px-1.5 py-0.5 rounded border text-[0.625rem] font-label whitespace-nowrap bg-amber-500/10 text-amber-400 border-amber-500/30";
const SQL_TOKEN = { using: "USING", withCheck: "WITH CHECK", restrictive: "RESTRICTIVE" } as const;

interface PoliciesPanelProps {
  table: TableSchema;
  dialect: DatabaseDialect;
  disabled?: boolean;
  stagedChanges: StagedSchemaChange[];
  onStage: (change: StagedSchemaChange) => void;
  onUnstage: (key: string) => void;
}

export function PoliciesPanel({ table, dialect, disabled, stagedChanges, onStage, onUnstage }: PoliciesPanelProps) {
  const { t } = useI18n();
  const staged = stagedChanges.find((change) => change.key === rowSecurityKey(table));
  const enabled = rowSecurityShown(table, staged, dialect);
  const switchId = `row-security-${table.id}`;
  const policies = table.policies;

  if (enabled === undefined) {
    return (
      <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground text-xs font-label">
        {t("schema.policies.unknown")}
      </div>
    );
  }

  const toggle = (next: boolean) => {
    const step = rowSecurityStep(table, next, dialect, t);
    if (step.kind === "stage") onStage(step.change);
    else onUnstage(step.key);
  };

  return (
    <div className="space-y-4 font-label text-xs">
      <div className="border border-border rounded-xl bg-card p-3 space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <Shield className="w-4 h-4 text-muted-foreground shrink-0" />
            <label htmlFor={switchId} className="font-bold text-foreground">
              {t("schema.policies.title")}
            </label>
            <span className="text-muted-foreground">
              {rowSecurityLabel(enabled, Boolean(staged), t)}
            </span>
            {staged && (
              <span className={PENDING_BADGE} title={t("schema.policies.pendingSwitch")}>
                {t("schema.designer.pendingBadge")}
              </span>
            )}
          </div>
          <Switch
            id={switchId}
            checked={enabled}
            disabled={disabled || table.managed}
            onCheckedChange={toggle}
          />
        </div>
        {staged?.warnings.map((warning) => (
          <p key={warning} className="flex items-start gap-1.5 text-[0.6875rem] text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{warning}</span>
          </p>
        ))}
      </div>

      {!policies?.length ? (
        <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground">
          {t("schema.policies.none")}
        </div>
      ) : (
        <div className="border border-border rounded-xl overflow-x-auto bg-card">
          <table className="w-full text-left border-collapse">
            <thead className="bg-background border-b border-border">
              <tr>
                <th className="p-3">{t("schema.policies.name")}</th>
                <th className="p-3">{t("schema.policies.command")}</th>
                <th className="p-3">{t("schema.policies.roles")}</th>
                <th className="p-3 font-mono">{SQL_TOKEN.using}</th>
                <th className="p-3 font-mono">{SQL_TOKEN.withCheck}</th>
                <th className="p-3 text-right">{t("schema.designer.columnHead.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono">
              {policies.map((policy) => {
                const pending = stagedChanges.some((change) => change.key === policyChangeKey(table, policy.name));
                return (
                  <tr key={policy.name} className="hover:bg-accent/60 transition-colors align-top">
                    <td className="p-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-foreground select-text">{policy.name}</span>
                        {!policy.permissive && (
                          <span className="px-1.5 py-0.5 rounded border text-[0.625rem] bg-purple-500/10 text-purple-400 border-purple-500/30">
                            {SQL_TOKEN.restrictive}
                          </span>
                        )}
                        {pending && (
                          <span className={PENDING_BADGE} title={t("schema.policies.pending")}>
                            {t("schema.designer.pendingBadge")}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-primary">{policy.command}</td>
                    <td className="p-3 text-muted-foreground select-text">{policy.roles.join(", ")}</td>
                    <td className="p-3 text-foreground whitespace-pre-wrap break-words select-text">
                      {policy.usingExpr || "—"}
                    </td>
                    <td className="p-3 text-foreground whitespace-pre-wrap break-words select-text">
                      {policy.checkExpr || "—"}
                    </td>
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        disabled={disabled || pending}
                        onClick={() => onStage(policyDropChange(table, policy.name, dialect, t))}
                        className="p-1 hover:bg-muted text-muted-foreground hover:text-destructive rounded transition-colors disabled:opacity-40"
                        aria-label={t("schema.designer.deleteItem", { name: policy.name })}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
