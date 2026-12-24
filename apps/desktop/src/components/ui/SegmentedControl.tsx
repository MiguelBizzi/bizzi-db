import { useRef, type KeyboardEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { radioTarget } from '../../lib/radioGroup';

export interface Segment<T extends string> {
  value: T;
  label: string;
  Icon: LucideIcon;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  value: T;
  segments: readonly Segment<T>[];
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({ label, value, segments, onChange }: SegmentedControlProps<T>) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = radioTarget(event.key, index, segments.length);
    if (target === null) return;
    event.preventDefault();
    buttons.current[target]?.focus();
    onChange(segments[target]!.value);
  };

  return (
    <div role="radiogroup" aria-label={label} className="flex items-center p-0.5 rounded-lg bg-background border border-border">
      {segments.map(({ value: segment, label: name, Icon }, index) => (
        <button
          key={segment}
          ref={(node) => {
            buttons.current[index] = node;
          }}
          type="button"
          role="radio"
          aria-checked={value === segment}
          tabIndex={value === segment ? 0 : -1}
          onKeyDown={(event) => onKeyDown(event, index)}
          onClick={(event) => {
            // WebKit does not focus a clicked button, and the arrow keys start from the focus.
            event.currentTarget.focus();
            onChange(segment);
          }}
          className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium transition-colors ${
            value === segment ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
          {name}
        </button>
      ))}
    </div>
  );
}
