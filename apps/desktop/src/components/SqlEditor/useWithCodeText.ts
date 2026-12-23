import { useMemo } from 'react';
import type { Extension } from '@codemirror/state';
import { useAppearance } from '../../lib/appearance/appearance';
import { codeFontStack } from '../../lib/appearance/preferences';
import { codeTextTheme } from '../../lib/codeTextTheme';

/** Adds the chosen code size and font; `extensions` must be memoised so a change keeps their state. */
export function useWithCodeText(extensions: Extension): Extension[] {
  const { preferences } = useAppearance();
  const codeText = codeTextTheme(preferences.codeSize, codeFontStack(preferences));
  return useMemo(() => [extensions, codeText], [extensions, codeText]);
}
