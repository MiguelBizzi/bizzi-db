import { useI18n } from '../../i18n';
import type { MotionPreference } from '../../lib/motionPreference';
import { Select, type SelectOption } from '../ui/Select';
import { SettingsRow } from './SettingsRow';

interface AccessibilitySectionProps {
  motionPreference: MotionPreference;
  onChangeMotionPreference: (pref: MotionPreference) => void;
}

export function AccessibilitySection({ motionPreference, onChangeMotionPreference }: AccessibilitySectionProps) {
  const { t } = useI18n();
  const motionOptions: SelectOption<MotionPreference>[] = [
    { value: 'on', label: t('settings.state.on') },
    { value: 'system', label: t('settings.motion.system') },
    { value: 'reduced', label: t('settings.motion.reduced') },
  ];
  return (
    <SettingsRow
      label={t('settings.motion.label')}
      htmlFor="settings-motion"
      description={<p>{t('settings.motion.description')}</p>}
      control={
        <Select
          id="settings-motion"
          size="sm"
          className="w-48"
          value={motionPreference}
          options={motionOptions}
          onChange={onChangeMotionPreference}
        />
      }
    />
  );
}
