import { AlertTriangle } from 'lucide-react';
import { useI18n } from '../../i18n';
import { currentPlatform } from '../../lib/commands/shortcutLabel';
import { Switch } from '../ui/Switch';
import { SettingsRow } from './SettingsRow';

interface SecuritySectionProps {
  keychainEnabled: boolean;
  /** `null` until the system has been asked. */
  keychainAvailable: boolean | null;
  onToggleKeychain: (enabled: boolean) => Promise<void> | void;
  warnDestructive: boolean;
  onToggleWarnDestructive: (enabled: boolean) => Promise<void> | void;
}

export function SecuritySection({
  keychainEnabled,
  keychainAvailable,
  onToggleKeychain,
  warnDestructive,
  onToggleWarnDestructive,
}: SecuritySectionProps) {
  const { t } = useI18n();
  const platform = currentPlatform();
  const shortStore = t(`settings.keychain.stores.${platform}.short`);
  const longStore = t(`settings.keychain.stores.${platform}.long`);
  // An enabled toggle stays usable so the user can turn it off when the keyring disappears.
  const toggleDisabled = keychainAvailable !== true && !keychainEnabled;

  return (
    <>
      <SettingsRow
        label={shortStore.charAt(0).toUpperCase() + shortStore.slice(1)}
        htmlFor="settings-keychain"
        description={
          <>
            <p>{t('settings.keychain.storedIn', { store: longStore })}</p>
            {keychainAvailable === false && !keychainEnabled && (
              <p>{t('settings.keychain.notFound', { store: longStore })}</p>
            )}
          </>
        }
        control={
          <>
            <span className="text-xs text-muted-foreground font-label">
              {keychainEnabled ? t('settings.state.on') : t('settings.state.off')}
            </span>
            <Switch
              id="settings-keychain"
              checked={keychainEnabled}
              disabled={toggleDisabled}
              onCheckedChange={(enabled) => {
                void onToggleKeychain(enabled);
              }}
            />
          </>
        }
      >
        {!keychainEnabled && (
          <p className="flex items-start gap-2 text-xs leading-relaxed text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>{t('settings.keychain.lessSecure', { store: shortStore })}</span>
          </p>
        )}
      </SettingsRow>
      <SettingsRow
        label={t('settings.warnDestructive.label')}
        htmlFor="settings-warn-destructive"
        description={<p>{t('settings.warnDestructive.description')}</p>}
        control={
          <>
            <span className="text-xs text-muted-foreground font-label">
              {warnDestructive ? t('settings.state.on') : t('settings.state.off')}
            </span>
            <Switch
              id="settings-warn-destructive"
              checked={warnDestructive}
              onCheckedChange={(enabled) => {
                void onToggleWarnDestructive(enabled);
              }}
            />
          </>
        }
      />
    </>
  );
}
