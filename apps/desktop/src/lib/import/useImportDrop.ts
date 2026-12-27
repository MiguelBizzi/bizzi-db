import { useEffect, useRef, useState } from 'react';
import { importRelease, onImportDrag } from '@db/core';
import type { ImportDragEvent, ImportFileInfo } from '@db/shared';
import { useI18n, type T } from '../../i18n';
import { getLocalContext, subscribeBus } from '../commands/commandBus';
import { toast } from '../toast';
import { dropOutcome, importTargetName, type ImportTarget } from './importTarget';

export interface DropHover {
  element: Element;
  name: string;
  blocked: string | null;
}

export interface ImportDropIo {
  targetAt: (x: number, y: number) => { element: Element; target: ImportTarget } | null;
  blocked: (target: ImportTarget) => string | null;
  modalOpen: () => boolean;
  t: () => T;
  show: (hover: DropHover | null) => void;
  open: (target: ImportTarget, file: ImportFileInfo) => void;
  release: (id: string) => Promise<void>;
  refuse: (reason: string) => void;
}

export function dropTargetAt(
  x: number,
  y: number,
  elementFromPoint: (x: number, y: number) => Element | null,
  findTarget: (id: string) => ImportTarget | null
): { element: Element; target: ImportTarget } | null {
  const element = elementFromPoint(x, y)?.closest<HTMLElement>('[data-import-target]');
  const target = element && findTarget(element.dataset.importTarget ?? '');
  return element && target ? { element, target } : null;
}

/** Rust registers every dropped file, so each one is either handed to `open` or released. */
export function createImportDrop(io: ImportDropIo) {
  let shown: DropHover | null = null;
  let hasFiles = false;

  // `over` arrives many times a second: only a change may reach React.
  const show = (next: DropHover | null) => {
    const same =
      shown === next ||
      (shown !== null &&
        next !== null &&
        shown.element === next.element &&
        shown.name === next.name &&
        shown.blocked === next.blocked);
    if (same) return;
    shown = next;
    io.show(next);
  };

  const handle = (event: ImportDragEvent) => {
    if (event.phase === 'enter') hasFiles = event.fileCount > 0;
    const modalOpen = io.modalOpen();
    const hit = event.phase === 'leave' || modalOpen ? null : io.targetAt(event.x, event.y);
    const blocked = hit ? io.blocked(hit.target) : null;
    if (event.phase === 'enter' || event.phase === 'over') {
      show(hasFiles && hit ? { element: hit.element, name: importTargetName(hit.target), blocked } : null);
      return;
    }
    show(null);
    const outcome = dropOutcome(event, hit?.target ?? null, blocked, modalOpen, io.t());
    if (hit && outcome.kind === 'open') {
      io.open(hit.target, outcome.file);
      return;
    }
    // A failed release only keeps the path in memory until the app quits.
    if (event.file) io.release(event.file.id).catch(() => undefined);
    if (outcome.kind === 'refuse') io.refuse(outcome.reason);
  };

  return { handle, clear: () => show(null) };
}

/** Returns the removal, which also holds when it runs before the registration resolves. */
export function listenImportDrag(
  handler: (event: ImportDragEvent) => void,
  subscribe = onImportDrag
): () => void {
  let removed = false;
  let unlisten: (() => void) | null = null;
  subscribe((event) => {
    if (!removed) handler(event);
  }).then(
    (stop) => {
      if (removed) stop();
      else unlisten = stop;
    },
    // Without the listener, drag and drop does nothing; the Import button still works.
    () => undefined
  );
  return () => {
    removed = true;
    unlisten?.();
    unlisten = null;
  };
}

export interface ImportDropOptions {
  findTarget: (id: string) => ImportTarget | null;
  blockedReason: (target: ImportTarget) => string | null;
  /** Takes ownership of the file. */
  open: (target: ImportTarget, file: ImportFileInfo) => void;
  modalOpen: boolean;
  /** A change of either one removes the overlay, as the pane under it may be gone. */
  connectionId: string | null;
  layout: unknown;
}

export function useImportDrop(options: ImportDropOptions): DropHover | null {
  const { t } = useI18n();
  const [hover, setHover] = useState<DropHover | null>(null);
  const latest = useRef({ ...options, t });
  latest.current = { ...options, t };

  const [controller] = useState(() => {
    const modalOpen = () =>
      latest.current.modalOpen ||
      Boolean(getLocalContext().modalOpen) ||
      // Some drawers render inside their grid without gating the menu.
      document.querySelector('[aria-modal="true"]') !== null;
    return createImportDrop({
      targetAt: (x, y) =>
        dropTargetAt(
          x,
          y,
          (left, top) => document.elementFromPoint(left, top),
          (id) => latest.current.findTarget(id)
        ),
      blocked: (target) => latest.current.blockedReason(target),
      modalOpen,
      t: () => latest.current.t,
      show: setHover,
      open: (target, file) => latest.current.open(target, file),
      release: importRelease,
      refuse: (reason) => toast.error(reason),
    });
  });

  useEffect(() => listenImportDrag(controller.handle), [controller]);

  useEffect(
    () =>
      subscribeBus(() => {
        if (getLocalContext().modalOpen) controller.clear();
      }),
    [controller]
  );

  useEffect(() => controller.clear(), [controller, options.modalOpen, options.connectionId, options.layout]);

  return hover;
}
