import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref } from 'react';
import { motion, useIsPresent } from 'motion/react';
import {
  Accessibility,
  ArrowLeft,
  Languages,
  Palette,
  RefreshCw,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { fade } from '../../lib/motion';
import { escapeSteps, isSettingsDismissKey } from '../../lib/settings/dismiss';
import { EscapeStepsContext } from '../../lib/settings/escapeStep';
import { adjacentSection, groupedSections, sectionItemToFocus, sectionStep, type SettingsSectionId } from '../../lib/settings/sections';
import { OverlayPresence } from '../ui/OverlayPresence';

const ICONS: Record<SettingsSectionId, LucideIcon> = {
  themes: Palette,
  language: Languages,
  accessibility: Accessibility,
  security: ShieldCheck,
  updates: RefreshCw,
};

const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60';

interface SettingsPageBodyProps {
  section: SettingsSectionId;
  /** A dialog, drawer or the palette is open over Settings and takes Escape first. */
  overlayOpen: boolean;
  onSelectSection: (id: SettingsSectionId) => void;
  onClose: () => void;
  renderSection: (id: SettingsSectionId) => ReactNode;
  scrollerRef: Ref<HTMLDivElement>;
}

function SettingsPageBody({
  section,
  overlayOpen,
  onSelectSection,
  onClose,
  renderSection,
  scrollerRef,
}: SettingsPageBodyProps) {
  const { t } = useI18n();
  const isPresent = useIsPresent();
  const [steps] = useState(escapeSteps);
  const page = useRef<HTMLElement>(null);
  const itemRefs = useRef<Partial<Record<SettingsSectionId, HTMLButtonElement | null>>>({});

  useLayoutEffect(() => {
    // The theme editor takes the focus itself when Settings opens on it.
    if (!overlayOpen && !page.current?.contains(document.activeElement)) itemRefs.current[section]?.focus({ preventScroll: true });
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A menu command can change the section while the focus is on the item of another one.
  useLayoutEffect(() => {
    sectionItemToFocus(itemRefs.current, section, document.activeElement)?.focus({ preventScroll: true });
  }, [section]);

  useEffect(() => {
    if (!isPresent || overlayOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (!isSettingsDismissKey(event)) return;
      event.preventDefault();
      // Closing uncovers the workspace at once, and its drawers also listen here for Escape.
      event.stopImmediatePropagation();
      if (!steps.run()) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPresent, overlayOpen, onClose, steps]);

  const onNavKeyDown = (event: ReactKeyboardEvent) => {
    const step = sectionStep(event.key);
    if (step === null || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const next = adjacentSection(section, step);
    onSelectSection(next);
    itemRefs.current[next]?.focus();
  };

  return (
    <motion.section
      ref={page}
      variants={fade}
      initial="initial"
      animate="animate"
      exit="exit"
      aria-label={t('common.actions.settings')}
      className="absolute inset-0 z-30 flex bg-background text-foreground"
      // While fading out it must not take clicks meant for the workspace.
      style={{ pointerEvents: isPresent ? undefined : 'none' }}
    >
      <div className="w-56 shrink-0 overflow-y-auto border-r border-sidebar-border bg-sidebar p-3 text-sidebar-foreground font-label">
        <button
          type="button"
          onClick={onClose}
          className={`w-full h-8 px-2.5 flex items-center gap-2.5 rounded-lg text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground ${FOCUS_RING}`}
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1 text-left">{t('settings.back')}</span>
          <kbd className="text-[0.625rem] font-mono">Esc{/* i18n-ignore: key name */}</kbd>
        </button>

        <nav aria-label={t('common.actions.settings')} onKeyDown={onNavKeyDown}>
          {groupedSections().map(({ group, sections }) => (
            <div key={group} role="group" aria-labelledby={`settings-group-${group}`} className="mt-6">
              <div id={`settings-group-${group}`} className="px-2.5 pb-2 text-[0.6875rem] text-muted-foreground">
                {t(`settings.groups.${group}`)}
              </div>
              <div className="space-y-0.5">
                {sections.map(({ id }) => {
                  const Icon = ICONS[id];
                  const current = id === section;
                  return (
                    <button
                      key={id}
                      ref={(node) => {
                        itemRefs.current[id] = node;
                      }}
                      type="button"
                      aria-current={current ? 'page' : undefined}
                      onClick={(event) => {
                        // WebKit does not focus a clicked button, and the arrow keys start from the focus.
                        event.currentTarget.focus();
                        onSelectSection(id);
                      }}
                      className={`w-full h-8 px-2.5 flex items-center gap-2.5 rounded-lg text-left text-xs transition-colors ${FOCUS_RING} ${
                        current ? 'bg-accent text-foreground font-medium' : 'hover:bg-accent/50 hover:text-foreground'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${current ? 'text-primary' : 'text-muted-foreground'}`} />
                      <span className="truncate">{t(`settings.sections.${id}.title`)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div key={section} ref={scrollerRef} className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-10">
          <h1 className="text-xl font-semibold tracking-tight">{t(`settings.sections.${section}.title`)}</h1>
          <p className="mt-2 mb-8 text-xs leading-relaxed text-muted-foreground">
            {t(`settings.sections.${section}.description`)}
          </p>
          <EscapeStepsContext value={steps}>{renderSection(section)}</EscapeStepsContext>
        </div>
      </div>
    </motion.section>
  );
}

interface SettingsPageProps extends Omit<SettingsPageBodyProps, 'section'> {
  /** `null` while Settings is closed. */
  section: SettingsSectionId | null;
}

export function SettingsPage({ section, ...rest }: SettingsPageProps) {
  return (
    <OverlayPresence isOpen={section !== null}>
      {section !== null && <SettingsPageBody section={section} {...rest} />}
    </OverlayPresence>
  );
}
