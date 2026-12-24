import { createContext, useContext, useEffect, useRef } from 'react';
import type { escapeSteps } from './dismiss';

/** `null` outside Settings. */
export const EscapeStepsContext = createContext<ReturnType<typeof escapeSteps> | null>(null);

/** While `active`, Escape in Settings runs `step` instead of leaving. */
export function useEscapeStep(active: boolean, step: () => void): void {
  const steps = useContext(EscapeStepsContext);
  const latest = useRef(step);
  useEffect(() => {
    latest.current = step;
  });
  useEffect(() => {
    if (!active || !steps) return;
    return steps.push(() => latest.current());
  }, [active, steps]);
}
