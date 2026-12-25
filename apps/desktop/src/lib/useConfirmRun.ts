import { useEffect, useState } from 'react';
import { createRunGate } from './destructiveWarning';
import { useWorkspaceCovered } from './settings/workspaceCovered';

/** `withdrawn` aborts when the editor that asked is no longer on screen. */
export type ConfirmRun = (text: string, withdrawn: AbortSignal) => Promise<boolean>;

export function useConfirmRun(confirmRun: ConfirmRun): (text: string) => Promise<boolean> {
  const [gate] = useState(createRunGate);
  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (covered) return;
    gate.resume();
    return () => gate.withdraw();
  }, [covered, gate]);
  return (text) => gate.confirm((withdrawn) => confirmRun(text, withdrawn));
}
