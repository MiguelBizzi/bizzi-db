import { createContext, useContext } from 'react';

/** Provided around the workspace, so it is always false in Settings and in the app's own overlays. */
export const WorkspaceCoveredContext = createContext(false);

/**
 * True in the workspace while Settings covers it. `inert` stops focus and clicks there, but not
 * listeners on window or document, nor menus drawn in a portal: those must check this.
 */
export function useWorkspaceCovered(): boolean {
  return useContext(WorkspaceCoveredContext);
}
