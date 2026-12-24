import React from "react";
import { Code, ExternalLink } from "lucide-react";
import type {
  ColumnDefinition,
  PendingModifications,
} from "../../types";
import { Checkbox } from "../ui/Checkbox";
import { Select } from "../ui/Select";
import type { CellCodec } from "../../lib/cellCodec";
import { enumEditOptions } from "../../lib/insertRow";
import { rowKeyOf } from "../../lib/rowKey";
import { useI18n } from "../../i18n";

export const SPACER_CELL = "p-0 border-0";

type PendingUpdate = PendingModifications["updates"][number];

export interface EditingCell {
  rowPk: unknown;
  column: string;
  value: string;
  /** Why the typed text was refused; the editor stays open until it changes. */
  error?: string;
}

export interface CellMenuTarget {
  column: ColumnDefinition;
  rowPk: unknown;
  rawValue: unknown;
  displayValue: unknown;
  row: Record<string, unknown>;
  isPendingDelete: boolean;
}

/** Stable callbacks, so memoised rows only re-render when their own data changes. */
export interface GridRowActions {
  toggleSelect: (rowPk: unknown) => void;
  activateCell: (rowPk: unknown, column: string, row: Record<string, unknown>) => void;
  openCellMenu: (event: React.MouseEvent, target: CellMenuTarget) => void;
  openJson: (column: string, rowPk: unknown, value: unknown) => void;
  startEdit: (rowPk: unknown, column: string, value: string) => void;
  changeEdit: (value: string) => void;
  submitEdit: (
    rowPk: unknown,
    column: string,
    oldValue: unknown,
    newValue: string,
    trigger?: "enter" | "blur",
  ) => void;
  cancelEdit: () => void;
  openForeignKey: (
    event: React.MouseEvent<HTMLButtonElement>,
    fk: NonNullable<ColumnDefinition["foreignKey"]>,
    value: unknown,
  ) => void;
}

interface GridRowProps {
  /** The height of the row and its cells; one object per code size, so rows stay memoised. */
  rowStyle: React.CSSProperties;
  row: Record<string, unknown>;
  /** One array per table, so rows stay memoised. */
  keyColumns: readonly string[];
  columns: ColumnDefinition[];
  colStart: number;
  colEnd: number;
  readOnly: boolean;
  readOnlyColumns?: ReadonlySet<string>;
  isSelected: boolean;
  isPendingDelete: boolean;
  /** Staged edits for this row, by column; undefined when there are none. */
  rowPending?: Record<string, PendingUpdate>;
  /** The cell being edited, when it belongs to this row. */
  editing: EditingCell | null;
  /** Column of the grid's active cell, when it belongs to this row. */
  activeColumn: string | null;
  /** The referenced-row sheet is open for this row's active cell. */
  isLinking: boolean;
  actions: GridRowActions;
  codec: CellCodec;
}

function GridRowImpl({
  rowStyle,
  row,
  keyColumns,
  columns,
  colStart,
  colEnd,
  readOnly,
  readOnlyColumns,
  isSelected,
  isPendingDelete,
  rowPending,
  editing,
  activeColumn,
  isLinking,
  actions,
  codec,
}: GridRowProps) {
  const { t } = useI18n();
  const rowPkVal = rowKeyOf(keyColumns, row);
  const leftSpan = colStart;
  const rightSpan = columns.length - colEnd;

  return (
    <tr
      style={rowStyle}
      className={`hover:bg-accent/50 transition-colors ${
        isPendingDelete
          ? "bg-rose-500/10"
          : isLinking
            ? "bg-primary/15"
            : isSelected
              ? "bg-primary/10"
              : ""
      }`}
    >
      {!readOnly && (
        <td
          style={rowStyle}
          className="px-[12px] py-0 text-center border-r border-border"
        >
          <Checkbox
            fixedSize
            checked={isSelected}
            onCheckedChange={() => actions.toggleSelect(rowPkVal)}
            aria-label={t('table.grid.selectRow')}
          />
        </td>
      )}

      {leftSpan > 0 && <td colSpan={leftSpan} className={SPACER_CELL} />}

      {columns.slice(colStart, colEnd).map((col) => {
        const rawVal = row[col.name];
        const pendingUpd = rowPending?.[col.name];
        const isPending = !!pendingUpd;
        const displayVal = isPending ? pendingUpd.newValue : rawVal;
        const isEditing = editing?.column === col.name;
        const isLocked = readOnly || Boolean(readOnlyColumns?.has(col.name));

        const isJson = codec.isJson(displayVal, col);
        const display = codec.display(displayVal, col);
        const fk = col.foreignKey;
        const enumOptions = isEditing
          ? enumEditOptions(col, editing.value)
          : [];

        return (
          <td
            key={col.name}
            style={rowStyle}
            onContextMenu={(event) =>
              actions.openCellMenu(event, {
                column: col,
                rowPk: rowPkVal,
                rawValue: rawVal,
                displayValue: displayVal,
                row,
                isPendingDelete,
              })
            }
            onClick={() => {
              if (!isEditing) actions.activateCell(rowPkVal, col.name, row);
            }}
            onDoubleClick={() => {
              if (isPendingDelete) return;
              if (isJson) {
                actions.openJson(col.name, rowPkVal, displayVal);
              } else if (!isLocked) {
                actions.startEdit(
                  rowPkVal,
                  col.name,
                  codec.editText(displayVal, col),
                );
              }
            }}
            className={`border-r border-border whitespace-nowrap font-mono relative transition-colors ${
              isEditing ? "p-0 overflow-hidden" : "px-[12px] py-0"
            } ${
              activeColumn === col.name && !isEditing
                ? isLinking
                  ? "outline-2 -outline-offset-2 outline-primary bg-primary/10"
                  : "outline-1 -outline-offset-1 outline-primary/70"
                : ""
            } ${
              isPendingDelete
                ? "text-rose-300/80 line-through"
                : isPending
                  ? "bg-amber-500/10 text-amber-200 font-semibold"
                  : "text-foreground"
            }`}
          >
            {isEditing && enumOptions.length > 0 ? (
              <>
                <span className="invisible px-[12px] pointer-events-none">
                  {editing.value || " "}
                </span>
                <Select
                  variant="cell"
                  className="absolute inset-0 z-10"
                  defaultOpen
                  value={editing.value}
                  options={enumOptions.map((value) => ({ value, label: value }))}
                  onChange={(value) =>
                    actions.submitEdit(rowPkVal, col.name, rawVal, value)
                  }
                  onOpenChange={(open) => {
                    if (!open) actions.cancelEdit();
                  }}
                  searchable={enumOptions.length > 8}
                  placeholder={t('table.grid.selectValue')}
                  aria-label={col.name}
                />
              </>
            ) : isEditing ? (
              <>
                <span className="invisible px-[12px] pointer-events-none">
                  {editing.value || " "}
                </span>
                <input
                  type="text"
                  autoFocus
                  value={editing.value}
                  onChange={(e) => actions.changeEdit(e.target.value)}
                  onBlur={() =>
                    actions.submitEdit(rowPkVal, col.name, rawVal, editing.value, "blur")
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      actions.submitEdit(
                        rowPkVal,
                        col.name,
                        rawVal,
                        editing.value,
                      );
                    } else if (e.key === "Escape") {
                      actions.cancelEdit();
                    }
                  }}
                  aria-invalid={editing.error ? true : undefined}
                  title={editing.error}
                  className={`absolute inset-0 box-border w-full h-full bg-background border-2 rounded-none px-[12px] py-0 text-data text-foreground outline-none z-10 ${
                    editing.error ? "border-rose-500" : "border-primary"
                  }`}
                />
                {editing.error && (
                  <span className="absolute inset-y-0 right-[4px] z-20 flex items-center max-w-[60%] pointer-events-none">
                    <span
                      role="alert"
                      className="truncate px-[6px] py-[2px] rounded-[4px] bg-rose-500/15 text-rose-300 text-data-xs font-sans"
                    >
                      {editing.error}
                    </span>
                  </span>
                )}
              </>
            ) : isJson ? (
              <button
                onClick={() => actions.openJson(col.name, rowPkVal, displayVal)}
                className="flex items-center gap-[4px] px-[8px] py-[2px] rounded-[4px] bg-muted hover:bg-accent text-primary text-data-sm font-mono border border-border"
              >
                <Code className="w-[12px] h-[12px] shrink-0 text-primary" />
                <span>{display.text}</span>
              </button>
            ) : display.kind === "missing" ? (
              <span
                className="inline-block w-full text-muted-foreground/50"
                title={t('table.grid.notInDocument')}
              >
                {display.text}
              </span>
            ) : display.kind === "null" || display.kind === "default" ? (
              <span className="text-muted-foreground italic">{display.text}</span>
            ) : display.kind === "bool" ? (
              <span
                className={`px-[6px] py-[2px] rounded-[4px] text-data-xs font-bold ${
                  codec.boolValue(displayVal)
                    ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30"
                    : "bg-rose-500/10 text-rose-400 border border-rose-500/30"
                }`}
              >
                {display.text}
              </span>
            ) : (
              <span className="inline-flex items-center gap-[6px]">
                <span>{display.text}</span>
                {fk && (
                  <button
                    type="button"
                    title={t('table.grid.viewReference', {
                      table: fk.targetTable,
                      column: fk.targetColumn,
                    })}
                    aria-label={t('table.grid.lookUpRow', { table: fk.targetTable })}
                    onClick={(event) =>
                      actions.openForeignKey(event, fk, displayVal)
                    }
                    onDoubleClick={(event) => event.stopPropagation()}
                    className="p-[2px] rounded-[4px] hover:bg-primary/15 text-primary shrink-0"
                  >
                    <ExternalLink className="w-[12px] h-[12px]" />
                  </button>
                )}
              </span>
            )}

            {isPending && (
              <span
                title={t('table.grid.original', { value: String(pendingUpd.oldValue) })}
                className="absolute top-[4px] right-[4px] w-[6px] h-[6px] rounded-full bg-amber-400"
              />
            )}
          </td>
        );
      })}

      {rightSpan > 0 && <td colSpan={rightSpan} className={SPACER_CELL} />}
    </tr>
  );
}

export const GridRow = React.memo(GridRowImpl);
