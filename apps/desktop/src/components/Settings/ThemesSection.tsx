import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Plus } from 'lucide-react';
import { useI18n } from '../../i18n';
import { updateAppearance, useAppearance } from '../../lib/appearance/appearance';
import { createCustomTheme, deleteTheme, newThemeId, type CopyName } from '../../lib/appearance/customThemes';
import type { Theme } from '../../lib/appearance/theme';
import { focusReturner } from '../../lib/focusReturn';
import { SettingsRow } from './SettingsRow';
import { DeleteThemeDialog } from './themes/DeleteThemeDialog';
import { ModePicker } from './themes/ModePicker';
import { ThemeEditor } from './themes/ThemeEditor';
import { ThemeGallery } from './themes/ThemeGallery';
import { TypographyPanel } from './themes/TypographyPanel';

export function ThemesSection() {
  const { t } = useI18n();
  const { preferences, theme } = useAppearance();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Theme | null>(null);
  const gallery = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<(() => void) | null>(null);

  const copyName: CopyName = (name, n) =>
    n === 1
      ? t('settings.themes.theme.copyName', { name })
      : t('settings.themes.theme.copyNameNumbered', { name, number: n });

  const editTheme = (id: string) => {
    updateAppearance((current) => ({ ...current, themeId: id }));
    setEditingId(id);
  };

  const duplicate = (source: Theme) => {
    const id = newThemeId();
    updateAppearance((current) => createCustomTheme(current, source.id, id, copyName));
    setEditingId(id);
  };

  /** Runs `change` and moves the focus to the selected theme, since what had it is gone. */
  const backToGallery = (change?: () => void) => {
    flushSync(() => {
      setEditingId(null);
      change?.();
    });
    gallery.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
  };

  const askToDelete = (target: Theme) => {
    returnFocus.current = focusReturner(document.activeElement as HTMLElement | null);
    setToDelete(target);
  };

  return (
    <>
      {editingId === theme.id ? (
        <ThemeEditor key={theme.id} theme={theme} onBack={() => backToGallery()} onDelete={() => askToDelete(theme)} />
      ) : (
        <>
          <SettingsRow label={t('settings.themes.mode.label')}>
            <ModePicker />
          </SettingsRow>
          <SettingsRow
            label={t('settings.themes.theme.label')}
            description={<p>{t('settings.themes.theme.description')}</p>}
            control={
              <button
                type="button"
                onClick={() => duplicate(theme)}
                className="pressable flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium font-label text-foreground hover:bg-accent"
              >
                <Plus aria-hidden className="h-3.5 w-3.5" />
                {t('settings.themes.theme.new')}
              </button>
            }
          >
            <div ref={gallery}>
              <ThemeGallery
                onEdit={({ id }) => editTheme(id)}
                onDuplicate={duplicate}
                onDelete={askToDelete}
              />
            </div>
          </SettingsRow>
          <TypographyPanel />
        </>
      )}
      <DeleteThemeDialog
        theme={toDelete}
        inUse={toDelete?.id === preferences.themeId}
        onDelete={({ id }) =>
          backToGallery(() => {
            setToDelete(null);
            updateAppearance((current) => deleteTheme(current, id));
          })
        }
        onClose={() => {
          setToDelete(null);
          returnFocus.current?.();
        }}
      />
    </>
  );
}
