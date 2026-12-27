import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useIsPresent } from 'motion/react';
import { AlertTriangle, FileInput, Loader2, X } from 'lucide-react';
import type { ImportEncoding, ImportFileInfo, ImportFormat } from '@db/shared';
import { useI18n } from '../../i18n';
import type { DatabaseDialect, Environment, PendingImport } from '../../types';
import { useMenuModalGate } from '../../lib/commands/useMenuModalGate';
import { keepTabInside } from '../../lib/focusTrap';
import { ARMED_MS, confirmStep, isArmed, type Armed } from '../../lib/import/confirmImport';
import { importIo } from '../../lib/import/importIo';
import {
  createImportSession,
  pendingImportOf,
  type ImportProblems,
  type ImportSession,
  type ImportState,
} from '../../lib/import/importSession';
import {
  importTargetName,
  needsProductionConfirm,
  stageState,
  type ImportTarget,
} from '../../lib/import/importTarget';
import { fileErrorMessage, issueMessage, issuePlaces } from '../../lib/import/importText';
import { unfilledRequired } from '../../lib/import/mapping';
import { cutText, previewRows } from '../../lib/import/previewRows';
import type { RowIssue, ScanResult } from '../../lib/import/scanImport';
import { invokeErrorMessage } from '../../lib/invokeError';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';
import { toast } from '../../lib/toast';
import { Checkbox } from '../ui/Checkbox';
import { ErrorNotice } from '../ui/ErrorNotice';
import { Modal, ModalPanel } from '../ui/Modal';
import { Select, type SelectOption } from '../ui/Select';
import { ImportMappingTable } from './ImportMappingTable';
import { ImportPreview } from './ImportPreview';

const MAX_NAMES = 5;
const MAX_DUPLICATES = 3;
const NO_ISSUES: RowIssue[] = [];

const ENCODINGS: SelectOption<ImportEncoding | ''>[] = [
  { value: 'utf-8', label: 'UTF-8' }, // i18n-ignore: encoding name
  { value: 'utf-16le', label: 'UTF-16 LE' }, // i18n-ignore: encoding name
  { value: 'utf-16be', label: 'UTF-16 BE' }, // i18n-ignore: encoding name
  { value: 'windows-1252', label: 'Windows-1252' }, // i18n-ignore: encoding name
];

const DELIMITERS = [
  { value: ',', name: 'comma' },
  { value: ';', name: 'semicolon' },
  { value: '\t', name: 'tab' },
  { value: '|', name: 'pipe' },
] as const;

interface ImportPanelProps {
  target: ImportTarget;
  environment: Environment | undefined;
  /** Why the import cannot be staged now; staged changes can move while the dialog is open. */
  blocked: string | null;
  /** Stages the import; `false` when it was refused. */
  onStage: (item: PendingImport) => boolean;
  onClose: () => void;
}

/** Mounted inside an OverlayPresence, once per opening. The dialog owns `file` and releases it. */
export function ImportDialog({
  connectionId,
  file,
  dialect,
  ...panel
}: ImportPanelProps & { connectionId: string; file: ImportFileInfo; dialect: DatabaseDialect }) {
  const { t } = useI18n();
  const latestT = useRef(t);
  latestT.current = t;
  const { target } = panel;
  const [session] = useState(() =>
    createImportSession({ file, target, dialect }, importIo(connectionId, target), () => latestT.current)
  );
  // The exit animation keeps the dialog mounted after it closed.
  const isPresent = useIsPresent();
  useEffect(() => {
    if (!isPresent) return;
    session.start();
    return () => session.stop();
  }, [session, isPresent]);

  return <ImportPanel session={session} {...panel} />;
}

export function ImportPanel({
  session,
  target,
  environment,
  blocked,
  onStage,
  onClose,
}: ImportPanelProps & { session: ImportSession }) {
  const { t, format } = useI18n();
  const state = useSyncExternalStore(session.subscribe, session.state, session.state);
  const { summary, scan, phase } = state;
  const heading = useId();
  const panel = useRef<HTMLDivElement>(null);
  const firstControl = useRef<HTMLButtonElement>(null);
  const submitted = useRef(false);
  const heldEnter = useRef(false);
  const isPresent = useIsPresent();
  const [armedFor, setArmedFor] = useState<Armed | null>(null);
  useMenuModalGate('import', true);

  useEffect(() => firstControl.current?.focus(), []);

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
      keepTabInside(event, panel.current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, onClose]);

  useEffect(() => {
    if (!armedFor) return;
    const timeout = window.setTimeout(() => setArmedFor(null), ARMED_MS);
    return () => window.clearTimeout(timeout);
  }, [armedFor]);

  const problems = session.problems();
  const hasProblem = problems.mapping.length > 0 || problems.field !== null;
  const stage = stageState(scan, problems.mapping, state.skipErrors);
  const production = needsProductionConfirm(environment);
  const armed = stage.ready && isArmed(armedFor, scan, performance.now());
  const needsMapping = summary !== null && (target.kind === 'table' || summary.format === 'csv');

  const { firstRows, emptyAsNull, mapping, fields } = state;
  const preview = useMemo(
    () =>
      summary && phase === 'ready' && !hasProblem
        ? previewRows(
            firstRows,
            { columns: summary.columns, format: summary.format, emptyAsNull, target: session.target() },
            scan?.issues ?? NO_ISSUES,
            t
          )
        : null,
    // `session.target()` follows from `mapping` and `fields`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, summary, phase, hasProblem, firstRows, emptyAsNull, mapping, fields, scan, t]
  );

  const review = () => {
    const now = performance.now();
    const step = confirmStep({
      scan,
      ready: stage.ready,
      blocked: blocked !== null,
      production,
      armed: armedFor,
      now,
      submitted: submitted.current,
      leaving: !isPresent,
      repeated: heldEnter.current,
    });
    if (step === 'arm' && scan) setArmedFor({ scan, until: now + ARMED_MS });
    const item = step === 'stage' ? pendingImportOf(session) : null;
    if (!item) return;
    submitted.current = true;
    submitted.current = onStage(item);
  };

  const chooseAnother = () => {
    session
      .chooseFile(t('import.pickTitle'))
      .catch((error: unknown) => toast.error(invokeErrorMessage(error, t('import.pickFailed'), t)));
  };

  return (
    <Modal>
      <ModalPanel
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        className="w-full max-w-4xl max-h-full bg-popover border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col text-popover-foreground"
      >
        <header className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 bg-background/60 shrink-0">
          <h2 id={heading} className="font-label text-xs font-bold text-foreground break-words min-w-0">
            {t('import.title', { name: importTargetName(target) })}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
            aria-label={t('import.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="p-4 space-y-4 overflow-y-auto text-xs min-h-0">
          <div className="flex flex-wrap items-center gap-2">
            <FileInput className="w-4 h-4 text-primary shrink-0" />
            <span className="font-mono text-foreground truncate min-w-0" title={state.file.name}>
              {state.file.name}
            </span>
            <button
              ref={firstControl}
              type="button"
              onClick={chooseAnother}
              className="pressable px-2.5 py-1 rounded-lg border border-border hover:bg-accent text-foreground font-label transition-colors"
            >
              {t('import.chooseAnother')}
            </button>
          </div>

          {production && <Warning>{t('import.production')}</Warning>}
          {blocked && <Warning>{blocked}</Warning>}

          <FileOptionsRow state={state} session={session} target={target} />

          {phase === 'failed' && state.error && <Problem message={fileErrorMessage(state.error, t)} />}
          {phase === 'ready' && summary?.replacedCharacters && <Warning>{t('import.replacedCharacters')}</Warning>}

          {needsMapping && phase !== 'failed' && (
            <section className="space-y-2">
              <SectionTitle>{t('import.mapping.title')}</SectionTitle>
              <ImportMappingTable
                table={target.kind === 'table' ? target.table : undefined}
                state={state}
                session={session}
              />
              <MappingProblems problems={problems} />
              {phase === 'ready' && target.kind === 'table' && !hasProblem && (
                <UnfilledColumns names={unfilledRequired(mapping, target.table)} />
              )}
            </section>
          )}

          {scan && summary && scan.issues.length > 0 && <ImportErrors scan={scan} format={summary.format} />}

          {preview && preview.rows.length > 0 && (
            <section className="space-y-2">
              <SectionTitle>{t('import.preview.title')}</SectionTitle>
              <ImportPreview data={preview} format={summary?.format ?? 'csv'} />
            </section>
          )}

          {state.scanError && <Problem message={state.scanError} />}
        </div>

        <footer className="px-4 py-3 border-t border-border bg-background/60 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs shrink-0">
          <ImportStatus state={state} checking={phase === 'ready' && !hasProblem} />
          {scan !== null && scan.errorRows > 0 && (
            <label className="flex items-center gap-2 text-foreground font-label">
              <Checkbox checked={state.skipErrors} onCheckedChange={session.setSkipErrors} />
              {t('import.skipErrors', { count: scan.errorRows, amount: format.number(scan.errorRows) })}
            </label>
          )}
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="pressable px-3 py-1.5 rounded-lg hover:bg-accent text-muted-foreground text-xs transition-colors"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              type="button"
              disabled={!stage.ready || blocked !== null}
              title={blocked ?? undefined}
              onClick={review}
              onPointerDown={() => {
                heldEnter.current = false;
              }}
              onKeyDown={(event) => {
                heldEnter.current = event.key === 'Enter' && event.repeat;
              }}
              className={`pressable px-4 py-1.5 rounded-lg text-xs font-semibold shadow-md transition-colors disabled:opacity-50 ${
                armed
                  ? 'bg-amber-600 hover:bg-amber-500 text-white'
                  : 'bg-primary hover:bg-primary/90 text-primary-foreground'
              }`}
            >
              <span aria-live="polite">
                {armed
                  ? t('import.clickAgain')
                  : stage.ready
                    ? t('import.reviewCount', { count: stage.rows, amount: format.number(stage.rows) })
                    : t('import.review')}
              </span>
            </button>
          </div>
        </footer>
      </ModalPanel>
    </Modal>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-[0.625rem] font-bold tracking-wide text-muted-foreground font-label">{children}</h3>;
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[0.6875rem] font-label flex items-start gap-2"
    >
      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <div role="alert">
      <ErrorNotice
        className="p-2.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive"
        message={message}
      />
    </div>
  );
}

function FileOptionsRow({
  state,
  session,
  target,
}: {
  state: ImportState;
  session: ImportSession;
  target: ImportTarget;
}) {
  const { t } = useI18n();
  const { summary, options } = state;
  if (!state.offersOptions) return null;
  const isCsv = summary ? summary.format === 'csv' : !/\.(json|jsonl|ndjson)$/i.test(state.file.name);
  const detected = t('import.options.detected');
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
      {isCsv && (
        <Option label={t('import.options.delimiter')}>
          <Select
            size="sm"
            className="w-44"
            aria-label={t('import.options.delimiter')}
            placeholder={detected}
            value={options.delimiter ?? summary?.delimiter ?? ''}
            options={DELIMITERS.map(({ value, name }) => ({ value, label: t(`import.delimiters.${name}`) }))}
            onChange={(delimiter) => session.setOptions({ delimiter })}
          />
        </Option>
      )}
      <Option label={t('import.options.encoding')}>
        <Select
          size="sm"
          className="w-44"
          aria-label={t('import.options.encoding')}
          placeholder={detected}
          value={options.encoding ?? summary?.encoding ?? ''}
          options={ENCODINGS}
          onChange={(encoding) => encoding && session.setOptions({ encoding })}
        />
      </Option>
      {isCsv && (
        <CheckOption checked={options.hasHeader} onChange={(hasHeader) => session.setOptions({ hasHeader })}>
          {t('import.options.header')}
        </CheckOption>
      )}
      {summary && (isCsv || target.kind === 'table') && (
        <CheckOption checked={state.emptyAsNull} onChange={session.setEmptyAsNull}>
          {t(target.kind === 'table' ? 'import.options.emptyAsNull' : 'import.options.emptyAsMissing')}
        </CheckOption>
      )}
    </div>
  );
}

function Option({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-[0.625rem] font-bold tracking-wide text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

function CheckOption({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex items-center gap-2 h-7 text-foreground font-label">
      <Checkbox checked={checked} onCheckedChange={onChange} />
      {children}
    </label>
  );
}

function MappingProblems({ problems }: { problems: ImportProblems }) {
  const { t } = useI18n();
  const messages = problems.mapping
    .slice(0, MAX_DUPLICATES)
    .map((issue) =>
      issue.kind === 'nothingMapped'
        ? t('import.mapping.nothingMapped')
        : t('import.mapping.duplicate', { column: issue.column })
    );
  if (problems.field) messages.push(problems.field.text(t));
  return messages.map((message) => <Problem key={message} message={message} />);
}

function UnfilledColumns({ names }: { names: string[] }) {
  const { t, format } = useI18n();
  if (names.length === 0) return null;
  const columns = names.slice(0, MAX_NAMES).join(', ');
  const more = names.length - MAX_NAMES;
  return (
    <Warning>
      {more > 0
        ? t('import.mapping.unfilledMore', { count: more, amount: format.number(more), columns })
        : t('import.mapping.unfilled', { count: names.length, columns })}
    </Warning>
  );
}

function ImportErrors({ scan, format: fileFormat }: { scan: ScanResult; format: ImportFormat }) {
  const { t, format } = useI18n();
  const places = issuePlaces(fileFormat, scan.issues);
  const heading = 'sticky top-0 bg-popover border-b border-border px-2 py-1 font-semibold';
  return (
    <section className="space-y-2">
      <SectionTitle>{t('import.errors.title')}</SectionTitle>
      <div
        role="region"
        aria-label={t('import.errors.title')}
        tabIndex={0}
        className="max-h-48 overflow-auto rounded-xl border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <table className="w-full border-separate border-spacing-0 text-left text-[0.6875rem]">
          <thead>
            <tr className="text-muted-foreground font-label">
              {places.record && <th scope="col" className={heading}>{t('import.errors.record')}</th>}
              {places.line && <th scope="col" className={heading}>{t('import.errors.line')}</th>}
              <th scope="col" className={heading}>{t('import.errors.column')}</th>
              <th scope="col" className={heading}>{t('import.errors.value')}</th>
              <th scope="col" className={heading}>{t('import.errors.problem')}</th>
            </tr>
          </thead>
          <tbody>
            {scan.issues.map(({ row, line, column, value, issue }, index) => (
              <tr key={index} className="align-top">
                {places.record && <td className="px-2 py-1 font-mono text-muted-foreground">{row + 1}</td>}
                {places.line && <td className="px-2 py-1 font-mono text-muted-foreground">{line}</td>}
                <td className="px-2 py-1 font-mono max-w-40 truncate" title={column && cutText(column)}>
                  {column && cutText(column)}
                </td>
                <td className="px-2 py-1 font-mono max-w-56 truncate" title={value && cutText(value)}>
                  {value && cutText(value)}
                </td>
                <td className="px-2 py-1 text-rose-300 break-words">{issueMessage(issue, t)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {scan.issueCount > scan.issues.length && (
        <p className="text-muted-foreground">
          {t('import.errors.showingFirst', { count: format.number(scan.issueCount) })}
        </p>
      )}
    </section>
  );
}

function ImportStatus({ state, checking }: { state: ImportState; checking: boolean }) {
  const { t, format } = useI18n();
  const { phase, scan, scanned, summary, scanError } = state;
  const busy = phase === 'reading' || (checking && !scan && !scanError);

  let message = '';
  if (phase === 'reading') message = t('import.status.reading');
  else if (busy) message = t('import.status.checking');
  else if (scan?.rowCount === 0) message = t('import.status.noRows');
  else if (scan && scan.errorRows > 0) {
    message = t('import.status.rowsWithErrors', {
      count: scan.errorRows,
      amount: format.number(scan.errorRows),
      total: format.number(scan.rowCount),
    });
  } else if (scan) {
    message = t('import.status.ready', { count: scan.rowCount, amount: format.number(scan.rowCount) });
  }

  return (
    <div className="flex items-center gap-2 text-muted-foreground font-label">
      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      <span role="status">{message}</span>
      {/* Outside the live region: a screen reader would read out every page. */}
      {phase === 'ready' && busy && summary && (
        <span className="font-mono">
          {t('import.status.progress', { done: format.number(scanned), total: format.number(summary.rowCount) })}
        </span>
      )}
    </div>
  );
}
