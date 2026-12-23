import { expect, test } from 'bun:test';
import { firstVisible, keepInPlace } from './keepInPlace';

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

test('firstVisible is the element at the top edge', () => {
  interface Box {
    children: Box[];
    getBoundingClientRect(): { top: number; bottom: number };
  }
  const box = (top: number, bottom: number, ...children: Box[]): Box => ({
    children,
    getBoundingClientRect: () => ({ top, bottom }),
  });
  const first = (...children: Box[]) => firstVisible(box(100, 500, ...children) as unknown as Element) as unknown as Box;

  const row = box(140, 200, box(150, 160));
  expect(first(box(-300, 400, box(-300, 90), row))).toBe(row);

  const cut = box(80, 140);
  expect(first(box(-300, 400, cut, row))).toBe(cut);
});
