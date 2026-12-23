import { useEffect, useMemo, useState } from 'react';
import { Check, Edit3, ListTree, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { collectionIndexCreate, documentsSampleFields } from '@db/core';
import type { DocumentCapabilities } from '@db/database';
import type { CollectionSchema, CollectionValidator, DocumentIndex, FieldSample, IndexDraft } from '@db/shared';
import { useMenuModalGate } from '../../lib/commands/useMenuModalGate';
import {
  collectionIndexChangeKey,
  collectionStats,
  indexDroppable,
  parseValidatorEdit,
  sampledFieldRows,
  stagedValidatorChange,
  validatorEditState,
} from '../../lib/document/collectionStructure';
import { collectionIndexesManageable, collectionWritable } from '../../lib/document/collectionView';
import { indexKeysLabel } from '../../lib/document/indexDraft';
import { fieldErrors, validatorFromFields, type ValidatorField } from '../../lib/document/validator';
import { invokeErrorMessage } from '../../lib/invokeError';
import { validatorChangeKey, type StagedSchemaChange } from '../../lib/schemaQueue';
import { toast } from '../../lib/toast';
import { useI18n, type T } from '../../i18n';
import { DocumentIndexDrawer } from './DocumentIndexDrawer';
import { DropDocumentIndexModal } from './DropDocumentIndexModal';
import { ValidatorFieldsEditor } from './ValidatorFieldsEditor';

const SAMPLE_SIZE = 200;
const BADGE = 'px-1.5 py-0.5 rounded border text-[0.625rem] whitespace-nowrap';
const PENDING_BADGE = `${BADGE} font-label bg-amber-500/10 text-amber-400 border-amber-500/30`;
const FLAG_BADGE = `${BADGE} font-label bg-sky-500/10 text-sky-400 border-sky-500/30`;
const primaryButton =
  'pressable flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:opacity-90 text-primary-foreground font-bold text-xs shadow-md transition-colors disabled:opacity-50 shrink-0';

type StructureTab = 'fields' | 'validation' | 'indexes';

interface CollectionStructureProps {
  connectionId: string;
  collection: CollectionSchema;
  capabilities: DocumentCapabilities;
  keyKinds: { value: string; label: string }[];
  disabled?: boolean;
  newIndexRequested?: boolean;
  onNewIndexRequestHandled?: () => void;
  onStage: (change: StagedSchemaChange) => void;
  stagedKeys?: ReadonlySet<string>;
  /** Reloads the schema after an index is created, so this view and the sidebar show it. */
  onSchemaChanged: () => void;
}

type SampleState =
  | { status: 'loading' }
  | { status: 'ready'; sample: FieldSample }
  | { status: 'error'; error: unknown };

// The index option names are shown as the shell spells them; only PARTIAL, a description, is translated.
function indexFlags(index: DocumentIndex, t: T): string[] {
  const flags: string[] = [];
  if (index.unique) flags.push('UNIQUE');
  if (index.sparse) flags.push('SPARSE');
  if (index.hidden) flags.push('HIDDEN');
  if (index.ttlSeconds != null) flags.push(`TTL ${index.ttlSeconds}s`);
  if (index.partialFilter) flags.push(t('schema.designer.partial'));
  return flags;
}

export function CollectionStructure({
  connectionId,
  collection,
  capabilities,
  keyKinds,
  disabled,
  newIndexRequested,
  onNewIndexRequestHandled,
  onStage,
  stagedKeys,
  onSchemaChanged,
}: CollectionStructureProps) {
  const { t, format } = useI18n();
  const [activeTab, setActiveTab] = useState<StructureTab>('fields');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toDrop, setToDrop] = useState<DocumentIndex | null>(null);
  const ns = useMemo(
    () => ({ database: collection.database, collection: collection.name }),
    [collection.database, collection.name],
  );
  const manageable = collectionIndexesManageable(collection);
  const indexesLocked = !manageable || Boolean(disabled);

  useEffect(() => {
    if (!newIndexRequested) return;
    if (manageable) {
      setActiveTab('indexes');
      if (!disabled) setDrawerOpen(true);
    }
    onNewIndexRequestHandled?.();
  }, [newIndexRequested, manageable, disabled, onNewIndexRequestHandled]);

  useMenuModalGate(`structure:${collection.id}`, drawerOpen || toDrop !== null);

  const createIndex = async (draft: IndexDraft): Promise<string | null> => {
    try {
      const name = await collectionIndexCreate(connectionId, ns, draft);
      setDrawerOpen(false);
      toast.success(t('document.structure.indexCreated', { name }));
      onSchemaChanged();
      return null;
    } catch (error) {
      return invokeErrorMessage(error, t('document.structure.indexCreateFailed'), t);
    }
  };

  const tabClass = (id: StructureTab) =>
    `flex-1 py-2.5 px-4 font-semibold border-b-2 transition-colors ${
      activeTab === id
        ? 'border-primary text-primary'
        : 'border-transparent text-muted-foreground hover:text-foreground'
    }`;

  const stats = collectionStats(collection, t, format);

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden font-sans select-none text-foreground">
      <div className="p-4 bg-card border-b border-border flex items-center justify-between shrink-0 gap-3">
        <div className="flex items-center gap-3 font-label min-w-0">
          <Edit3 className="w-5 h-5 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-foreground truncate">{t('document.structure.title', { id: collection.id })}</div>
            <div className="text-xs font-mono text-muted-foreground">{stats.join(' • ')}</div>
          </div>
        </div>
        {activeTab === 'indexes' && (
          <button type="button" disabled={indexesLocked} onClick={() => setDrawerOpen(true)} className={primaryButton}>
            <Plus className="w-4 h-4" />
            <span>{t('schema.designer.newIndex')}</span>
          </button>
        )}
      </div>

      <div className="flex w-full border-b border-border bg-background font-label text-xs">
        <button type="button" onClick={() => setActiveTab('fields')} className={tabClass('fields')}>
          {t('document.structure.fields')}
        </button>
        <button type="button" onClick={() => setActiveTab('validation')} className={tabClass('validation')}>
          {t('document.structure.validation')}
          {stagedKeys?.has(validatorChangeKey(collection)) && <span className="ml-1.5 text-amber-400">•</span>}
        </button>
        {manageable && (
          <button type="button" onClick={() => setActiveTab('indexes')} className={tabClass('indexes')}>
            {t('schema.designer.tabs.indexes', { count: String(collection.indexes.length) })}
          </button>
        )}
      </div>

      <div className="flex-1 overflow-auto p-4">
        {activeTab === 'fields' && <SampledFields connectionId={connectionId} ns={ns} />}
        {activeTab === 'validation' && (
          <ValidationRules
            key={collection.id}
            collection={collection}
            disabled={disabled || !collectionWritable(collection)}
            staged={Boolean(stagedKeys?.has(validatorChangeKey(collection)))}
            onStage={onStage}
          />
        )}
        {activeTab === 'indexes' && manageable && (
          <div className="font-label text-xs">
            {collection.indexes.length === 0 ? (
              <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground space-y-2">
                <ListTree className="w-6 h-6 mx-auto opacity-60" />
                <div>{t('document.structure.noIndexes')}</div>
                <div className="text-[0.6875rem]">{t('document.structure.noIndexesHint')}</div>
              </div>
            ) : (
              <div className="border border-border rounded-xl overflow-hidden bg-card">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-background border-b border-border">
                    <tr>
                      <th className="p-3">{t('schema.designer.indexHead.name')}</th>
                      <th className="p-3">{t('schema.designer.indexHead.keys')}</th>
                      <th className="p-3 text-right">{t('schema.designer.indexHead.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono">
                    {collection.indexes.map((index) => (
                      <tr key={index.name} className="hover:bg-accent/60 transition-colors">
                        <td className="p-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-foreground">{index.name}</span>
                            {stagedKeys?.has(collectionIndexChangeKey(collection, index.name)) && (
                              <span
                                className={PENDING_BADGE}
                                title={t('schema.designer.pendingIndex')}
                              >
                                {t('schema.designer.pendingBadge')}
                              </span>
                            )}
                            {indexFlags(index, t).map((flag) => (
                              <span key={flag} className={FLAG_BADGE}>
                                {flag}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="p-3 text-primary">
                          {indexKeysLabel(index.keys)}
                          {index.partialFilter && (
                            <span className="text-muted-foreground"> WHERE {/* i18n-ignore: SQL-style keyword */}{index.partialFilter}</span>
                          )}
                        </td>
                        <td className="p-3 text-right">
                          {indexDroppable(index) && (
                            <button
                              type="button"
                              disabled={indexesLocked}
                              onClick={() => setToDrop(index)}
                              className="p-1 hover:bg-muted text-muted-foreground hover:text-destructive rounded transition-colors disabled:opacity-40"
                              aria-label={t('schema.designer.deleteItem', { name: index.name })}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <DocumentIndexDrawer
        isOpen={drawerOpen}
        ns={ns}
        capabilities={capabilities}
        keyKinds={keyKinds}
        disabled={disabled}
        onCreate={createIndex}
        onClose={() => setDrawerOpen(false)}
      />
      <DropDocumentIndexModal
        index={toDrop}
        collection={collection}
        disabled={disabled}
        onClose={() => setToDrop(null)}
        onStage={onStage}
      />
    </div>
  );
}

function SampledFields({ connectionId, ns }: { connectionId: string; ns: { database: string; collection: string } }) {
  const { t, format } = useI18n();
  const [state, setState] = useState<SampleState>({ status: 'loading' });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    documentsSampleFields(connectionId, ns, SAMPLE_SIZE).then(
      (sample) => !cancelled && setState({ status: 'ready', sample }),
      (error: unknown) => !cancelled && setState({ status: 'error', error }),
    );
    return () => {
      cancelled = true;
    };
  }, [connectionId, ns, revision]);

  const rows = state.status === 'ready' ? sampledFieldRows(state.sample) : [];

  return (
    <div className="font-label text-xs space-y-2">
      <div className="flex items-center gap-2 text-[0.6875rem] text-muted-foreground font-sans">
        <span>
          {state.status === 'ready'
            ? t('document.structure.sampledNote', {
                count: state.sample.sampled,
                amount: format.number(state.sample.sampled),
              })
            : t('document.fields.sampling', { amount: String(SAMPLE_SIZE) })}
        </span>
        <button
          type="button"
          onClick={() => setRevision((r) => r + 1)}
          disabled={state.status === 'loading'}
          title={t('document.fields.sampleAgain')}
          aria-label={t('document.fields.sampleAgain')}
          className="ml-auto p-1 rounded-md hover:text-foreground hover:bg-accent disabled:opacity-40"
        >
          {state.status === 'loading' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
      {state.status === 'error' && <p className="text-rose-300 break-words">{invokeErrorMessage(state.error, t('document.fields.sampleFailed'), t)}</p>}
      {state.status === 'ready' && rows.length === 0 && (
        <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground">
          {t('document.fields.noDocuments')}
        </div>
      )}
      {rows.length > 0 && (
        <div className="border border-border rounded-xl overflow-hidden bg-card">
          <table className="w-full text-left border-collapse">
            <thead className="bg-background border-b border-border">
              <tr>
                <th className="p-3">{t('document.structure.fieldHead')}</th>
                <th className="p-3">{t('document.structure.typesSeen')}</th>
                <th className="p-3 text-right">{t('document.structure.presentIn')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono">
              {rows.map((row) => (
                <tr key={row.path} className="hover:bg-accent/60 transition-colors">
                  <td className="p-3 font-bold text-foreground">{row.path}</td>
                  <td className="p-3 text-primary">
                    {row.types.map((type) => `${type.label} ${type.share}%`).join(', ')}
                  </td>
                  <td className="p-3 text-right text-muted-foreground tabular-nums">{row.presence}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const sameFields = (a: { fields: ValidatorField[]; reject: boolean }, b: { fields: ValidatorField[]; reject: boolean }) =>
  JSON.stringify(a) === JSON.stringify(b);

function ValidationRules({
  collection,
  disabled,
  staged,
  onStage,
}: {
  collection: CollectionSchema;
  disabled?: boolean;
  staged: boolean;
  onStage: (change: StagedSchemaChange) => void;
}) {
  const { t } = useI18n();
  // Keyed by content: a schema reload hands over new objects even when the rules did not change.
  const validatorText = JSON.stringify(collection.validator ?? null);
  const initial = useMemo(
    () => validatorEditState(JSON.parse(validatorText) as CollectionValidator | null),
    [validatorText],
  );
  const [fields, setFields] = useState<ValidatorField[]>(initial.mode === 'fields' ? initial.fields : []);
  const [reject, setReject] = useState(initial.mode === 'fields' ? initial.reject : false);
  const [showErrors, setShowErrors] = useState(false);
  const [jsonText, setJsonText] = useState<string | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);

  // A schema reload after apply brings the server's rules; start from those.
  useEffect(() => {
    setFields(initial.mode === 'fields' ? initial.fields : []);
    setReject(initial.mode === 'fields' ? initial.reject : false);
    setShowErrors(false);
    setJsonText(null);
    setJsonError(null);
  }, [initial]);

  const pendingNote = staged && (
    <p className="text-[0.6875rem] text-amber-400 font-sans">{t('document.structure.pendingRules')}</p>
  );

  if (initial.mode === 'json') {
    const validator: CollectionValidator = initial.validator;
    const editing = jsonText !== null;
    const parsed = editing ? parseValidatorEdit(validator, jsonText, t) : null;
    const preview = parsed?.validator ? stagedValidatorChange(collection, parsed.validator, t).sql : null;
    return (
      <div className="font-label text-xs space-y-3 max-w-3xl">
        {pendingNote}
        <p className="text-[0.6875rem] text-muted-foreground font-sans">
          {t(validator.kind === 'jsonSchema' ? 'document.structure.shownAsJsonSchema' : 'document.structure.shownAsQuery', {
            level: validator.level,
            action: validator.action,
          })}
        </p>
        <textarea
          value={editing ? jsonText : validator.schema}
          readOnly={!editing}
          disabled={disabled}
          rows={14}
          spellCheck={false}
          aria-label={t('document.structure.validatorLabel')}
          onChange={(event) => {
            setJsonText(event.target.value);
            setJsonError(null);
          }}
          className={`w-full px-3 py-2 bg-background border rounded-xl text-xs font-mono text-foreground focus:outline-none focus:border-primary resize-y select-text ${
            editing ? 'border-border' : 'border-dashed border-border text-muted-foreground'
          }`}
        />
        {jsonError && <p className="field-message text-[0.6875rem] text-rose-300">{jsonError}</p>}
        {preview && <CommandPreview text={preview} />}
        <div className="flex items-center justify-end gap-2">
          {editing ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setJsonText(null);
                  setJsonError(null);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-background hover:bg-accent text-foreground border border-border text-xs font-medium transition-colors"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (!parsed?.validator) {
                    setJsonError(parsed?.error ?? null);
                    return;
                  }
                  onStage(stagedValidatorChange(collection, parsed.validator, t));
                  setJsonText(null);
                }}
                className={primaryButton}
              >
                <Check className="w-4 h-4" />
                <span>{t('document.structure.stage')}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setJsonText(validator.schema)}
              className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background hover:bg-accent border border-border text-xs font-medium disabled:opacity-50"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{t('document.structure.editAsJson')}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const rowErrors = fieldErrors(fields, t);
  const valid = rowErrors.every((error) => error === null);
  const changed = !sameFields({ fields, reject }, { fields: initial.fields, reject: initial.reject });
  const next = validatorFromFields(fields, reject);
  const unchangedEmpty = next === null && collection.validator == null;

  return (
    <form
      className="space-y-4 max-w-3xl"
      onSubmit={(event) => {
        event.preventDefault();
        setShowErrors(true);
        if (!valid || !changed || unchangedEmpty || disabled) return;
        onStage(stagedValidatorChange(collection, next, t));
      }}
    >
      {pendingNote}
      <p className="text-[0.6875rem] text-muted-foreground font-sans">{t('document.structure.rulesNote')}</p>
      <ValidatorFieldsEditor
        idPrefix={`structure-${collection.id}`}
        fields={fields}
        reject={reject}
        disabled={disabled}
        showErrors={showErrors}
        onFieldsChange={setFields}
        onRejectChange={setReject}
      />
      {changed && !unchangedEmpty && valid && <CommandPreview text={stagedValidatorChange(collection, next, t).sql} />}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={!changed}
          onClick={() => {
            setFields(initial.fields);
            setReject(initial.reject);
            setShowErrors(false);
          }}
          className="px-2.5 py-1.5 rounded-lg bg-background hover:bg-accent text-foreground border border-border text-xs font-medium transition-colors disabled:opacity-50"
        >
          {t('document.structure.revert')}
        </button>
        <button
          type="submit"
          disabled={disabled || !changed || unchangedEmpty || (showErrors && !valid)}
          className={primaryButton}
        >
          <Check className="w-4 h-4" />
          <span>{t('document.structure.stage')}</span>
        </button>
      </div>
    </form>
  );
}

function CommandPreview({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <div className="rounded-xl bg-background border border-primary/20 p-2.5 space-y-1">
      <div className="text-[0.625rem] font-bold uppercase tracking-wider text-primary">{t('document.commandPreview')}</div>
      <pre className="text-[0.6875rem] font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed select-text">
        {text}
      </pre>
    </div>
  );
}
