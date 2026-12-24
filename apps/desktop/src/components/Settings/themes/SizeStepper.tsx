import { useRef } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { useI18n } from '../../../i18n';
import { keepInPlace } from '../../../lib/appearance/keepInPlace';

interface SizeStepperProps {
  label: string;
  value: number;
  range: { min: number; max: number; default: number };
  onChange: (value: number) => void;
}

const FOCUS = 'outline-ring focus-visible:outline-2';
const STEP = `flex h-full w-7 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent ${FOCUS} focus-visible:-outline-offset-2`;

const pixels = (size: number) => `${size} px`;

export function SizeStepper({ label, value, range, onChange }: SizeStepperProps) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const larger = useRef<HTMLButtonElement>(null);

  const change = (next: number) => {
    if (next < range.min || next > range.max || next === value) return;
    keepInPlace(box.current!, box.current!.closest('.overflow-y-auto'), () => onChange(next));
  };

  return (
    <div role="group" aria-label={label} className="flex items-center gap-1.5">
      <button
        type="button"
        aria-label={t('settings.themes.size.reset', { size: pixels(range.default) })}
        title={t('settings.themes.size.reset', { size: pixels(range.default) })}
        onClick={() => {
          // This button is about to hide, which would drop the focus.
          larger.current?.focus({ preventScroll: true });
          change(range.default);
        }}
        className={`flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground ${FOCUS} ${
          value === range.default ? 'invisible' : ''
        }`}
      >
        <RotateCcw className="h-3.5 w-3.5" />
      </button>
      {/* aria-disabled, not disabled: a disabled button would drop the focus at the end of the range. */}
      <div ref={box} className="flex h-7 items-center overflow-hidden rounded-lg border border-border bg-background">
        <button
          type="button"
          aria-label={t('settings.themes.size.smaller')}
          aria-disabled={value <= range.min}
          onClick={() => change(value - 1)}
          className={STEP}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <output className="w-14 border-x border-border text-center text-xs leading-7 tabular-nums">{pixels(value)}</output>
        <button
          ref={larger}
          type="button"
          aria-label={t('settings.themes.size.larger')}
          aria-disabled={value >= range.max}
          onClick={() => change(value + 1)}
          className={STEP}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
