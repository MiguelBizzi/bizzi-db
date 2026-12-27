import type { ScanResult } from './scanImport';

/** How long a production import waits for its second click, as in Pending Changes. */
export const ARMED_MS = 4000;

/** Tied to the checked rows, so a change made after the first click needs both clicks again. */
export interface Armed {
  scan: ScanResult;
  until: number;
}

export interface ConfirmInput {
  scan: ScanResult | null;
  ready: boolean;
  blocked: boolean;
  production: boolean;
  armed: Armed | null;
  now: number;
  submitted: boolean;
  /** The dialog was closed and is only fading out. */
  leaving: boolean;
  /** From a held Enter, which clicks again and again. */
  repeated: boolean;
}

export function isArmed(armed: Armed | null, scan: ScanResult | null, now: number): boolean {
  return armed !== null && armed.scan === scan && now < armed.until;
}

/** What a click on the review button does. */
export function confirmStep(input: ConfirmInput): 'arm' | 'stage' | 'ignore' {
  const { scan, ready, blocked, production, armed, now, submitted, leaving, repeated } = input;
  if (!scan || !ready || blocked || submitted || leaving || repeated) return 'ignore';
  return production && !isArmed(armed, scan, now) ? 'arm' : 'stage';
}
