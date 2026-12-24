import { useId, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { useAppearance } from '../../../lib/appearance/appearance';
import type { ModePreference } from '../../../lib/appearance/preferences';
import { RadioCards } from './RadioCards';
import { ThemePreview } from './ThemePreview';

const MODES: ModePreference[] = ['light', 'dark', 'system'];

export function ModePicker() {
  const { t } = useI18n();
  const { preferences, theme, mode, update } = useAppearance();
  const activeId = useId();
  const followsSystem = preferences.mode === 'system';

  const previews: Record<ModePreference, ReactNode> = {
    light: <ThemePreview theme={theme} mode="light" />,
    dark: <ThemePreview theme={theme} mode="dark" />,
    system: (
      <div className="relative w-full">
        <div className="[clip-path:inset(0_50%_0_0)]">
          <ThemePreview theme={theme} mode="light" />
        </div>
        <div className="absolute inset-0 [clip-path:inset(0_0_0_50%)]">
          <ThemePreview theme={theme} mode="dark" />
        </div>
      </div>
    ),
  };

  return (
    <>
      <RadioCards
        label={t('settings.themes.mode.label')}
        value={preferences.mode}
        cards={MODES.map((value) => ({
          value,
          name: t(`settings.themes.mode.${value}`),
          preview: previews[value],
          describedBy: value === 'system' && followsSystem ? activeId : undefined,
        }))}
        onChange={(next) => update((current) => ({ ...current, mode: next }))}
        className="grid-cols-3"
      />
      {/* Always as tall as the line, so choosing Match system does not move the page. */}
      <div className="mt-2 grid min-h-4 grid-cols-3 gap-3">
        {followsSystem && (
          <p id={activeId} className="col-start-3 px-3 text-xs text-muted-foreground">
            {t(`settings.themes.mode.now.${mode}`)}
          </p>
        )}
      </div>
    </>
  );
}
