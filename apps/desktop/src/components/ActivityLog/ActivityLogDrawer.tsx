import React from "react";
import { OverlayPresence } from "../ui/OverlayPresence";
import { Drawer, DrawerPanel } from "../ui/Drawer";
import { ActivityLogItem } from "../../types";
import { useI18n } from "../../i18n";
import { loggedRowsText } from "../../lib/statementOutcome";
import { Logs, CheckCircle, AlertTriangle, User, X } from "lucide-react";

interface ActivityLogDrawerProps {
  logs: ActivityLogItem[];
  isOpen: boolean;
  onClose: () => void;
}

const ActivityLogDrawerBody: React.FC<ActivityLogDrawerProps> = ({
  logs,
  isOpen,
  onClose,
}) => {
  const { t, systemFormat } = useI18n();

  if (!isOpen) return null;

  return (
    <Drawer scrim={false}>
    <DrawerPanel className="fixed inset-y-0 right-0 z-40 w-full max-w-md bg-popover border-l border-border shadow-2xl flex flex-col font-sans select-none text-popover-foreground">
      <div className="p-4 border-b border-border bg-background/60 flex items-center justify-between">
        <div className="flex items-center gap-2 font-label font-bold text-xs text-foreground">
          <Logs className="w-4 h-4 text-secondary" />
          <span>{t("activity.title", { amount: String(logs.length) })}</span>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 font-mono text-xs">
        {logs.map((log) => (
          <div
            key={log.id}
            className="p-3 rounded-xl bg-background border border-border space-y-1.5 hover:border-primary/50 transition-colors"
          >
            <div className="flex items-center justify-between text-[0.6875rem]">
              <div className="flex items-center gap-1.5">
                {log.status === "SUCCESS" ? (
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                )}
                <span className="font-bold text-primary">{log.type}</span>
                <span className="text-muted-foreground">
                  • {log.databaseName}
                </span>
              </div>

              <span className="text-[0.625rem] text-muted-foreground">
                {systemFormat.time(new Date(log.timestamp), { timeStyle: "medium" })}
              </span>
            </div>

            <div className="p-2 rounded bg-card text-foreground text-data-sm overflow-x-auto whitespace-pre-wrap leading-relaxed border border-border">
              {log.query}
            </div>

            <div className="flex items-center justify-between text-[0.625rem] text-muted-foreground pt-0.5">
              <span>{t("activity.duration", { ms: String(log.executionTimeMs) })}</span>
              {log.status === "SUCCESS" && (
                <span>{loggedRowsText(log.query, log.rowsAffected, t)}</span>
              )}
              <span className="flex items-center gap-1 text-muted-foreground">
                <User className="w-3 h-3" />
                {log.user}
              </span>
            </div>
          </div>
        ))}

        {logs.length === 0 && (
          <div className="p-8 text-center text-muted-foreground font-label">
            {t("activity.empty")}
          </div>
        )}
      </div>
    </DrawerPanel>
    </Drawer>
  );
};

export const ActivityLogDrawer: React.FC<ActivityLogDrawerProps> = (props) => (
  <OverlayPresence isOpen={props.isOpen}>
    <ActivityLogDrawerBody {...props} />
  </OverlayPresence>
);
