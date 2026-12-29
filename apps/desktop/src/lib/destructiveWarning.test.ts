import { afterEach, describe, expect, jest, test } from 'bun:test';
import type { RiskKind, StatementRisk } from '@db/shared';
import { tEn } from '../i18n';
import type { ConnectionProfile } from '../types';
import { createConnectionSessions } from './connectionSessions';
import {
  connectionCheck,
  createRunGate,
  createRunQuestions,
  mayRun,
  riskMessage,
  warningSummary,
} from './destructiveWarning';

const risk = (kind: RiskKind, sql = 'x', object?: string | null): StatementRisk => ({ kind, sql, object });
const DELETE_ALL = risk('deleteAll', 'DELETE FROM users');

function recorder(risks: StatementRisk[] = [DELETE_ALL], answer = true) {
  const checked: string[] = [];
  const asked: StatementRisk[][] = [];
  return {
    checked,
    asked,
    findRisks: async (text: string) => {
      checked.push(text);
      return risks;
    },
    ask: async (found: StatementRisk[]) => {
      asked.push(found);
      return answer;
    },
  };
}

describe('mayRun', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  const base = { text: 'DELETE FROM users', environment: 'production', enabled: true } as const;

  test('checks nothing outside production or with the warning off', async () => {
    const calls = recorder();
    expect(await mayRun({ ...base, ...calls, environment: 'staging' })).toBe(true);
    expect(await mayRun({ ...base, ...calls, environment: 'development' })).toBe(true);
    expect(await mayRun({ ...base, ...calls, environment: undefined })).toBe(true);
    expect(await mayRun({ ...base, ...calls, enabled: false })).toBe(true);
    expect(calls.checked).toEqual([]);
    expect(calls.asked).toEqual([]);
  });

  test('runs without asking when nothing is destructive', async () => {
    const calls = recorder([]);
    expect(await mayRun({ ...base, ...calls })).toBe(true);
    expect(calls.checked).toEqual(['DELETE FROM users']);
    expect(calls.asked).toEqual([]);
  });

  test('does what the user answers', async () => {
    for (const answer of [true, false]) {
      const calls = recorder([DELETE_ALL], answer);
      expect(await mayRun({ ...base, ...calls })).toBe(answer);
      expect(calls.asked).toEqual([[DELETE_ALL]]);
    }
  });

  test('runs without asking when the check fails', async () => {
    const calls = recorder();
    const findRisks = () => Promise.reject(new Error('no'));
    expect(await mayRun({ ...base, ...calls, findRisks })).toBe(true);
    expect(calls.asked).toEqual([]);
  });

  test('runs without asking when the check hangs, even if it answers later', async () => {
    const calls = recorder();
    let answerLate: (risks: StatementRisk[]) => void = () => {};
    const findRisks = () => new Promise<StatementRisk[]>((resolve) => (answerLate = resolve));
    expect(await mayRun({ ...base, ...calls, findRisks, timeoutMs: 5 })).toBe(true);
    answerLate([DELETE_ALL]);
    await Promise.resolve();
    expect(calls.asked).toEqual([]);
  });

  test('waits for an answer longer than for the check', async () => {
    jest.useFakeTimers();
    let found!: (risks: StatementRisk[]) => void;
    const findRisks = () => new Promise<StatementRisk[]>((resolve) => (found = resolve));
    let answer!: (run: boolean) => void;
    let asked!: () => void;
    const questionOpen = new Promise<void>((resolve) => (asked = resolve));
    const ask = () => {
      asked();
      return new Promise<boolean>((resolve) => (answer = resolve));
    };
    const run = mayRun({ ...base, findRisks, ask, timeoutMs: 5 });
    found([DELETE_ALL]);
    await questionOpen;
    jest.advanceTimersByTime(60_000);
    answer(false);
    expect(await run).toBe(false);
  });
});

describe('riskMessage', () => {
  test('names each kind', () => {
    const message = (kind: RiskKind) => riskMessage(risk(kind), 'relational', tEn);
    expect(message('updateAll')).toBe('UPDATE without WHERE can change every row.');
    expect(message('deleteAll')).toBe('DELETE without WHERE can remove every row.');
    expect(message('truncate')).toBe('TRUNCATE removes every row.');
    expect(message('destructiveAlter')).toBe('This ALTER can lose data.');
  });

  test('names what a drop removes when it is known', () => {
    expect(riskMessage(risk('drop', 'x', 'users'), 'relational', tEn)).toBe('DROP permanently deletes users.');
    expect(riskMessage(risk('drop', 'x', null), 'relational', tEn)).toBe('This DROP cannot be undone.');
    expect(riskMessage(risk('drop'), 'relational', tEn)).toBe('This DROP cannot be undone.');
  });

  test('speaks of documents on a document database', () => {
    expect(riskMessage(risk('updateAll'), 'document', tEn)).toBe('An empty filter changes every document.');
    expect(riskMessage(risk('deleteAll'), 'document', tEn)).toBe('An empty filter removes every document.');
  });
});

describe('warningSummary', () => {
  test('counts repeated messages and shows each text once', () => {
    const summary = warningSummary(
      [
        risk('deleteAll', 'DELETE FROM a'),
        risk('drop', 'DROP TABLE b, c', 'b'),
        risk('drop', 'DROP TABLE b, c', 'c'),
        risk('deleteAll', 'DELETE FROM d'),
        risk('deleteAll', 'DELETE FROM a'),
      ],
      'relational',
      tEn,
    );
    expect(summary).toEqual({
      messages: [
        { message: 'DELETE without WHERE can remove every row.', count: 3 },
        { message: 'DROP permanently deletes b.', count: 1 },
        { message: 'DROP permanently deletes c.', count: 1 },
      ],
      code: 'DELETE FROM a\n\nDROP TABLE b, c\n\nDELETE FROM d',
      mayHaveMore: false,
    });
  });

  test('says the list may be cut once it is full', () => {
    const full = (length: number) => warningSummary(Array.from({ length }, () => DELETE_ALL), 'relational', tEn);
    expect(full(99).mayHaveMore).toBe(false);
    expect(full(100).mayHaveMore).toBe(true);
  });
});

describe('run questions', () => {
  function setup() {
    const shown: (string | null)[] = [];
    return { shown, questions: createRunQuestions<string>((question) => shown.push(question)) };
  }

  test('one stays open until it is answered', async () => {
    const { shown, questions } = setup();
    const answer = questions.ask('first', new AbortController().signal);
    expect(shown).toEqual(['first']);
    questions.answer(true);
    expect(await answer).toBe(true);
    expect(shown).toEqual(['first', null]);
  });

  test('a second one is refused and leaves the first open', async () => {
    const { shown, questions } = setup();
    const first = questions.ask('first', new AbortController().signal);
    expect(await questions.ask('second', new AbortController().signal)).toBe(false);
    expect(shown).toEqual(['first']);
    questions.answer(true);
    expect(await first).toBe(true);
  });

  test('withdrawing the run closes its question', async () => {
    const { shown, questions } = setup();
    const run = new AbortController();
    const answer = questions.ask('first', run.signal);
    run.abort();
    expect(await answer).toBe(false);
    expect(shown).toEqual(['first', null]);
  });

  test('a run withdrawn during the check never opens one', async () => {
    const { shown, questions } = setup();
    expect(await questions.ask('first', AbortSignal.abort())).toBe(false);
    expect(shown).toEqual([]);
  });

  test('an old run or a repeated answer does not touch the next question', async () => {
    const { shown, questions } = setup();
    const old = new AbortController();
    const first = questions.ask('first', old.signal);
    questions.answer(true);
    questions.answer(true);
    await first;
    const second = questions.ask('second', new AbortController().signal);
    old.abort();
    expect(shown).toEqual(['first', null, 'second']);
    questions.answer(false);
    expect(await second).toBe(false);
  });
});

describe('run gate', () => {
  test('drops a second run while the first waits, then opens again', async () => {
    const gate = createRunGate();
    let answer: (run: boolean) => void = () => {};
    const first = gate.confirm(() => new Promise((resolve) => (answer = resolve)));
    expect(await gate.confirm(async () => true)).toBe(false);
    answer(true);
    expect(await first).toBe(true);
    expect(await gate.confirm(async () => true)).toBe(true);
  });

  test('opens again after a failure', async () => {
    const gate = createRunGate();
    await expect(gate.confirm(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(await gate.confirm(async () => true)).toBe(true);
  });

  test('withdraws the waiting run', async () => {
    const gate = createRunGate();
    let seen: AbortSignal | undefined;
    const first = gate.confirm(
      (signal) =>
        new Promise((resolve) => {
          seen = signal;
          signal.addEventListener('abort', () => resolve(false));
        }),
    );
    gate.withdraw();
    expect(seen?.aborted).toBe(true);
    expect(await first).toBe(false);
  });

  test('a run that reaches the check after the editor left is already withdrawn', async () => {
    const gate = createRunGate();
    const isWithdrawn = () => gate.confirm(async (signal) => signal.aborted);
    gate.withdraw();
    expect(await isWithdrawn()).toBe(true);
    gate.resume();
    expect(await isWithdrawn()).toBe(false);
  });
});

describe('connectionCheck', () => {
  const profile = (database: string) =>
    ({ id: 'c1', dialect: 'MySQL', host: 'db', port: 3306, database, user: 'root' }) as ConnectionProfile;

  test('fails once the open connection is closed or reconnected', () => {
    const sessions = createConnectionSessions();
    sessions.begin('c1', null);
    sessions.connected(profile('shop'));
    const unchanged = connectionCheck(sessions.hold('c1'));
    expect(unchanged()).toBe(true);
    sessions.begin('c1', 'c1');
    expect(unchanged()).toBe(false);
    sessions.connected(profile('shop'));
    expect(unchanged()).toBe(false);
  });

  test('leaves a run on a closed connection to the backend, unless it then reaches another database', () => {
    const sessions = createConnectionSessions();
    sessions.begin('c1', null);
    sessions.connected(profile('shop'));
    sessions.begin(null, 'c1');
    const unchanged = connectionCheck(sessions.hold('c1'));
    expect(unchanged()).toBe(true);
    sessions.connected(profile('other'));
    expect(unchanged()).toBe(false);
  });
});
