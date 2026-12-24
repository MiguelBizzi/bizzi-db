import { useId, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useI18n } from '../../../i18n';
import { hexWhileTyping, isHexStart, parseColor, parseHexInput, toHex } from '../../../lib/appearance/color';

interface ColorFieldProps {
  label: string;
  /** Any color a theme can store; shown as hex. */
  value: string;
  onChange: (hex: string) => void;
  /** Present when the color no longer follows the others. */
  onReset?: () => void;
}

const FOCUS = 'outline-ring focus-visible:outline-2';

export function ColorField({ label, value, onChange, onReset }: ColorFieldProps) {
  const { t } = useI18n();
  const id = useId();
  const errorId = useId();
  const field = useRef<HTMLInputElement>(null);
  // What is being typed, which can differ from the color in use.
  const [draft, setDraft] = useState<string | null>(null);
  const [entered, setEntered] = useState(false);

  const hex = toHex(parseColor(value)!);
  const invalid = draft !== null && (entered || !isHexStart(draft));

  // A stored oklch value and its hex are the same color, so only a real change may replace it.
  const change = (next: string) => {
    if (next !== hex) onChange(next);
  };

  const applyDraft = (): boolean => {
    const next = draft === null ? hex : parseHexInput(draft);
    if (!next) return false;
    change(next);
    setDraft(null);
    return true;
  };

  return (
    <div className="min-w-0">
      <div className="flex min-h-8 items-center gap-2">
        <label htmlFor={id} className="min-w-0 flex-1 text-xs font-label break-words">
          {label}
        </label>
        {onReset && (
          <button
            type="button"
            aria-label={t('settings.themes.editor.reset', { color: label })}
            title={t('settings.themes.editor.reset', { color: label })}
            onClick={() => {
              // This button is about to go, which would drop the focus.
              field.current?.focus({ preventScroll: true });
              setDraft(null);
              onReset();
            }}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground ${FOCUS}`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
        <input
          type="color"
          aria-label={t('settings.themes.editor.pick', { color: label })}
          value={hex}
          onChange={(event) => {
            setDraft(null);
            change(event.target.value);
          }}
          onKeyDown={(event) => {
            // Settings ignores an Escape from here, as it may close the picker. The next one must reach it.
            if (event.key === 'Escape') event.currentTarget.blur();
          }}
          className={`h-7 w-9 shrink-0 cursor-pointer appearance-none overflow-hidden rounded-lg border border-border bg-transparent p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 ${FOCUS} focus-visible:outline-offset-2`}
        />
        <input
          ref={field}
          id={id}
          type="text"
          value={draft ?? hex}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(event) => {
            const text = event.target.value;
            setDraft(text);
            setEntered(false);
            const next = hexWhileTyping(text);
            if (next) change(next);
          }}
          onBlur={() => {
            if (!applyDraft()) setDraft(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) setEntered(!applyDraft());
          }}
          className={`h-7 w-20 shrink-0 rounded-lg border bg-background px-2 font-mono text-xs text-foreground focus:outline-none ${
            invalid ? 'border-rose-500' : 'border-border focus:border-primary'
          }`}
        />
      </div>
      {invalid && (
        <p id={errorId} role="alert" className="pb-1 text-right text-xs text-rose-400">
          {t('settings.themes.editor.invalid')}
        </p>
      )}
    </div>
  );
}
