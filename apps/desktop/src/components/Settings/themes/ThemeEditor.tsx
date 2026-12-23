import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useIsPresent } from 'motion/react';
import { AlertTriangle, ArrowLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../../i18n';
import { flushAppearance, setPreviewMode, updateAppearance, useAppearance } from '../../../lib/appearance/appearance';
import {
  ADVANCED_GROUPS,
  contrastWarnings,
  editKeyColor,
  renameTheme,
  setOverride,
  THEME_NAME_LENGTH,
  type ColorName,
  type KeyColorEdit,
} from '../../../lib/appearance/customThemes';
import type { AppearancePreferences } from '../../../lib/appearance/preferences';
import { statusColor } from '../../../lib/appearance/preview';
import {
  deriveTokens,
  KEY_COLORS,
  STATUS,
  type KeyColors,
  type Mode,
  type Status,
  type Theme,
  type Token,
} from '../../../lib/appearance/theme';
import { radioTarget } from '../../../lib/radioGroup';
import { useEscapeStep } from '../../../lib/settings/escapeStep';
import { SettingsRow } from '../SettingsRow';
import { ColorField } from './ColorField';
import { ThemePreview } from './ThemePreview';
import { TypographySample } from './TypographySample';

const FOCUS = 'outline-ring focus-visible:outline-2';
const COLOR_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-x-10 gap-y-2';
const MODES: Mode[] = ['light', 'dark'];

const edit = (change: (current: AppearancePreferences) => AppearancePreferences) =>
  updateAppearance(change, { saveLater: true });

const isStatus = (name: ColorName): name is Status => (STATUS as readonly string[]).includes(name);

function NameField({ id, theme }: { id: string; theme: Theme }) {
  const [draft, setDraft] = useState<string | null>(null);
  const nameBefore = useRef(theme.name);
  const rename = (name: string) => edit((current) => renameTheme(current, theme.id, name));
  return (
    <input
      id={id}
      type="text"
      value={draft ?? theme.name}
      maxLength={THEME_NAME_LENGTH}
      autoComplete="off"
      spellCheck={false}
      onFocus={() => {
        nameBefore.current = theme.name;
      }}
      onChange={(event) => {
        setDraft(event.target.value);
        rename(event.target.value.trim() || nameBefore.current);
      }}
      onBlur={() => setDraft(null)}
      className="h-8 w-64 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
    />
  );
}

function ModeSwitch({ mode }: { mode: Mode }) {
  const { t } = useI18n();
  const buttons = useRef<Partial<Record<Mode, HTMLButtonElement | null>>>({});
  return (
    <div
      role="radiogroup"
      aria-label={t('settings.themes.editor.mode')}
      className="flex items-center rounded-lg border border-border bg-background p-0.5"
    >
      {MODES.map((value, index) => (
        <button
          key={value}
          ref={(node) => {
            buttons.current[value] = node;
          }}
          type="button"
          role="radio"
          aria-checked={mode === value}
          tabIndex={mode === value ? 0 : -1}
          onClick={(event) => {
            // WebKit does not focus a clicked button, and the arrow keys start from the focus.
            event.currentTarget.focus();
            setPreviewMode(value);
          }}
          onKeyDown={(event) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const target = radioTarget(event.key, index, MODES.length);
            if (target === null) return;
            event.preventDefault();
            buttons.current[MODES[target]!]?.focus();
            setPreviewMode(MODES[target]!);
          }}
          className={`rounded-md px-3 py-1 text-xs font-medium font-label transition-colors ${FOCUS} ${
            mode === value ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {t(`settings.themes.mode.${value}`)}
        </button>
      ))}
    </div>
  );
}

function ContrastWarnings({ theme, mode }: { theme: Theme; mode: Mode }) {
  const { t, format } = useI18n();
  const oneDecimal = (value: number) =>
    format.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <ul aria-live="polite" className="space-y-1.5 not-empty:mb-4">
      {contrastWarnings(theme, mode).map(({ pair, ratio, required }) => (
        // In the text color, as amber may be just as hard to read on the colors being warned about.
        <li key={pair} className="flex items-start gap-2 text-xs leading-relaxed text-foreground">
          <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          {t('settings.themes.editor.warning', {
            pair: t(`settings.themes.editor.pairs.${pair}`),
            ratio: oneDecimal(ratio),
            required: oneDecimal(required),
          })}
        </li>
      ))}
    </ul>
  );
}

function AdvancedColors({ theme, mode }: { theme: Theme; mode: Mode }) {
  const { t } = useI18n();
  const palette = theme[mode];
  const tokens = deriveTokens(palette, mode);
  const valueOf = (name: Token | Status) => (isStatus(name) ? statusColor(palette, mode, name) : tokens[name]);
  return ADVANCED_GROUPS.map(({ id, colors }) => (
    <fieldset key={id} className="mt-6">
      <legend className="mb-2 text-[0.6875rem] text-muted-foreground font-label">
        {t(`settings.themes.editor.groups.${id}`)}
      </legend>
      {id === 'status' && (
        <p className="mb-2 max-w-md text-xs leading-relaxed text-muted-foreground">
          {t('settings.themes.editor.statusNote')}
        </p>
      )}
      <div className={COLOR_GRID}>
        {colors.map((name) => (
          <ColorField
            key={`${mode}-${name}`}
            label={t(`settings.themes.editor.tokens.${name}`)}
            value={valueOf(name)}
            onChange={(hex) => edit((current) => setOverride(current, theme.id, mode, name, hex))}
            onReset={
              palette.overrides?.[name] === undefined
                ? undefined
                : () => edit((current) => setOverride(current, theme.id, mode, name, null))
            }
          />
        ))}
      </div>
    </fieldset>
  ));
}

function Disclosure({ label, description, children }: { label: string; description: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <div className="border-t border-border py-6">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        onClick={() => setOpen((current) => !current)}
        className={`flex items-center gap-2 rounded-md text-sm font-medium font-label ${FOCUS} focus-visible:outline-offset-4`}
      >
        <ChevronRight aria-hidden className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`} />
        {label}
      </button>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">{description}</p>
      {open && <div id={panel}>{children}</div>}
    </div>
  );
}

interface ThemeEditorProps {
  /** The custom theme in use, so that every change shows at once. */
  theme: Theme;
  takesFocus: boolean;
  onBack: () => void;
  onDelete: () => void;
}

export function ThemeEditor({ theme, takesFocus, onBack, onDelete }: ThemeEditorProps) {
  const { t } = useI18n();
  const { mode } = useAppearance();
  const isPresent = useIsPresent();
  const nameId = useId();
  const back = useRef<HTMLButtonElement>(null);
  const openedIn = useRef(mode);
  const keyColorEdit = useRef<KeyColorEdit | null>(null);

  const changeKeyColor = (key: keyof KeyColors, hex: string) =>
    edit((current) => {
      const next = editKeyColor(current, theme.id, mode, key, hex, keyColorEdit.current);
      keyColorEdit.current = next.edit;
      return next.preferences;
    });

  useLayoutEffect(() => {
    if (takesFocus) back.current?.focus({ preventScroll: true });
    back.current?.closest('.overflow-y-auto')?.scrollTo(0, 0);
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Settings keeps this mounted while it fades out, with the workspace already in view.
    if (!isPresent) return;
    setPreviewMode(openedIn.current);
    return () => {
      setPreviewMode(null);
      flushAppearance();
    };
  }, [isPresent]);

  useEscapeStep(isPresent, onBack);

  return (
    <>
      <button
        ref={back}
        type="button"
        onClick={onBack}
        className={`mb-6 flex h-8 items-center gap-2 rounded-lg pr-2.5 text-xs font-label text-muted-foreground transition-colors hover:text-foreground ${FOCUS}`}
      >
        <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
        {t('settings.themes.editor.back')}
      </button>
      <SettingsRow
        label={t('settings.themes.editor.name')}
        htmlFor={nameId}
        control={<NameField id={nameId} theme={theme} />}
      />
      <SettingsRow
        label={t('settings.themes.editor.mode')}
        description={<p>{t('settings.themes.editor.modeDescription')}</p>}
        control={<ModeSwitch mode={mode} />}
      />
      <SettingsRow
        label={t('settings.themes.editor.colors')}
        description={<p>{t('settings.themes.editor.colorsDescription')}</p>}
      >
        <ContrastWarnings theme={theme} mode={mode} />
        <div className={COLOR_GRID}>
          {KEY_COLORS.map((key) => (
            <ColorField
              key={`${mode}-${key}`}
              label={t(`settings.themes.editor.keys.${key}`)}
              value={theme[mode].key[key]}
              onChange={(hex) => changeKeyColor(key, hex)}
            />
          ))}
        </div>
      </SettingsRow>
      <SettingsRow label={t('settings.themes.editor.preview')}>
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-border">
            <ThemePreview theme={theme} mode={mode} />
          </div>
          <TypographySample />
        </div>
      </SettingsRow>
      <Disclosure
        label={t('settings.themes.editor.advanced')}
        description={t('settings.themes.editor.advancedDescription')}
      >
        <AdvancedColors theme={theme} mode={mode} />
      </Disclosure>
      <div className="border-t border-border py-6">
        <button
          type="button"
          onClick={(event) => {
            // WebKit does not focus a clicked button, and cancelling returns the focus here.
            event.currentTarget.focus();
            onDelete();
          }}
          className={`pressable h-8 rounded-lg border border-border bg-background px-3 text-xs font-medium font-label text-rose-400 hover:bg-rose-500/10 ${FOCUS}`}
        >
          {t('settings.themes.editor.delete')}
        </button>
      </div>
    </>
  );
}
