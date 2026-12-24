import { useEffect } from 'react';
import { registerScope } from './commandBus';

export function openMenuModalGate(owner: string): () => void {
  const scope = registerScope(`modal:${owner}`, {});
  scope.setContext({ modalOpen: true });
  return () => scope.dispose();
}

/**
 * While `open`, the menu bar treats the app as showing a modal, so its
 * commands don't act on the view behind a component's own drawer or dialog.
 */
export function useMenuModalGate(owner: string, open: boolean): void {
  useEffect(() => (open ? openMenuModalGate(owner) : undefined), [owner, open]);
}
