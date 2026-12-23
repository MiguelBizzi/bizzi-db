import React from "react";
import { DatabaseSchema } from "../../types";
import { databaseMetrics } from "../../lib/databaseMetrics";
import { formatSizeMb } from "../../lib/format";
import { StorageDistribution } from "./StorageDistribution";
import { useI18n } from "../../i18n";
import { Activity, Server, HardDrive } from "lucide-react";

interface DatabaseMetricsProps {
  database: DatabaseSchema;
}

export const DatabaseMetrics: React.FC<DatabaseMetricsProps> = ({
  database,
}) => {
  const { t, format, systemFormat } = useI18n();
  const { activeConnections, totalSizeMb, objectCount } = databaseMetrics(database);

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-y-auto p-6 font-sans text-foreground space-y-6 select-none">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Activity className="w-6 h-6 text-emerald-400" />
            <span>{t("metrics.title")}</span>
          </h1>
          <p className="text-xs text-muted-foreground font-label mt-1">
            {t("metrics.snapshot", { name: database.name, dialect: database.dialect })}
          </p>
        </div>

        <span className="px-2.5 py-1 rounded-lg bg-card text-foreground border border-border font-mono text-xs">
          {database.connectionHost}:{database.connectionPort}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 font-label">
        <div className="p-4 rounded-2xl bg-card border border-border space-y-1">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>{t("metrics.activeConnections")}</span>
            <Server className="w-4 h-4 text-primary" />
          </div>
          <div className={`text-2xl font-bold text-foreground ${activeConnections === null ? "" : "font-mono"}`}>
            {activeConnections === null
              ? t("metrics.notReported")
              : systemFormat.number(activeConnections)}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border space-y-1">
          <div className="text-xs text-muted-foreground flex items-center justify-between">
            <span>{t("metrics.totalStorage")}</span>
            <HardDrive className="w-4 h-4 text-purple-400" />
          </div>
          <div className={`text-2xl font-bold text-foreground ${totalSizeMb === null ? "" : "font-mono"}`}>
            {totalSizeMb === null
              ? t("metrics.notReported")
              : formatSizeMb(totalSizeMb, format)}
          </div>
          <div className="text-[0.625rem] font-mono text-muted-foreground">
            {t("metrics.tablesAndViews", {
              count: objectCount,
              amount: String(objectCount),
            })}
          </div>
        </div>
      </div>

      <div className="font-label text-xs">
        <StorageDistribution tables={database.tables} />
      </div>
    </div>
  );
};
