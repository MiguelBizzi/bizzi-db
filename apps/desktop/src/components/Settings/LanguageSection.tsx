import { LOCALE_LABELS, SUPPORTED_LOCALES, type Locale } from '@db/i18n';
import { useI18n } from '../../i18n';
import { useLocalePreference } from '../../lib/localePreference';
import { Select, type SelectOption } from '../ui/Select';
import { SettingsRow } from './SettingsRow';

const LANGUAGE_OPTIONS: SelectOption<Locale>[] = SUPPORTED_LOCALES.map((value) => ({
  value,
  label: LOCALE_LABELS[value],
}));

export function LanguageSection() {
  const { t } = useI18n();
  const [locale, setLocale] = useLocalePreference();
  return (
    <SettingsRow
      label={t('common.language.label')}
      htmlFor="settings-language"
      control={
        <Select
          id="settings-language"
          size="sm"
          className="w-48"
          value={locale}
          options={LANGUAGE_OPTIONS}
          onChange={setLocale}
        />
      }
    />
  );
}
