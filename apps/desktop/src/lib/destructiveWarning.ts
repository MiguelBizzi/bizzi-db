import type { Environment, Paradigm, StatementRisk } from '@db/shared';
import type { T } from '../i18n';
import type { SessionHold } from './connectionSessions';

const CHECK_TIMEOUT_MS = 3000;
/** `MAX_RISKS` in `crates/core/src/risk.rs`: a list this long may have been cut. */
const RISK_LIMIT = 100;

function withinTime<V>(work: Promise<V>, ms: number): Promise<V> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** Whether to run `text`. Only the user's own answer can stop it: a failed or slow check lets it run. */
export async function mayRun({
  text,
  environment,
  enabled,
  findRisks,
  ask,
  timeoutMs = CHECK_TIMEOUT_MS,
}: {
  text: string;
  environment: Environment | undefined;
  enabled: boolean;
  findRisks: (text: string) => Promise<StatementRisk[]>;
  ask: (risks: StatementRisk[]) => Promise<boolean>;
  timeoutMs?: number;
}): Promise<boolean> {
  if (!enabled || environment !== 'production') return true;
  let risks: StatementRisk[];
  try {
    risks = await withinTime(findRisks(text), timeoutMs);
  } catch {
    return true;
  }
  return risks.length === 0 || ask(risks);
}

export function riskMessage(risk: StatementRisk, paradigm: Paradigm, t: T): string {
  switch (risk.kind) {
    case 'updateAll':
      return t(paradigm === 'document' ? 'warning.updateAllDocuments' : 'warning.updateAll');
    case 'deleteAll':
      return t(paradigm === 'document' ? 'warning.deleteAllDocuments' : 'warning.deleteAll');
    case 'truncate':
      return t('warning.truncate');
    case 'drop':
      return risk.object ? t('warning.drop', { name: risk.object }) : t('warning.dropUnnamed');
    case 'destructiveAlter':
      return t('warning.destructiveAlter');
  }
}

export interface WarningSummary {
  messages: { message: string; count: number }[];
  /** Every distinct statement, in script order. */
  code: string;
  mayHaveMore: boolean;
}

export function warningSummary(risks: StatementRisk[], paradigm: Paradigm, t: T): WarningSummary {
  const counts = new Map<string, number>();
  for (const risk of risks) {
    const message = riskMessage(risk, paradigm, t);
    counts.set(message, (counts.get(message) ?? 0) + 1);
  }
  return {
    messages: [...counts].map(([message, count]) => ({ message, count })),
    code: [...new Set(risks.map((risk) => risk.sql))].join('\n\n'),
    mayHaveMore: risks.length >= RISK_LIMIT,
  };
}

/** The app shows one question at a time. `onChange` gets the open one, or `null`. */
export function createRunQuestions<Q>(onChange: (question: Q | null) => void) {
  let settle: ((run: boolean) => void) | null = null;
  return {
    /** `false` at once when another question is open or the run was already withdrawn. */
    ask(question: Q, withdrawn: AbortSignal): Promise<boolean> {
      if (settle || withdrawn.aborted) return Promise.resolve(false);
      return new Promise((resolve) => {
        const cancel = () => settle?.(false);
        settle = (run) => {
          settle = null;
          withdrawn.removeEventListener('abort', cancel);
          onChange(null);
          resolve(run);
        };
        withdrawn.addEventListener('abort', cancel);
        onChange(question);
      });
    },
    answer(run: boolean): void {
      settle?.(run);
    },
  };
}

/** Keeps an editor to one waiting run, so a second press of Run does not queue another. */
export function createRunGate() {
  let waiting: AbortController | null = null;
  let onScreen = true;
  return {
    async confirm(ask: (withdrawn: AbortSignal) => Promise<boolean>): Promise<boolean> {
      if (waiting) return false;
      waiting = new AbortController();
      if (!onScreen) waiting.abort();
      try {
        return await ask(waiting.signal);
      } finally {
        waiting = null;
      }
    },
    /** The editor left the screen: its runs may no longer ask. One that needs no answer goes ahead. */
    withdraw(): void {
      onScreen = false;
      waiting?.abort();
    },
    resume(): void {
      onScreen = true;
    },
  };
}

/**
 * Returns whether a run asked for now would still reach the same database. A connection that is
 * already closed passes, so that the backend says why nothing ran.
 */
export function connectionCheck(hold: SessionHold): () => boolean {
  const wasOpen = hold.canSend();
  return () => (wasOpen ? hold.canSend() : !hold.moved());
}
