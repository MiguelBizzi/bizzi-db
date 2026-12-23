import { useI18n } from '../../i18n';
import { SettingsRow } from './SettingsRow';
import { ModePicker } from './themes/ModePicker';
import { ThemeGallery } from './themes/ThemeGallery';
import { TypographyPanel } from './themes/TypographyPanel';

export function ThemesSection() {
  const { t } = useI18n();
  return (
    <>
      <SettingsRow label={t('settings.themes.mode.label')}>
        <ModePicker />
      </SettingsRow>
      <SettingsRow
        label={t('settings.themes.theme.label')}
        description={<p>{t('settings.themes.theme.description')}</p>}
      >
        <ThemeGallery />
      </SettingsRow>
      <TypographyPanel />
    </>
  );
}
