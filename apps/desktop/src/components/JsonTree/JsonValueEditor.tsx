import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Code, ListTree, Search } from 'lucide-react';
import type { PathExpression } from '@db/database';
import { useI18n } from '../../i18n';
import { currentPlatform } from '../../lib/commands/shortcutLabel';
import type { TreePath } from '../../lib/document/docTree';
import { invokeErrorMessage } from '../../lib/invokeError';
import { editText, editTree, settledDraft, showText, showTree, type TreeDraft } from '../../lib/jsonTree/draft';
import type { TreeFormat } from '../../lib/jsonTree/format';
import { searchTree } from '../../lib/jsonTree/treeSearch';
import { togglesForTree } from '../../lib/jsonTree/treeView';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';
import { toast } from '../../lib/toast';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { SegmentedControl } from '../ui/SegmentedControl';
import { JsonTextEditor } from './JsonTextEditor';
import { JsonTreeView, useTreePlace, type JsonTreeHandle, type TreeEditState } from './JsonTreeView';

export interface JsonValueEditorProps {
  /** `draft.error` is for the host to show, in the style of its own dialog. */
  draft: TreeDraft;
  /** Must set the draft it is given: an edit is committed and read back in the same event. */
  onDraftChange: (next: TreeDraft) => void;
  format: TreeFormat;
  rootLabel: string;
  /** Accessible name of the text editor, when "Text" does not say enough. */
  textLabel?: string;
  readOnly: boolean;
  /** Paths that cannot be edited, renamed or removed (a document's `_id`). */
  isLocked?: (path: TreePath) => boolean;
  pathExpressions: (path: TreePath, container: boolean) => PathExpression[];
  mayBeRounded?: boolean;
  /** For a draft that opens in Text on an empty template: the caret starts on its second line. */
  placeCaretInside?: boolean;
  /** True while an inline edit holds text that is not valid. */
  onPendingInvalid: (invalid: boolean) => void;
  /** Mod-Enter in either mode, once an open edit is in the draft. */
  onSaveKey: () => void;
}

export function JsonValueEditor({
  draft,
  onDraftChange,
  format,
  rootLabel,
  textLabel,
  readOnly,
  isLocked,
  pathExpressions,
  mayBeRounded = false,
  placeCaretInside = false,
  onPendingInvalid,
  onSaveKey,
}: JsonValueEditorProps) {
  const { t, format: formatters } = useI18n();
  const covered = useWorkspaceCovered();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const treeRef = useRef<JsonTreeHandle>(null);
  const [query, setQuery] = useState('');
  const [editState, setEditState] = useState<TreeEditState>('closed');
  // Only what opens first takes the focus; after a switch it stays on the switch.
  const [switched, setSwitched] = useState(false);

  const debouncedQuery = useDebouncedValue(query);
  const wantedQuery = query.trim() === '' ? '' : debouncedQuery;
  // An open edit holds the search still, so that its row cannot be filtered out.
  const heldQuery = useRef(wantedQuery);
  if (editState === 'closed') heldQuery.current = wantedQuery;
  const appliedQuery = heldQuery.current;
  const place = useTreePlace(appliedQuery);

  const tree = draft.mode === 'tree' ? draft.tree : null;
  const search = useMemo(() => (tree ? searchTree(tree, appliedQuery) : null), [tree, appliedQuery]);

  const invalid = editState === 'invalid';
  const onPendingInvalidRef = useRef(onPendingInvalid);
  onPendingInvalidRef.current = onPendingInvalid;
  useLayoutEffect(() => {
    if (!invalid) return;
    onPendingInvalidRef.current(true);
    return () => onPendingInvalidRef.current(false);
  }, [invalid]);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const latest = useRef({ draft, query, readOnly, onDraftChange, onSaveKey });
  latest.current = { draft, query, readOnly, onDraftChange, onSaveKey };

  const commitEdit = () => treeRef.current?.commitEdit() ?? true;

  const switchMode = async (mode: TreeDraft['mode']) => {
    if (mode === draft.mode || !commitEdit()) return;
    setSwitched(true);
    const asked = latest.current.draft;
    if (mode === 'text') {
      onDraftChange(showText(asked, format));
      return;
    }
    try {
      const shown = await showTree(asked, format);
      if (!mounted.current) return;
      const { draft: current, onDraftChange: change } = latest.current;
      const settled = settledDraft(current, asked, shown);
      if (settled === current) return;
      change(settled);
      // In Text the draft still holds the tree that was left.
      place.setSearchToggled((toggles) => togglesForTree(toggles, asked.tree, settled.tree));
    } catch (error) {
      toast.error(invokeErrorMessage(error, t('table.json.readFailed'), t));
    }
  };

  const save = () => {
    if (!latest.current.readOnly && commitEdit()) latest.current.onSaveKey();
  };

  // On document: the dialogs close on an Escape that reaches window, wherever the focus is. An open
  // menu or type picker also listens on document, and takes the key itself.
  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      const root = rootRef.current;
      if (!root) return;
      const claim = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      if (event.key === 'Escape') {
        const inside = root.contains(event.target as Node);
        if (inside && (event.defaultPrevented || event.isComposing)) {
          event.stopPropagation();
          return;
        }
        if (root.querySelector('[aria-haspopup][aria-expanded="true"]')) return;
        if (treeRef.current?.cancelEdit()) {
          claim();
        } else if (treeRef.current && latest.current.query !== '') {
          claim();
          setQuery('');
        }
        return;
      }
      const mod = currentPlatform() === 'macos' ? event.metaKey : event.ctrlKey;
      if (!mod || event.altKey || event.shiftKey || event.defaultPrevented) return;
      if (event.key === 'Enter') {
        claim();
        if (!event.repeat) save();
      } else if (event.key.toLowerCase() === 'f' && searchRef.current) {
        claim();
        searchRef.current.focus();
        searchRef.current.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // `save` reads everything through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [covered]);

  const matchCount = search?.matches.size ?? 0;
  const amount = formatters.number(matchCount);

  return (
    <div ref={rootRef} className="h-full min-h-0 flex flex-col">
      <div className="shrink-0 px-4 py-2 border-b border-border flex items-center gap-2 flex-wrap">
        <SegmentedControl
          label={t('table.json.mode')}
          value={draft.mode}
          segments={[
            { value: 'tree', label: t('table.json.tree'), Icon: ListTree },
            { value: 'text', label: t('table.json.text'), Icon: Code },
          ]}
          onChange={(mode) => void switchMode(mode)}
        />
        {tree && (
          <>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-muted-foreground" />
              <input
                ref={searchRef}
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder={t('table.json.searchPlaceholder')}
                aria-label={t('table.json.searchPlaceholder')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="pl-8 pr-3 py-1 bg-background border border-border rounded-lg text-xs font-mono placeholder:font-label text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary w-48 sm:w-60"
              />
            </div>
            {search && matchCount > 0 && (
              <span role="status" className="text-xs font-label text-muted-foreground">
                {t('table.json.matches', { count: matchCount, amount: search.truncated ? `${amount}+` : amount })}
              </span>
            )}
          </>
        )}
      </div>

      {mayBeRounded && (
        <div className="shrink-0 mx-4 mt-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[0.6875rem] font-label flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{t('table.json.mayBeRounded')}</span>
        </div>
      )}

      <div className="flex-1 min-h-0">
        {tree ? (
          <JsonTreeView
            ref={treeRef}
            place={place}
            tree={tree}
            format={format}
            rootLabel={rootLabel}
            search={search}
            query={appliedQuery}
            readOnly={readOnly}
            isLocked={isLocked}
            pathExpressions={pathExpressions}
            autoFocus={!switched}
            onTreeChange={(next) => onDraftChange(editTree(latest.current.draft, next))}
            onEditState={setEditState}
            onClearSearch={() => setQuery('')}
          />
        ) : (
          <JsonTextEditor
            label={textLabel ?? t('table.json.text')}
            value={draft.text}
            error={draft.error}
            readOnly={readOnly}
            autoFocus={!switched}
            placeCaretInside={placeCaretInside && !switched}
            onChange={(text) => onDraftChange(editText(latest.current.draft, text))}
            onSaveKey={save}
          />
        )}
      </div>
    </div>
  );
}
