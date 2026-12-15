import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ListTree, Plus, Trash2, X } from 'lucide-react';
import type { DocumentCapabilities } from '@db/database';
import type { IndexDraft, Namespace } from '@db/shared';
import { createIndexPreview } from '../../lib/document/collectionStructure';
import { validateIndexDraft } from '../../lib/document/indexDraft';
import { Checkbox } from '../ui/Checkbox';
import { Drawer, DrawerPanel } from '../ui/Drawer';
import { ErrorNotice } from '../ui/ErrorNotice';
import { OverlayPresence } from '../ui/OverlayPresence';
import { Select } from '../ui/Select';

const inputClass =
  'w-full px-3 py-2 bg-background border border-border rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed';
const labelClass = 'block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1';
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
        <span className="font-mono">{label}</span>
        <span className="block text-[10px] text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

function Body({ ns, capabilities, keyKinds, disabled, onCreate, onClose }: DocumentIndexDrawerProps) {
  const [draft, setDraft] = useState<IndexDraft>(EMPTY);
  const [ttlText, setTtlText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const locked = busy || Boolean(disabled);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  const kinds = useMemo(
    () => keyKinds.filter((kind) => kindAllowed(kind.value, capabilities)),
    [keyKinds, capabilities],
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
  const errors = useMemo(() => validateIndexDraft(effective, capabilities), [effective, capabilities]);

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
              <div id="document-index-title" className="font-mono text-xs font-bold text-foreground">
                New index
              </div>
              <div className="text-[10px] text-muted-foreground font-mono truncate">
                {ns.database}.{ns.collection}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label="Close index editor"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {error && (
          <ErrorNotice
            message={error}
            className="field-message px-4 py-2 text-[11px] font-mono border-b bg-rose-500/10 text-rose-300 border-rose-500/20"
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
                Index name
              </label>
              <input
                id="document-index-name"
                value={draft.name ?? ''}
                disabled={locked}
                onChange={(event) => patch({ name: event.target.value })}
                placeholder="Generated from the keys"
                autoComplete="off"
                spellCheck={false}
                className={inputClass}
              />
            </div>

            <div className={sectionClass}>
              <span className={labelClass}>Keys</span>
              <div className="space-y-2">
                {draft.keys.map(([field, kind], index) => (
                  <div key={index} className="rounded-xl border border-border bg-card p-2">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <input
                          value={field}
                          disabled={locked}
                          onChange={(event) => setKey(index, [event.target.value, kind])}
                          placeholder="field.path"
                          aria-label={`Key ${index + 1} field`}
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
                          aria-label={`Key ${index + 1} kind`}
                        />
                      </div>
                      <button
                        type="button"
                        className={`${iconButton} hover:text-destructive`}
                        onClick={() => patch({ keys: draft.keys.filter((_, i) => i !== index) })}
                        disabled={locked || draft.keys.length === 1}
                        aria-label={`Remove key ${index + 1}`}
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
                <span>Add key</span>
              </button>
            </div>

            <div className="space-y-2">
              <CheckRow
                checked={draft.unique}
                disabled={locked}
                label="Unique"
                hint="Reject documents that repeat these key values."
                onChange={(unique) => patch({ unique })}
              />
              <CheckRow
                checked={draft.sparse}
                disabled={locked}
                label="Sparse"
                hint="Skip documents that lack the indexed fields."
                onChange={(sparse) => patch({ sparse })}
              />
              {capabilities.hiddenIndexes && (
                <CheckRow
                  checked={draft.hidden}
                  disabled={locked}
                  label="Hidden"
                  hint="Keep the index up to date without letting queries use it."
                  onChange={(hidden) => patch({ hidden })}
                />
              )}
            </div>

            {capabilities.ttlIndexes && (
              <div className={sectionClass}>
                <label htmlFor="document-index-ttl" className={labelClass}>
                  Expire after (seconds)
                </label>
                <input
                  id="document-index-ttl"
                  value={ttlText}
                  disabled={locked}
                  onChange={(event) => setTtlText(event.target.value)}
                  placeholder="No expiry"
                  inputMode="numeric"
                  autoComplete="off"
                  className={inputClass}
                />
              </div>
            )}

            {capabilities.partialIndexes && (
              <div className={sectionClass}>
                <label htmlFor="document-index-partial" className={labelClass}>
                  Partial filter
                </label>
                <textarea
                  id="document-index-partial"
                  value={draft.partialFilter}
                  disabled={locked}
                  onChange={(event) => patch({ partialFilter: event.target.value })}
                  placeholder="Leave empty to index every document, e.g. { status: 'active' }"
                  rows={2}
                  spellCheck={false}
                  className={`${inputClass} resize-y`}
                />
              </div>
            )}
          </div>

          <footer className="px-4 py-3 border-t border-border bg-background/60 space-y-2.5 shrink-0">
            <div className="rounded-xl bg-background border border-primary/20 p-2.5 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-primary">Command preview</div>
              {errors.length > 0 ? (
                <ul className="field-message space-y-0.5 text-[11px] font-mono text-rose-300" aria-label="Problems">
                  {errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              ) : (
                <pre className="text-[11px] font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed max-h-40 overflow-y-auto">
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
                Cancel
              </button>
              <button
                type="submit"
                disabled={locked || errors.length > 0}
                className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:opacity-90 text-primary-foreground text-xs font-bold shadow-md transition-colors disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{busy ? 'Creating…' : 'Create index'}</span>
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
