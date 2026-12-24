import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Plus, RotateCcw } from 'lucide-react';
import { useI18n } from '../../i18n';
import { updateAppearance, useAppearance } from '../../lib/appearance/appearance';
import { deleteTheme } from '../../lib/appearance/customThemes';
import { resetAppearance } from '../../lib/appearance/preferences';
import type { Theme } from '../../lib/appearance/theme';
import { shortcutLabel } from '../../lib/commands/shortcutLabel';
import { focusReturner } from '../../lib/focusReturn';
import { SettingsRow } from './SettingsRow';
import { DeleteThemeDialog } from './themes/DeleteThemeDialog';
import { ModePicker } from './themes/ModePicker';
import { ThemeEditor } from './themes/ThemeEditor';
import { ThemeGallery } from './themes/ThemeGallery';
import type { ThemeEditing } from './themes/useThemeEditing';
import { TypographyPanel } from './themes/TypographyPanel';

interface ThemesSectionProps {
  editing: ThemeEditing;
  /** A form or confirmation is open over Settings and keeps the focus. */
  overlayOpen: boolean;
  onReset: () => void;
}

const BUTTON =
  'pressable flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium font-label text-foreground hover:bg-accent';

export function ThemesSection({ editing, overlayOpen, onReset }: ThemesSectionProps) {
  const { t } = useI18n();
  const { preferences, theme } = useAppearance();
  const isDefault = resetAppearance(preferences) === preferences;
  const [toDelete, setToDelete] = useState<Theme | null>(null);
  const gallery = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<(() => void) | null>(null);

  // The New Theme command can open another editor while this one asks to delete its theme.
  const [shownId, setShownId] = useState(editing.themeId);
  if (shownId !== editing.themeId) {
    setShownId(editing.themeId);
    setToDelete(null);
  }

  /** Runs `change` and moves the focus to the selected theme, since what had it is gone. */
  const backToGallery = (change?: () => void) => {
    flushSync(() => {
      editing.close();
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
      {editing.themeId === theme.id ? (
        <ThemeEditor
          key={theme.id}
          theme={theme}
          takesFocus={!overlayOpen}
          onBack={() => backToGallery()}
          onDelete={() => askToDelete(theme)}
        />
      ) : (
        <>
          <SettingsRow label={t('settings.themes.mode.label')}>
            <ModePicker />
          </SettingsRow>
          <SettingsRow
            label={t('settings.themes.theme.label')}
            description={
              <>
                <p>{t('settings.themes.theme.description')}</p>
                <p id="settings-reset-appearance">{t('settings.themes.theme.resetDescription')}</p>
              </>
            }
            control={
              <>
                {/* Not `disabled`, which would drop the keyboard focus when a reset leaves nothing to do. */}
                <button
                  type="button"
                  onClick={onReset}
                  aria-disabled={isDefault}
                  aria-describedby="settings-reset-appearance"
                  title={shortcutLabel('view.resetAppearance')}
                  className={`${BUTTON} aria-disabled:pointer-events-none aria-disabled:opacity-40`}
                >
                  <RotateCcw aria-hidden className="h-3.5 w-3.5" />
                  {t('settings.themes.theme.reset')}
                </button>
                <button type="button" onClick={() => editing.duplicate(theme.id)} className={BUTTON}>
                  <Plus aria-hidden className="h-3.5 w-3.5" />
                  {t('settings.themes.theme.new')}
                </button>
              </>
            }
          >
            <div ref={gallery}>
              <ThemeGallery
                onEdit={({ id }) => editing.edit(id)}
                onDuplicate={({ id }) => editing.duplicate(id)}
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
