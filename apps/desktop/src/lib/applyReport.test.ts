import { describe, expect, test } from 'bun:test';
import type { ConnectionProfile } from '../types';
import { createApplyReport } from './applyReport';
import { createConnectionSessions } from './connectionSessions';

const profile = (id: string, database = 'shop') =>
  ({ id, dialect: 'PostgreSQL', host: 'db.local', port: 5432, database, user: 'app' }) as ConnectionProfile;

/** An apply started on `s` while it is open and reaches the database `shop`. */
function applying() {
  const sessions = createConnectionSessions();
  sessions.begin('s', null);
  sessions.connected(profile('s'));
  let open: string | null = 's';
  const shown: string[] = [];
  const hold = sessions.hold('s');
  const report = createApplyReport(hold, 'Staging', () => open, {
    drawer: (message) => shown.push(`drawer: ${message}`),
    error: (message) => shown.push(`error: ${message}`),
    info: (message) => shown.push(`info: ${message}`),
  });
  return {
    sessions,
    shown,
    report,
    openOther: () => {
      sessions.begin('p', open);
      sessions.connected(profile('p'));
      open = 'p';
    },
  };
}

const AT = 'Staging (db.local:5432/shop)';
const APPLIED = `info: ${AT}: Applied: 1. The connection was closed or reconnected in the meantime.`;

describe('an apply on a connection that stays open', () => {
  test('leaves what was applied to the drawer', () => {
    const { report, shown } = applying();
    report.interrupted({ applied: 3, unsent: 0 });
    expect(shown).toEqual([]);
  });

  test('shows only its error, whatever was applied before', () => {
    const { report, shown } = applying();
    report.interrupted({ applied: 1, unsent: 0 });
    report.failed('denied');
    report.rejected('timed out', { applied: 1, unsent: 0 });
    expect(shown).toEqual(['drawer: denied', 'drawer: timed out']);
  });

  test('puts what was left behind before the error', () => {
    const { report, shown } = applying();
    report.failed('denied', 'The table was already emptied.');
    expect(shown).toEqual(['drawer: The table was already emptied. denied']);
  });

  test('passes on a call that was rejected', async () => {
    const { report } = applying();
    const lost = async () => Promise.reject(new Error('lost'));
    await expect(report.attempt(lost, String)).rejects.toThrow('lost');
  });
});

describe('an apply that ends while its connection is being reconnected', () => {
  test('says where it was applied before the new database is reached', () => {
    const { sessions, report, shown } = applying();
    sessions.begin('s', 's');
    report.interrupted({ applied: 1, unsent: 0 });
    expect(shown).toEqual([APPLIED]);
  });

  test('says it once, though the connection then moves', () => {
    const { sessions, report, shown } = applying();
    sessions.begin('s', 's');
    report.interrupted({ applied: 1, unsent: 0 });
    sessions.connected(profile('s', 'other'));
    report.interrupted({ applied: 1, unsent: 0 });
    expect(shown).toHaveLength(1);
  });

  test('says it later when the reconnect began after the first look', () => {
    const { sessions, report, shown } = applying();
    report.interrupted({ applied: 1, unsent: 0 });
    sessions.begin('s', 's');
    report.interrupted({ applied: 1, unsent: 0 });
    expect(shown).toEqual([APPLIED]);
  });

  test('keeps the error of the call in flight and does not count it as applied', async () => {
    const { sessions, report, shown } = applying();
    const failure = await report.attempt(async () => {
      sessions.begin('s', 's');
      throw new Error('lost');
    }, (error) => (error as Error).message);
    report.failed(failure ?? '');
    report.interrupted({ applied: 0, unsent: 0 });
    report.interrupted({ applied: 0, unsent: 2 });
    expect(shown).toEqual([
      `error: ${AT}: lost`,
      `error: ${AT}: Applied: 0. Not sent: 2, because the connection was closed or reconnected in the meantime.`,
    ]);
  });

  test('does not blame the apply for a refresh that failed after it', () => {
    const { sessions, report, shown } = applying();
    sessions.begin('s', 's');
    report.rejected('Not connected', { applied: 1, unsent: 0 });
    expect(shown).toEqual([APPLIED]);
  });

  test('leaves it to the drawer once the same database is back', () => {
    const { sessions, report, shown } = applying();
    sessions.begin('s', 's');
    sessions.connected(profile('s'));
    report.interrupted({ applied: 1, unsent: 0 });
    expect(shown).toEqual([]);
  });
});

test('an apply that ends after the user opened another connection says where it was applied', () => {
  const { report, shown, openOther } = applying();
  openOther();
  report.interrupted({ applied: 1, unsent: 0 });
  expect(shown).toEqual([APPLIED]);
});
