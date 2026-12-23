import type { Ref } from 'react';
import { Braces, Copy, Lock, Play, Table2, TableProperties, Terminal } from 'lucide-react';
import { commandLabel } from '../../lib/commands/registry';
import { shortcutLabel } from '../../lib/commands/shortcutLabel';
import { useI18n } from '../../i18n';
import { ShellInput, type ShellInputHandle } from './ShellInput';
import type { ShellField } from '../../lib/document/shellComplete';

export type DocumentViewMode = 'grid' | 'json';

const MODES: { id: DocumentViewMode; Icon: typeof Table2 }[] = [
  { id: 'grid', Icon: Table2 },
  { id: 'json', Icon: Braces },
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
  const { t } = useI18n();
  return (
    <>
      {readOnlyLabel && (
        <span className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-[0.6875rem] font-medium text-amber-400">
          <Lock className="w-3 h-3" aria-hidden="true" />
          {readOnlyLabel}
        </span>
      )}
      <button
        type="button"
        onClick={onToggleAdvanced}
        aria-pressed={advanced}
        title={t('document.toolbar.advancedTitle')}
        className={toggleClass(advanced)}
      >
        <Terminal className="w-3.5 h-3.5" />
        <span>{t('document.toolbar.advanced')}</span>
      </button>
      <button
        type="button"
        onClick={onCopyQuery}
        title={t('document.toolbar.copyQueryTitle', { shortcut: shortcutLabel('edit.copyQuery') })}
        aria-label={commandLabel('edit.copyQuery', t)}
        className="p-1.5 rounded-lg bg-background border border-border hover:bg-accent text-foreground transition-colors"
      >
        <Copy className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={onToggleFields} aria-pressed={fieldsOpen} className={toggleClass(fieldsOpen)}>
        <TableProperties className="w-3.5 h-3.5" />
        <span>{t('document.toolbar.fields')}</span>
      </button>
      <div role="radiogroup" aria-label={t('common.terms.view')} className="flex items-center p-0.5 rounded-lg bg-background border border-border">
        {MODES.map(({ id, Icon }) => (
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
            {id === 'grid' ? t('document.toolbar.grid') : 'JSON'}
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
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2 w-full">
      <ShellInput
        ref={inputRef}
        value={value}
        onChange={onChange}
        onSubmit={onApply}
        placeholder={t('document.toolbar.filterPlaceholder')}
        fields={fields}
        aria-label={t('document.toolbar.filter')}
        className="flex-1"
      />
      <button
        type="button"
        onClick={onApply}
        disabled={loading}
        title={t('document.toolbar.findTitle')}
        className="pressable shrink-0 flex items-center gap-1.5 px-2.5 h-[1.875rem] rounded-lg bg-primary/20 text-primary border border-primary/40 hover:bg-primary/30 text-xs font-medium transition-colors disabled:opacity-50"
      >
        <Play className="w-3.5 h-3.5" />
        <span>{t('document.toolbar.find')}</span>
      </button>
    </div>
  );
}
