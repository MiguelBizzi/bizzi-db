import { describe, expect, test } from 'bun:test';
import type { ImportDragEvent, ImportFileInfo } from '@db/shared';
import { tEn } from '../../i18n';
import type { ImportTarget } from './importTarget';
import { createImportDrop, dropTargetAt, listenImportDrag, type DropHover } from './useImportDrop';

const collection: ImportTarget = {
  kind: 'collection',
  collection: { id: 'shop.users', database: 'shop', name: 'users', kind: 'collection', capped: false, indexes: [] },
};
const file: ImportFileInfo = { id: 'f1', name: 'a.csv', sizeBytes: 3 };
const over: ImportDragEvent = { phase: 'over', x: 1, y: 2, fileCount: 0 };
const enter: ImportDragEvent = { ...over, phase: 'enter', fileCount: 1 };
const leave: ImportDragEvent = { phase: 'leave', x: 0, y: 0, fileCount: 0 };
const drop = (extra: Partial<ImportDragEvent> = {}): ImportDragEvent => ({ ...over, phase: 'drop', file, fileCount: 1, ...extra });

function setup() {
  const left = {} as Element;
  const right = {} as Element;
  const state = { element: left as Element | null, blocked: null as string | null, modal: false };
  const shown: (DropHover | null)[] = [];
  const opened: [ImportTarget, ImportFileInfo][] = [];
  const released: string[] = [];
  const refused: string[] = [];
  const controller = createImportDrop({
    targetAt: () => (state.element ? { element: state.element, target: collection } : null),
    blocked: () => state.blocked,
    modalOpen: () => state.modal,
    t: () => tEn,
    show: (hover) => shown.push(hover),
    open: (target, dropped) => opened.push([target, dropped]),
    release: async (id) => {
      released.push(id);
    },
    refuse: (reason) => refused.push(reason),
  });
  return { controller, state, left, right, shown, opened, released, refused };
}

describe('the drag overlay', () => {
  test('changes only when the pane or its blocked reason changes', () => {
    const { controller, state, left, right, shown } = setup();
    controller.handle(enter);
    controller.handle({ ...over, x: 5 });
    expect(shown).toEqual([{ element: left, name: 'shop.users', blocked: null }]);
    state.element = right;
    controller.handle(over);
    state.blocked = 'No';
    controller.handle(over);
    controller.handle(over);
    expect(shown.slice(1)).toEqual([
      { element: right, name: 'shop.users', blocked: null },
      { element: right, name: 'shop.users', blocked: 'No' },
    ]);
  });

  test('clears outside a pane, on leave, on drop, behind a modal and when told to', () => {
    const { controller, state, left, shown } = setup();
    const clears: (() => void)[] = [
      () => {
        state.element = null;
        controller.handle(over);
      },
      () => controller.handle(leave),
      () => controller.handle(drop()),
      () => {
        state.modal = true;
        controller.handle(over);
      },
      () => controller.clear(),
    ];
    for (const clear of clears) {
      state.element = left;
      state.modal = false;
      controller.handle(enter);
      expect(shown.at(-1)).not.toBeNull();
      clear();
      expect(shown.at(-1)).toBeNull();
    }
  });

  test('says nothing while there is nothing to hide', () => {
    const { controller, state, shown } = setup();
    state.element = null;
    controller.handle(enter);
    controller.handle(over);
    controller.handle(leave);
    controller.clear();
    expect(shown).toEqual([]);
  });
});

test('dragged text shows no overlay, also right after a dragged file', () => {
  const { controller, shown } = setup();
  controller.handle({ ...enter, fileCount: 0 });
  controller.handle(over);
  expect(shown).toEqual([]);
  controller.handle(enter);
  controller.handle(leave);
  controller.handle({ ...enter, fileCount: 0 });
  controller.handle(over);
  expect(shown).toHaveLength(2);
  expect(shown.at(-1)).toBeNull();
});

describe('dropTargetAt', () => {
  const pane = { dataset: { importTarget: 'shop.users' } } as unknown as HTMLElement;
  const inside = (found: HTMLElement | null) => {
    const selectors: string[] = [];
    const at = { closest: (selector: string) => (selectors.push(selector), found) } as unknown as Element;
    return { at, selectors };
  };
  const find = (id: string) => (id === 'shop.users' ? collection : null);

  test('finds the pane around the element under the pointer', () => {
    const { at, selectors } = inside(pane);
    const points: number[][] = [];
    const hit = dropTargetAt(3, 4, (x, y) => (points.push([x, y]), at), find);
    expect(hit).toEqual({ element: pane, target: collection });
    expect(points).toEqual([[3, 4]]);
    expect(selectors).toEqual(['[data-import-target]']);
  });

  test('is null outside the window, outside a pane and on a target that is gone', () => {
    expect(dropTargetAt(0, 0, () => null, find)).toBeNull();
    expect(dropTargetAt(0, 0, () => inside(null).at, find)).toBeNull();
    expect(dropTargetAt(0, 0, () => inside(pane).at, () => null)).toBeNull();
  });
});

describe('a dropped file', () => {
  test('that opens is handed over, not released', () => {
    const { controller, opened, released, refused } = setup();
    controller.handle(drop());
    expect(opened).toEqual([[collection, file]]);
    expect(released).toEqual([]);
    expect(refused).toEqual([]);
  });

  test('that is refused is released once and announced', () => {
    const cases: [Partial<ImportDragEvent>, string | null, string][] = [
      [{ fileCount: 3 }, null, 'Drop one file at a time.'],
      [{ file: { ...file, name: 'a.png' } }, null, 'Drop a CSV, JSON or NDJSON file.'],
      [{}, 'Cannot import into a view', 'Cannot import into a view'],
    ];
    for (const [extra, blocked, reason] of cases) {
      const { controller, state, opened, released, refused } = setup();
      state.blocked = blocked;
      controller.handle(drop(extra));
      expect(released).toEqual(['f1']);
      expect(refused).toEqual([reason]);
      expect(opened).toEqual([]);
    }
  });

  test('outside a grid or behind a modal is released once and ignored', () => {
    for (const change of [{ element: null }, { modal: true }]) {
      const { controller, state, opened, released, refused } = setup();
      Object.assign(state, change);
      controller.handle(drop());
      expect(released).toEqual(['f1']);
      expect(refused).toEqual([]);
      expect(opened).toEqual([]);
    }
  });

  test('that Rust did not register has nothing to release', () => {
    const { controller, released, opened } = setup();
    controller.handle(drop({ file: undefined, fileCount: 0 }));
    expect(released).toEqual([]);
    expect(opened).toEqual([]);
  });
});

describe('listenImportDrag', () => {
  function source() {
    let emit: (event: ImportDragEvent) => void = () => {};
    let resolve: (unlisten: () => void) => void = () => {};
    const counts = { unlisten: 0 };
    return {
      counts,
      emit: (event: ImportDragEvent) => emit(event),
      resolve: async () => {
        resolve(() => {
          counts.unlisten++;
        });
        await Promise.resolve();
      },
      subscribe: (handler: (event: ImportDragEvent) => void) => {
        emit = handler;
        return new Promise<() => void>((done) => {
          resolve = done;
        });
      },
    };
  }

  test('delivers events until removed', async () => {
    const tauri = source();
    const seen: ImportDragEvent[] = [];
    const stop = listenImportDrag((event) => seen.push(event), tauri.subscribe);
    await tauri.resolve();
    tauri.emit(over);
    stop();
    tauri.emit(over);
    expect(seen).toEqual([over]);
    expect(tauri.counts.unlisten).toBe(1);
  });

  test('is removed when the removal comes before the registration', async () => {
    const tauri = source();
    const seen: ImportDragEvent[] = [];
    listenImportDrag((event) => seen.push(event), tauri.subscribe)();
    tauri.emit(over);
    await tauri.resolve();
    expect(seen).toEqual([]);
    expect(tauri.counts.unlisten).toBe(1);
  });
});
