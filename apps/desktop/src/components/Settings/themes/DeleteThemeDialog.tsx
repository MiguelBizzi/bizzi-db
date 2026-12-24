import { useEffect, useId, useRef } from 'react';
import { useIsPresent } from 'motion/react';
import { createPortal } from 'react-dom';
import { Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n';
import { PRESETS } from '../../../lib/appearance/presets';
import type { Theme } from '../../../lib/appearance/theme';
import { useMenuModalGate } from '../../../lib/commands/useMenuModalGate';
import { useEscapeStep } from '../../../lib/settings/escapeStep';
import { Modal, ModalPanel } from '../../ui/Modal';
import { OverlayPresence } from '../../ui/OverlayPresence';

interface DeleteThemeDialogProps {
  /** `null` while closed. */
  theme: Theme | null;
  inUse: boolean;
  onDelete: (theme: Theme) => void;
  onClose: () => void;
}

function DeleteThemeDialogBody({ theme, inUse, onDelete, onClose }: DeleteThemeDialogProps & { theme: Theme }) {
  const { t } = useI18n();
  const isPresent = useIsPresent();
  const heading = useId();
  const message = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  useMenuModalGate('delete-theme', isPresent);
  useEscapeStep(isPresent, onClose);
  useEffect(() => cancel.current?.focus(), []);

  // In a portal, as Settings stacks below the title bar and the dialog must cover both.
  return createPortal(
    <Modal onScrimClick={onClose}>
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        aria-describedby={message}
        className="w-full max-w-sm space-y-3 rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl"
      >
        <h2 id={heading} className="text-sm font-semibold font-label break-words">
          {t('settings.themes.delete.title', { name: theme.name })}
        </h2>
        <p id={message} className="text-xs leading-relaxed text-muted-foreground">
          {inUse
            ? t('settings.themes.delete.fallback', { name: PRESETS[0]!.name })
            : t('settings.themes.delete.permanent')}
        </p>
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            ref={cancel}
            type="button"
            onClick={onClose}
            className="pressable rounded-lg px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent"
          >
            {t('common.actions.cancel')}
          </button>
          <button
            type="button"
            onClick={() => onDelete(theme)}
            className="pressable flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white shadow-md transition-colors hover:bg-rose-500"
          >
            <Trash2 aria-hidden className="h-3.5 w-3.5" />
            {t('settings.themes.delete.submit')}
          </button>
        </div>
      </ModalPanel>
    </Modal>,
    document.body
  );
}

export function DeleteThemeDialog({ theme, ...rest }: DeleteThemeDialogProps) {
  return (
    <OverlayPresence isOpen={theme !== null}>
      {theme && <DeleteThemeDialogBody theme={theme} {...rest} />}
    </OverlayPresence>
  );
}
