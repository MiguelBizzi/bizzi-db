import type { Ref } from 'react';
import { Braces, Copy, Lock, Play, Table2, TableProperties, Terminal } from 'lucide-react';
import { shortcutLabel } from '../../lib/commands/shortcutLabel';
import { ShellInput, type ShellInputHandle } from './ShellInput';
import type { ShellField } from '../../lib/document/shellComplete';

export type DocumentViewMode = 'grid' | 'json';

const MODES: { id: DocumentViewMode; label: string; Icon: typeof Table2 }[] = [
  { id: 'grid', label: 'Grid', Icon: Table2 },
  { id: 'json', label: 'JSON', Icon: Braces },
];

const toggleClass = (on: boolean) =>
  `pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
    on
      ? 'bg-primary/20 text-primary border-primary/40'
      : 'bg-background text-muted-foreground border-border hover:bg-accent hover:text-foreground'
  }`;

interface CollectionToolbarProps {
  viewMode: DocumentViewMode;
  onViewModeChange: (mode: DocumentViewMode) => void;
  fieldsOpen: boolean;
  onToggleFields: () => void;
  advanced: boolean;
  onToggleAdvanced: () => void;
  onCopyQuery: () => void;
  /** `readOnlyBadge` of the collection; `null` shows no badge. */
  readOnlyLabel: string | null;
}

/** The collection's controls in the grid toolbar, beside its own refresh and export. */
export function CollectionToolbar({
  viewMode,
  onViewModeChange,
  fieldsOpen,
  onToggleFields,
  advanced,
  onToggleAdvanced,
  onCopyQuery,
  readOnlyLabel,
}: CollectionToolbarProps) {
  return (
    <>
      {readOnlyLabel && (
        <span className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-[11px] font-medium text-amber-400">
          <Lock className="w-3 h-3" aria-hidden="true" />
          {readOnlyLabel}
        </span>
      )}
      <button
        type="button"
        onClick={onToggleAdvanced}
        aria-pressed={advanced}
        title="Filter with MongoDB shell syntax instead of the filter bar"
        className={toggleClass(advanced)}
      >
        <Terminal className="w-3.5 h-3.5" />
        <span>Advanced</span>
      </button>
      <button
        type="button"
        onClick={onCopyQuery}
        title={`Copy Query as mongosh (${shortcutLabel('edit.copyQuery')})`}
        aria-label="Copy Query as mongosh"
        className="p-1.5 rounded-lg bg-background border border-border hover:bg-accent text-foreground transition-colors"
      >
        <Copy className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={onToggleFields} aria-pressed={fieldsOpen} className={toggleClass(fieldsOpen)}>
        <TableProperties className="w-3.5 h-3.5" />
        <span>Fields</span>
      </button>
      <div role="radiogroup" aria-label="View" className="flex items-center p-0.5 rounded-lg bg-background border border-border">
        {MODES.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={viewMode === id}
            onClick={() => onViewModeChange(id)}
            className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium transition-colors ${
              viewMode === id ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

interface AdvancedFilterInputProps {
  value: string;
  onChange: (text: string) => void;
  onApply: () => void;
  inputRef: Ref<ShellInputHandle>;
  loading: boolean;
  fields: ShellField[];
}

export function AdvancedFilterInput({ value, onChange, onApply, inputRef, loading, fields }: AdvancedFilterInputProps) {
  return (
    <div className="flex items-center gap-2 w-full">
      <ShellInput
        ref={inputRef}
        value={value}
        onChange={onChange}
        onSubmit={onApply}
        placeholder="{ field: value }"
        fields={fields}
        aria-label="Filter"
        className="flex-1"
      />
      <button
        type="button"
        onClick={onApply}
        disabled={loading}
        title="Find (Enter)"
        className="pressable shrink-0 flex items-center gap-1.5 px-2.5 h-[30px] rounded-lg bg-primary/20 text-primary border border-primary/40 hover:bg-primary/30 text-xs font-medium transition-colors disabled:opacity-50"
      >
        <Play className="w-3.5 h-3.5" />
        <span>Find</span>
      </button>
    </div>
  );
}
