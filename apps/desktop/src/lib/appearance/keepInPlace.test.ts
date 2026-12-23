import { expect, test } from 'bun:test';
import { keepInPlace } from './keepInPlace';

test('scrolls by as much as the change moved the element', () => {
  let top = 300;
  const scroller = { scrollTop: 120 };
  keepInPlace({ getBoundingClientRect: () => ({ top }) }, scroller, () => {
    top = 384;
  });
  expect(scroller.scrollTop).toBe(204);
});

test('still applies the change without a scroller', () => {
  let changed = false;
  keepInPlace({ getBoundingClientRect: () => ({ top: 0 }) }, null, () => {
    changed = true;
  });
  expect(changed).toBe(true);
});
