import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ListTree, Plus, Trash2, X } from 'lucide-react';
import type { DocumentCapabilities } from '@db/database';
import type { IndexDraft, Namespace } from '@db/shared';
import { createIndexPreview } from '../../lib/document/collectionStructure';
import { validateIndexDraft } from '../../lib/document/indexDraft';
import { useI18n } from '../../i18n';
import { Checkbox } from '../ui/Checkbox';
import { Drawer, DrawerPanel } from '../ui/Drawer';
import { ErrorNotice } from '../ui/ErrorNotice';
import { OverlayPresence } from '../ui/OverlayPresence';
import { Select } from '../ui/Select';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';

const inputClass =
  'w-full px-3 py-2 bg-background border border-border rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed';
const labelClass = 'block text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground mb-1';
const sectionClass = 'space-y-1.5';
const iconButton =
  'p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30';

interface KeyKind {
  value: string;
  label: string;
}

interface DocumentIndexDrawerProps {
  isOpen: boolean;
  ns: Namespace;
  capabilities: DocumentCapabilities;
  keyKinds: KeyKind[];
  disabled?: boolean;
  /** Resolves to the server's error, or `null` once the index exists. */
  onCreate: (draft: IndexDraft) => Promise<string | null>;
  onClose: () => void;
}

const EMPTY: IndexDraft = {
  name: '',
  keys: [['', '1']],
  unique: false,
  sparse: false,
  hidden: false,
  ttlSeconds: null,
  partialFilter: '',
};

function kindAllowed(kind: string, caps: DocumentCapabilities): boolean {
  if (kind === 'text') return caps.textIndexes;
  if (kind === '2dsphere') return caps.geoIndexes;
  if (kind === 'hashed') return caps.hashedIndexes;
  return true;
}

function CheckRow({
  checked,
  disabled,
  label,
  hint,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  hint: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={`flex items-start gap-2 text-xs text-foreground ${
        disabled ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
      }`}
    >
      <span className="mt-0.5">
        <Checkbox checked={checked} onCheckedChange={onChange} aria-label={label} />
      </span>
      <span>
        <span className="font-label">{label}</span>
        <span className="block text-[0.625rem] text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

const KIND_KEYS = {
  '1': 'document.index.kinds.ascending',
  '-1': 'document.index.kinds.descending',
  text: 'document.index.kinds.text',
  hashed: 'document.index.kinds.hashed',
} as const;

function Body({ ns, capabilities, keyKinds, disabled, onCreate, onClose }: DocumentIndexDrawerProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<IndexDraft>(EMPTY);
  const [ttlText, setTtlText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const locked = busy || Boolean(disabled);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, onClose, busy]);

  // 2dsphere is the index type's own name, so it has no entry and keeps the engine's label.
  const kinds = useMemo(
    () =>
      keyKinds
        .filter((kind) => kindAllowed(kind.value, capabilities))
        .map((kind) => {
          const key = KIND_KEYS[kind.value as keyof typeof KIND_KEYS];
          return key ? { ...kind, label: t(key) } : kind;
        }),
    [keyKinds, capabilities, t],
  );

  // An empty TTL box means no TTL; anything else is parsed so a decimal or negative reaches validation.
  const effective = useMemo<IndexDraft>(() => {
    const name = draft.name?.trim();
    return {
      ...draft,
      name: name ? name : null,
      keys: draft.keys.map(([field, kind]) => [field.trim(), kind]),
      ttlSeconds: ttlText.trim() === '' ? null : Number(ttlText),
    };
  }, [draft, ttlText]);
  const errors = useMemo(() => validateIndexDraft(effective, capabilities, t), [effective, capabilities, t]);

  const patch = (next: Partial<IndexDraft>) => setDraft((prev) => ({ ...prev, ...next }));
  const setKey = (index: number, key: [string, string]) =>
    patch({ keys: draft.keys.map((existing, i) => (i === index ? key : existing)) });

  const submit = async () => {
    if (locked || errors.length > 0) return;
    setBusy(true);
    setError(null);
    try {
      setError(await onCreate(effective));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer onScrimClick={busy ? undefined : onClose}>
      <DrawerPanel
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="document-index-title"
        className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl bg-popover border-l border-border shadow-2xl flex flex-col font-sans text-popover-foreground outline-none"
      >
        <header className="px-4 py-3 border-b border-border bg-background/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ListTree className="w-4 h-4 text-primary shrink-0" />
            <div className="min-w-0">
              <div id="document-index-title" className="font-label text-xs font-bold text-foreground">
                {t('schema.designer.newIndex')}
              </div>
              <div className="text-[0.625rem] text-muted-foreground font-mono truncate">
                {ns.database}.{ns.collection}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t('schema.indexDrawer.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {error && (
          <ErrorNotice
            message={error}
            className="field-message px-4 py-2 text-[0.6875rem] font-label border-b bg-rose-500/10 text-rose-300 border-rose-500/20"
          />
        )}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className="flex-1 min-h-0 flex flex-col"
        >
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className={sectionClass}>
              <label htmlFor="document-index-name" className={labelClass}>
                {t('schema.indexDrawer.name')}
              </label>
              <input
                id="document-index-name"
                value={draft.name ?? ''}
                disabled={locked}
                onChange={(event) => patch({ name: event.target.value })}
                placeholder={t('document.index.namePlaceholder')}
                autoComplete="off"
                spellCheck={false}
                className={`${inputClass} placeholder:font-label`}
              />
            </div>

            <div className={sectionClass}>
              <span className={labelClass}>{t('schema.indexDrawer.keys')}</span>
              <div className="space-y-2">
                {draft.keys.map(([field, kind], index) => (
                  <div key={index} className="rounded-xl border border-border bg-card p-2">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <input
                          value={field}
                          disabled={locked}
                          onChange={(event) => setKey(index, [event.target.value, kind])}
                          placeholder={t('document.index.fieldPlaceholder')}
                          aria-label={t('document.index.keyField', { number: String(index + 1) })}
                          autoFocus={index === 0}
                          autoComplete="off"
                          spellCheck={false}
                          className={`${inputClass} py-1.5`}
                        />
                      </div>
                      <div className="w-40 shrink-0">
                        <Select
                          size="sm"
                          value={kind}
                          disabled={locked}
                          options={kinds}
                          onChange={(value) => setKey(index, [field, value])}
                          aria-label={t('schema.indexDrawer.keyKind', { number: String(index + 1) })}
                        />
                      </div>
                      <button
                        type="button"
                        className={`${iconButton} hover:text-destructive`}
                        onClick={() => patch({ keys: draft.keys.filter((_, i) => i !== index) })}
                        disabled={locked || draft.keys.length === 1}
                        aria-label={t('schema.indexDrawer.removeKey', { number: String(index + 1) })}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                disabled={locked}
                onClick={() => patch({ keys: [...draft.keys, ['', '1']] })}
                className="pressable flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-dashed border-border text-muted-foreground hover:text-foreground hover:border-primary/50 text-xs transition-colors disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('schema.indexDrawer.addKey')}</span>
              </button>
            </div>

            <div className="space-y-2">
              <CheckRow
                checked={draft.unique}
                disabled={locked}
                label={t('schema.columnFields.unique')}
                hint={t('document.index.uniqueHint')}
                onChange={(unique) => patch({ unique })}
              />
              <CheckRow
                checked={draft.sparse}
                disabled={locked}
                label={t('document.index.sparse')}
                hint={t('document.index.sparseHint')}
                onChange={(sparse) => patch({ sparse })}
              />
              {capabilities.hiddenIndexes && (
                <CheckRow
                  checked={draft.hidden}
                  disabled={locked}
                  label={t('document.index.hidden')}
                  hint={t('document.index.hiddenHint')}
                  onChange={(hidden) => patch({ hidden })}
                />
              )}
            </div>

            {capabilities.ttlIndexes && (
              <div className={sectionClass}>
                <label htmlFor="document-index-ttl" className={labelClass}>
                  {t('document.index.ttl')}
                </label>
                <input
                  id="document-index-ttl"
                  value={ttlText}
                  disabled={locked}
                  onChange={(event) => setTtlText(event.target.value)}
                  placeholder={t('document.index.ttlPlaceholder')}
                  inputMode="numeric"
                  autoComplete="off"
                  className={`${inputClass} placeholder:font-label`}
                />
              </div>
            )}

            {capabilities.partialIndexes && (
              <div className={sectionClass}>
                <label htmlFor="document-index-partial" className={labelClass}>
                  {t('document.index.partial')}
                </label>
                <textarea
                  id="document-index-partial"
                  value={draft.partialFilter}
                  disabled={locked}
                  onChange={(event) => patch({ partialFilter: event.target.value })}
                  placeholder={t('document.index.partialPlaceholder')}
                  rows={2}
                  spellCheck={false}
                  className={`placeholder:font-label ${inputClass} resize-y`}
                />
              </div>
            )}
          </div>

          <footer className="px-4 py-3 border-t border-border bg-background/60 space-y-2.5 shrink-0">
            <div className="rounded-xl bg-background border border-primary/20 p-2.5 space-y-1">
              <div className="text-[0.625rem] font-bold uppercase tracking-wider text-primary">{t('document.commandPreview')}</div>
              {errors.length > 0 ? (
                <ul className="field-message space-y-0.5 text-[0.6875rem] font-label text-rose-300" aria-label={t('document.index.problems')}>
                  {errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              ) : (
                <pre className="text-data-sm font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed max-h-40 overflow-y-auto">
                  {createIndexPreview(ns, effective)}
                </pre>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="px-2.5 py-1.5 rounded-lg bg-background hover:bg-accent text-foreground border border-border text-xs font-medium transition-colors disabled:opacity-50"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="submit"
                disabled={locked || errors.length > 0}
                className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:opacity-90 text-primary-foreground text-xs font-bold shadow-md transition-colors disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{busy ? t('schema.createTable.creating') : t('schema.indexDrawer.create')}</span>
              </button>
            </div>
          </footer>
        </form>
      </DrawerPanel>
    </Drawer>
  );
}

export function DocumentIndexDrawer(props: DocumentIndexDrawerProps) {
  return (
    <OverlayPresence isOpen={props.isOpen}>
      <Body {...props} />
    </OverlayPresence>
  );
}
