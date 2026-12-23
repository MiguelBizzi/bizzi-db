import { isTextInputTarget } from '../commands/context';
import { focusReturner } from '../focusReturn';

/** Whether this keydown leaves Settings. Menus prevent the default of an Escape they used. */
export function isSettingsDismissKey(
  event: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target'>,
): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) return false;
  return !isTextInputTarget(event.target as Element | null);
}

/**
 * `null` when `target` is not inside `workspace`: React also reports focus in menus drawn in a
 * portal. Call it as the focus moves, since a removed element no longer knows its parents.
 */
export function workspaceFocusReturner(workspace: Node, target: HTMLElement): (() => void) | null {
  return workspace.contains(target) ? focusReturner(target) : null;
}
