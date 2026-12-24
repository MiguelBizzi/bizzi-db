import { useEffect, useMemo, useState } from 'react';
import type { SystemFont } from '@db/shared';
import { useI18n } from '../../../i18n';
import { useAppearance } from '../../../lib/appearance/appearance';
import { fontLabel, fontOptions, fontStack, optionsWithCurrent, type FontRole } from '../../../lib/appearance/fonts';
import { loadInstalledFonts } from '../../../lib/appearance/installedFonts';
import { CODE_SIZE, UI_SIZE } from '../../../lib/appearance/preferences';
import { Select, type SelectOption } from '../../ui/Select';
import { SettingsRow } from '../SettingsRow';
import { SizeStepper } from './SizeStepper';
import { TypographySample } from './TypographySample';

type InstalledFonts = { phase: 'loading' | 'failed' } | { phase: 'ready'; fonts: SystemFont[] };

function useInstalledFonts(): InstalledFonts {
  const [state, setState] = useState<InstalledFonts>({ phase: 'loading' });
  useEffect(() => {
    let current = true;
    void (async () => {
      let next: InstalledFonts;
      try {
        next = { phase: 'ready', fonts: await loadInstalledFonts() };
      } catch {
        next = { phase: 'failed' };
      }
      if (current) setState(next);
    })();
    return () => {
      current = false;
    };
  }, []);
  return state;
}

const THEME_FONT = '';

interface FontSelectProps {
  id: string;
  role: FontRole;
  value: string | null;
  themeFont: string;
  installed: InstalledFonts;
  onChange: (font: string | null) => void;
}

function FontSelect({ id, role, value, themeFont, installed, onChange }: FontSelectProps) {
  const { t } = useI18n();
  const options = useMemo((): SelectOption[] => {
    const groups = {
      Bundled: t('settings.themes.fonts.bundled'),
      Installed: t('settings.themes.fonts.installed'),
    };
    const known = installed.phase === 'ready';
    const fonts = optionsWithCurrent(fontOptions(role, known ? installed.fonts : []), value);
    return [
      {
        value: THEME_FONT,
        label: t('settings.themes.fonts.themeDefault', { font: fontLabel(themeFont) }),
        fontFamily: fontStack(themeFont, role),
      },
      ...fonts.map((font) => ({
        value: font.value,
        // Until the list has been read, a font that is not in it may well be installed.
        label: font.missing && known ? t('settings.themes.fonts.notInstalled', { font: font.label }) : font.label,
        fontFamily: fontStack(font.value, role),
        group: groups[font.group],
        searchText: font.label,
      })),
    ];
  }, [t, role, value, themeFont, installed]);

  return (
    <Select
      id={id}
      size="sm"
      className="w-76"
      searchable
      longList
      value={value ?? THEME_FONT}
      options={options}
      onChange={(next) => onChange(next === THEME_FONT ? null : next)}
    />
  );
}

export function TypographyPanel() {
  const { t } = useI18n();
  const { preferences, theme, update } = useAppearance();
  const installed = useInstalledFonts();
  return (
    <>
      <SettingsRow
        label={t('settings.themes.uiFont.label')}
        htmlFor="settings-ui-font"
        description={
          <>
            <p>{t('settings.themes.uiFont.description')}</p>
            {installed.phase === 'failed' && <p role="status">{t('settings.themes.fonts.unavailable')}</p>}
          </>
        }
        control={
          <FontSelect
            id="settings-ui-font"
            role="ui"
            value={preferences.uiFont}
            themeFont={theme.fonts.sans}
            installed={installed}
            onChange={(uiFont) => update((current) => ({ ...current, uiFont }))}
          />
        }
      />
      <SettingsRow
        label={t('settings.themes.uiSize.label')}
        description={<p>{t('settings.themes.uiSize.description')}</p>}
        control={
          <SizeStepper
            label={t('settings.themes.uiSize.label')}
            value={preferences.uiSize}
            range={UI_SIZE}
            onChange={(uiSize) => update((current) => ({ ...current, uiSize }))}
          />
        }
      />
      <SettingsRow
        label={t('settings.themes.codeFont.label')}
        htmlFor="settings-code-font"
        description={<p>{t('settings.themes.codeFont.description')}</p>}
        control={
          <FontSelect
            id="settings-code-font"
            role="code"
            value={preferences.codeFont}
            themeFont={theme.fonts.mono}
            installed={installed}
            onChange={(codeFont) => update((current) => ({ ...current, codeFont }))}
          />
        }
      />
      <SettingsRow
        label={t('settings.themes.codeSize.label')}
        description={<p>{t('settings.themes.codeSize.description')}</p>}
        control={
          <SizeStepper
            label={t('settings.themes.codeSize.label')}
            value={preferences.codeSize}
            range={CODE_SIZE}
            onChange={(codeSize) => update((current) => ({ ...current, codeSize }))}
          />
        }
      />
      <SettingsRow label={t('settings.themes.sample.label')}>
        <TypographySample />
      </SettingsRow>
    </>
  );
}
