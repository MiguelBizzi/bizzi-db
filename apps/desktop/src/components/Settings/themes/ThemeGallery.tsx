import { useI18n } from '../../../i18n';
import { useAppearance } from '../../../lib/appearance/appearance';
import { PRESETS } from '../../../lib/appearance/presets';
import type { Theme, ThemePalette } from '../../../lib/appearance/theme';
import { RadioCards } from './RadioCards';
import { ThemePreview } from './ThemePreview';

function Swatch({ palette: { key } }: { palette: ThemePalette }) {
  return (
    <span
      className="flex h-4 w-4 items-center justify-center rounded-[0.25rem] border"
      style={{ backgroundColor: key.background, borderColor: key.border }}
    >
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: key.accent }} />
    </span>
  );
}

function Swatches({ theme }: { theme: Theme }) {
  return (
    <span aria-hidden className="flex shrink-0 gap-1">
      <Swatch palette={theme.light} />
      <Swatch palette={theme.dark} />
    </span>
  );
}

export function ThemeGallery() {
  const { t } = useI18n();
  const { preferences, theme: current, mode, update } = useAppearance();
  return (
    <RadioCards
      label={t('settings.themes.theme.label')}
      value={current.id}
      cards={[...PRESETS, ...preferences.customThemes].map((theme) => ({
        value: theme.id,
        name: theme.name,
        preview: <ThemePreview theme={theme} mode={mode} />,
        mark: <Swatches theme={theme} />,
      }))}
      onChange={(themeId) => update((previous) => ({ ...previous, themeId }))}
      className="grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]"
    />
  );
}
