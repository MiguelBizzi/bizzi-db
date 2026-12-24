import { useCallback, useState } from 'react';
import { useI18n } from '../../../i18n';
import { updateAppearance } from '../../../lib/appearance/appearance';
import { createCustomTheme, newThemeId, type CopyName } from '../../../lib/appearance/customThemes';

/** Which theme the Themes screen has open for editing. Held by the app, as a command can open one. */
export function useThemeEditing() {
  const { t } = useI18n();
  const [themeId, setThemeId] = useState<string | null>(null);

  const copyName: CopyName = (name, n) =>
    n === 1
      ? t('settings.themes.theme.copyName', { name })
      : t('settings.themes.theme.copyNameNumbered', { name, number: n });

  return {
    themeId,
    /** Also selects the theme, so that every change shows at once. */
    edit(id: string) {
      updateAppearance((current) => ({ ...current, themeId: id }));
      setThemeId(id);
    },
    duplicate(sourceId: string) {
      const id = newThemeId();
      updateAppearance((current) => createCustomTheme(current, sourceId, id, copyName));
      setThemeId(id);
    },
    close: useCallback(() => setThemeId(null), []),
  };
}

export type ThemeEditing = ReturnType<typeof useThemeEditing>;
