import { expect, test } from 'bun:test';
import { ARMED_MS, confirmStep, isArmed, type ConfirmInput } from './confirmImport';
import type { ScanResult } from './scanImport';

const scan = (): ScanResult => ({
  rowCount: 1,
  errorRows: 0,
  issueCount: 0,
  issues: [],
  sample: [],
  payload: { kind: 'documents', documents: [] },
});
const checked = scan();
const input = (extra: Partial<ConfirmInput> = {}): ConfirmInput => ({
  scan: checked,
  ready: true,
  blocked: false,
  production: false,
  armed: null,
  now: 1000,
  submitted: false,
  leaving: false,
  repeated: false,
  ...extra,
});
const armed = { scan: checked, until: 1000 + ARMED_MS };

test('outside production one click stages', () => {
  expect(confirmStep(input())).toBe('stage');
});

test('production arms first and stages on the second click', () => {
  expect(confirmStep(input({ production: true }))).toBe('arm');
  expect(confirmStep(input({ production: true, armed, now: 2000 }))).toBe('stage');
});

test('an expired arm or a changed scan arms again', () => {
  expect(confirmStep(input({ production: true, armed, now: armed.until }))).toBe('arm');
  expect(confirmStep(input({ production: true, armed, scan: scan() }))).toBe('arm');
  expect(isArmed(armed, null, 1000)).toBe(false);
});

test('nothing happens when it cannot be staged, already was, or the click is not deliberate', () => {
  const refusals: Partial<ConfirmInput>[] = [
    { ready: false },
    { scan: null },
    { blocked: true },
    { submitted: true },
    { leaving: true },
    { repeated: true },
  ];
  for (const refusal of refusals) {
    expect(confirmStep(input(refusal))).toBe('ignore');
    expect(confirmStep(input({ production: true, armed, ...refusal }))).toBe('ignore');
  }
});
