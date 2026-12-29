import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { clearToasts, dismissToast, subscribeToasts, toast } from './toast';

describe('toast store', () => {
  test('notifies subscribers and can dismiss a toast', () => {
    clearToasts();
    const seen: string[][] = [];
    const stop = subscribeToasts((toasts) => seen.push(toasts.map((item) => item.message)));
    const id = toast('Copied as CSV', 'success', 0);
    expect(seen.at(-1)).toEqual(['Copied as CSV']);
    dismissToast(id);
    expect(seen.at(-1)).toEqual([]);
    stop();
    clearToasts();
  });

  test('toast.success and toast.error set kind', () => {
    clearToasts();
    let kinds: string[] = [];
    const stop = subscribeToasts((toasts) => {
      kinds = toasts.map((item) => item.kind);
    });
    toast.success('Copied', 0);
    toast.error('Failed', 0);
    expect(kinds).toEqual(['success', 'error']);
    stop();
    clearToasts();
  });

  test('toast.loading stays until dismissed', () => {
    clearToasts();
    let seen: { kind: string; message: string }[] = [];
    const stop = subscribeToasts((toasts) => {
      seen = toasts.map(({ kind, message }) => ({ kind, message }));
    });
    const id = toast.loading('Loading all rows…');
    expect(seen).toEqual([{ kind: 'loading', message: 'Loading all rows…' }]);
    dismissToast(id);
    expect(seen).toEqual([]);
    stop();
    clearToasts();
  });
});

describe('toast timers', () => {
  let shown: string[] = [];
  let stop: () => void;

  beforeEach(() => {
    jest.useFakeTimers();
    clearToasts();
    stop = subscribeToasts((toasts) => {
      shown = toasts.map((item) => item.message);
    });
  });

  afterEach(() => {
    stop();
    clearToasts();
    jest.useRealTimers();
  });

  test('a success toast is gone after 2,400 ms', () => {
    toast.success('Copied');
    jest.advanceTimersByTime(2399);
    expect(shown).toEqual(['Copied']);
    jest.advanceTimersByTime(1);
    expect(shown).toEqual([]);
  });

  test('an error stays longer than a success', () => {
    toast.error('Failed');
    jest.advanceTimersByTime(2400);
    expect(shown).toEqual(['Failed']);
    jest.advanceTimersByTime(2599);
    expect(shown).toEqual(['Failed']);
    jest.advanceTimersByTime(1);
    expect(shown).toEqual([]);
  });

  test('a loading toast does not time out', () => {
    toast.loading('Working');
    jest.advanceTimersByTime(60_000);
    expect(shown).toEqual(['Working']);
  });
});
