import { isTextInputTarget } from '../commands/context';
import { focusReturner } from '../focusReturn';

/** Whether this keydown leaves Settings. Menus prevent the default of an Escape they used. */
export function isSettingsDismissKey(
  event: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target'>,
): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) return false;
  const target = event.target as Element | null;
  // Escape closes the picker of a color field, which the page cannot see.
  return !isTextInputTarget(target) && !target?.closest('input[type=color]');
}

/**
 * What Escape does before it leaves Settings: a section with a screen or dialog of its own adds a
 * step for as long as that is open. The newest one goes first.
 */
export function escapeSteps() {
  const steps: (() => void)[] = [];
  return {
    push(step: () => void): () => void {
      steps.push(step);
      return () => {
        const at = steps.indexOf(step);
        if (at !== -1) steps.splice(at, 1);
      };
    },
    /** Whether there was a step to run. */
    run(): boolean {
      const step = steps.at(-1);
      step?.();
      return step !== undefined;
    },
  };
}

/**
 * `null` when `target` is not inside `workspace`: React also reports focus in menus drawn in a
 * portal. Call it as the focus moves, since a removed element no longer knows its parents.
 */
export function workspaceFocusReturner(workspace: Node, target: HTMLElement): (() => void) | null {
  return workspace.contains(target) ? focusReturner(target) : null;
}
