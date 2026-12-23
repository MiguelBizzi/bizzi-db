import React, { useMemo, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { formatSizeMb } from "../../lib/format";
import { buildStorageDistribution, StorageRow } from "../../lib/storageDistribution";
import { useI18n } from "../../i18n";
import type { Formatters } from "@db/i18n";

interface StorageDistributionProps {
  tables: { name: string; sizeMb: number; isView?: boolean }[];
}

const SUMMARY_COUNT = 5;
const SEGMENT_OPACITY = [1, 0.8, 0.62, 0.48, 0.36];

const percentNumber = (pct: number, digits: number, format: Formatters) =>
  format.number(pct, { minimumFractionDigits: digits, maximumFractionDigits: digits });

const formatPct = (pct: number, format: Formatters) =>
  pct > 0 && pct < 0.1 ? `<${percentNumber(0.1, 1, format)}%` : `${percentNumber(pct, pct < 10 ? 1 : 0, format)}%`;

export const StorageDistribution: React.FC<StorageDistributionProps> = ({
  tables,
}) => {
  const { t, format } = useI18n();
  const dist = useMemo(() => buildStorageDistribution(tables), [tables]);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState<string | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const maxMb = dist.top[0]?.sizeMb ?? dist.other[0]?.sizeMb ?? 0;
  const searching = query.trim().length > 0;
  const allRows = useMemo(() => [...dist.top, ...dist.other], [dist]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? allRows.filter((r) => r.name.toLowerCase().includes(q)) : [];
  }, [allRows, query]);

  const summary = dist.top.slice(0, SUMMARY_COUNT);
  const summaryPct = summary.reduce((s, r) => s + r.pct, 0);
  const headline =
    summary.length > 0 && dist.totalMb > 0
      ? t("metrics.storage.headline", {
          count: summary.length,
          amount: String(summary.length),
          percent: String(Math.round(summaryPct)),
          size: formatSizeMb(dist.totalMb, format),
        })
      : null;

  const focusRow = (name: string) => {
    setHighlight(name);
    rowRefs.current.get(name)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  const renderRow = (row: StorageRow, muted = false) => (
    <div
      key={row.name}
      ref={(el) => {
        if (el) rowRefs.current.set(row.name, el);
        else rowRefs.current.delete(row.name);
      }}
      title={t("metrics.storage.rowTitle", {
        name: row.name,
        size: formatSizeMb(row.sizeMb, format),
        percent: percentNumber(row.pct, 2, format),
      })}
      onMouseEnter={() => setHighlight(row.name)}
      onMouseLeave={() => setHighlight(null)}
      className={`grid grid-cols-[minmax(0,10rem)_1fr_5.5rem_3rem] sm:grid-cols-[minmax(0,14rem)_1fr_6.5rem_3.5rem] items-center gap-3 px-2 py-1.5 rounded-lg transition-colors ${
        highlight === row.name ? "bg-muted/60" : ""
      }`}
    >
      <span className="truncate font-mono text-foreground">{row.name}</span>
      <div className="h-2 rounded-full bg-muted/50 overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${
            muted ? "bg-muted-foreground/50" : "bg-primary"
          }`}
          style={{
            width: `${maxMb > 0 ? Math.max((row.sizeMb / maxMb) * 100, row.sizeMb > 0 ? 1 : 0) : 0}%`,
          }}
        />
      </div>
      <span className="text-right font-mono tabular-nums text-foreground">
        {formatSizeMb(row.sizeMb, format)}
      </span>
      <span className="text-right font-mono tabular-nums text-muted-foreground">
        {formatPct(row.pct, format)}
      </span>
    </div>
  );

  return (
    <div className="p-4 rounded-2xl bg-card border border-border space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-bold text-foreground">{t("metrics.storage.title")}</div>
        {headline && (
          <div className="text-[0.6875rem] text-muted-foreground">{headline}</div>
        )}
      </div>

      {allRows.length === 0 ? (
        <div className="py-8 text-center text-muted-foreground">
          {t("metrics.storage.none")}
          {dist.unknown.length > 0 &&
            ` · ${t("metrics.storage.withoutSize", {
              count: dist.unknown.length,
              amount: String(dist.unknown.length),
            })}`}
        </div>
      ) : (
        <>
          {dist.totalMb > 0 && (
            <div
              className="flex h-3 w-full gap-px overflow-hidden rounded-full bg-muted/50"
              role="img"
              aria-label={t("metrics.storage.shareLabel")}
            >
              {summary.map((row, i) => (
                <button
                  key={row.name}
                  type="button"
                  title={t("metrics.storage.segmentTitle", {
                    name: row.name,
                    size: formatSizeMb(row.sizeMb, format),
                    percent: formatPct(row.pct, format),
                  })}
                  onClick={() => focusRow(row.name)}
                  onMouseEnter={() => setHighlight(row.name)}
                  onMouseLeave={() => setHighlight(null)}
                  className="h-full bg-primary transition-opacity hover:!opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{
                    width: `${row.pct}%`,
                    opacity: highlight && highlight !== row.name ? 0.35 : SEGMENT_OPACITY[i],
                  }}
                />
              ))}
              {100 - summaryPct > 0.01 && (
                <button
                  type="button"
                  title={t("metrics.storage.otherTitle", {
                    size: formatSizeMb(dist.totalMb - summary.reduce((s, r) => s + r.sizeMb, 0), format),
                  })}
                  onClick={() => {
                    setExpanded(true);
                    setQuery("");
                  }}
                  className="h-full bg-muted-foreground/30 hover:bg-muted-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ width: `${100 - summaryPct}%` }}
                />
              )}
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("metrics.storage.search", {
                count: allRows.length,
                amount: String(allRows.length),
              })}
              className="w-full rounded-lg border border-border bg-background py-1.5 pl-8 pr-3 font-mono placeholder:font-label text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring select-text"
            />
          </div>

          {searching ? (
            <div className="max-h-72 space-y-0.5 overflow-y-auto">
              {matches.length === 0 ? (
                <div className="py-4 text-center text-muted-foreground">
                  {t("metrics.storage.noMatches", { query: query.trim() })}
                </div>
              ) : (
                matches.map((row) => renderRow(row, dist.other.includes(row)))
              )}
            </div>
          ) : (
            <div className="space-y-0.5">
              {dist.top.map((row) => renderRow(row))}

              {dist.other.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    aria-expanded={expanded}
                    className="grid w-full grid-cols-[minmax(0,10rem)_1fr_5.5rem_3rem] sm:grid-cols-[minmax(0,14rem)_1fr_6.5rem_3.5rem] items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-muted/40 transition-colors"
                  >
                    <span className="flex items-center gap-1.5 truncate text-muted-foreground">
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 transition-transform ${expanded ? "" : "-rotate-90"}`}
                      />
                      {t("metrics.storage.other", {
                        count: dist.other.length,
                        amount: String(dist.other.length),
                      })}
                    </span>
                    <div className="h-2 rounded-full bg-muted/50 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-muted-foreground/50"
                        style={{
                          width: `${maxMb > 0 ? Math.max((dist.otherMb / maxMb) * 100, dist.otherMb > 0 ? 1 : 0, 0) : 0}%`,
                          maxWidth: "100%",
                        }}
                      />
                    </div>
                    <span className="text-right font-mono tabular-nums text-foreground">
                      {formatSizeMb(dist.otherMb, format)}
                    </span>
                    <span className="text-right font-mono tabular-nums text-muted-foreground">
                      {formatPct(dist.otherPct, format)}
                    </span>
                  </button>

                  {expanded && (
                    <div className="ml-4 max-h-72 space-y-0.5 overflow-y-auto border-l border-border pl-2">
                      {dist.other.map((row) => renderRow(row, true))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[0.625rem] text-muted-foreground">
            {dist.other.length > 0 ? (
              <span>
                {t("metrics.storage.showingLargest", {
                  count: dist.top.length,
                  amount: String(dist.top.length),
                })}
              </span>
            ) : (
              <span>
                {t("metrics.storage.allShown", {
                  count: dist.top.length,
                  amount: String(dist.top.length),
                })}
              </span>
            )}
            {dist.unknown.length > 0 && (
              <span>
                {t("metrics.storage.unknownSize", {
                  count: dist.unknown.length,
                  amount: String(dist.unknown.length),
                })}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
};
