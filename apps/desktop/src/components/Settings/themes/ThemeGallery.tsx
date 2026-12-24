import { useCallback, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n';
import { useAppearance } from '../../../lib/appearance/appearance';
import { isCustomTheme } from '../../../lib/appearance/customThemes';
import { PRESETS } from '../../../lib/appearance/presets';
import type { Theme, ThemePalette } from '../../../lib/appearance/theme';
import { ContextMenu, type ContextMenuItem } from '../../ui/ContextMenu';
import { RowMenuButton } from '../../ui/RowMenuButton';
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

interface ThemeGalleryProps {
  onEdit: (theme: Theme) => void;
  onDuplicate: (theme: Theme) => void;
  onDelete: (theme: Theme) => void;
}

export function ThemeGallery({ onEdit, onDuplicate, onDelete }: ThemeGalleryProps) {
  const { t } = useI18n();
  const { preferences, theme: current, mode, update } = useAppearance();
  const [menu, setMenu] = useState<{ theme: Theme; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const menuItems = (theme: Theme): ContextMenuItem[] => {
    const duplicate: ContextMenuItem = {
      id: 'duplicate',
      label: t('settings.themes.theme.duplicate'),
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => onDuplicate(theme),
    };
    if (!isCustomTheme(preferences, theme.id)) return [duplicate];
    return [
      {
        id: 'edit',
        label: t('settings.themes.theme.edit'),
        icon: <Pencil className="h-3.5 w-3.5" />,
        onSelect: () => onEdit(theme),
      },
      duplicate,
      { id: 'separator', label: '', separator: true },
      {
        id: 'delete',
        label: t('settings.themes.theme.delete'),
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        onSelect: () => onDelete(theme),
      },
    ];
  };

  return (
    <>
      <RadioCards
        label={t('settings.themes.theme.label')}
        value={current.id}
        cards={[...PRESETS, ...preferences.customThemes].map((theme) => ({
          value: theme.id,
          name: theme.name,
          preview: <ThemePreview theme={theme} mode={mode} />,
          mark: <Swatches theme={theme} />,
          action: (
            <RowMenuButton
              label={t('settings.themes.theme.actions', { name: theme.name })}
              open={menu?.theme.id === theme.id}
              onOpen={(x, y) => setMenu({ theme, x, y })}
              onClose={closeMenu}
            />
          ),
        }))}
        onChange={(themeId) => update((previous) => ({ ...previous, themeId }))}
        className="grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]"
      />
      <AnimatePresence>
        {menu && (
          <ContextMenu key={menu.theme.id} x={menu.x} y={menu.y} items={menuItems(menu.theme)} onClose={closeMenu} />
        )}
      </AnimatePresence>
    </>
  );
}
