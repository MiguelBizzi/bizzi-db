import { ChevronRight } from 'lucide-react';
import { useI18n } from '../../i18n';
import { previewText, typeLabel, type TreeRow } from '../../lib/document/docTree';
import { TypeBadge, toneVar } from './TypeBadge';

const INDENT_PX = 16;

interface DocumentResultRowProps {
  row: TreeRow;
  height: number;
  onToggle: (row: TreeRow) => void;
}

/** A read-only row of a document tree: a field, its BSON type and a preview of its value. */
export function DocumentResultRow({ row, height, onToggle }: DocumentResultRowProps) {
  const { t } = useI18n();
  const label = typeLabel(row.value);
  const isDocument = row.depth === 0;
  const preview = previewText(row.value, undefined, t);
  const container = row.value.t === 'object' || row.value.t === 'array';
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={row.expandable ? row.expanded : undefined}
      onDoubleClick={() => row.expandable && onToggle(row)}
      style={{ height, paddingLeft: 8 + row.depth * INDENT_PX }}
      className={`flex items-center gap-[6px] pr-[12px] font-mono text-data cursor-default select-none transition-colors ${
        isDocument ? 'border-t border-border/60 first:border-t-0' : ''
      } hover:bg-accent/50`}
    >
      {row.expandable ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={t(row.expanded ? 'document.tree.collapse' : 'document.tree.expand')}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(row);
          }}
          className="shrink-0 w-[16px] h-[16px] flex items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground hover:bg-accent"
        >
          <ChevronRight
            className={`w-[14px] h-[14px] ${row.expanded ? 'rotate-90' : ''}`}
          />
        </button>
      ) : (
        <span className="shrink-0 w-[16px]" />
      )}
      <span
        className={`shrink-0 max-w-[40%] truncate ${
          isDocument ? 'font-semibold text-foreground' : 'text-[var(--syntax-function)]'
        }`}
        title={row.key}
      >
        {row.key}
      </span>
      {!isDocument && <span className="shrink-0 text-muted-foreground">:</span>}
      <TypeBadge label={label} size="data" />
      <span
        className={`min-w-0 truncate ${container ? 'text-muted-foreground' : ''}`}
        style={container ? undefined : { color: toneVar(label) }}
        title={container ? undefined : preview}
      >
        {preview}
      </span>
    </div>
  );
}
