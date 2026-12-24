import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { radioTarget } from '../../../lib/radioGroup';

export interface RadioCard<T extends string> {
  value: T;
  name: string;
  preview: ReactNode;
  /** Shown beside the name; decorative. */
  mark?: ReactNode;
  /** Id of text elsewhere that adds to the name. */
  describedBy?: string;
  /** A button over the lower right corner. Beside the radio, not in it: a radio cannot hold controls. */
  action?: ReactNode;
}

interface RadioCardsProps<T extends string> {
  label: string;
  value: T;
  cards: RadioCard<T>[];
  onChange: (value: T) => void;
  className: string;
}

export function RadioCards<T extends string>({ label, value, cards, onChange, className }: RadioCardsProps<T>) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = radioTarget(event.key, index, cards.length);
    if (target === null) return;
    event.preventDefault();
    buttons.current[target]?.focus();
    onChange(cards[target]!.value);
  };

  return (
    <div role="radiogroup" aria-label={label} className={`grid gap-3 ${className}`}>
      {cards.map((card, index) => {
        const checked = card.value === value;
        return (
          <div key={card.value} className="group relative grid min-w-0 grid-cols-1">
            <button
              ref={(node) => {
                buttons.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-describedby={card.describedBy}
              tabIndex={checked ? 0 : -1}
              onKeyDown={(event) => onKeyDown(event, index)}
              onClick={(event) => {
                // WebKit does not focus a clicked button, and the arrow keys start from the focus.
                event.currentTarget.focus();
                onChange(card.value);
              }}
              className={`flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-left outline-ring focus-visible:outline-2 focus-visible:outline-offset-4 ${
                checked ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-muted-foreground/60'
              }`}
            >
              {card.preview}
              <span className={`flex w-full flex-1 items-center gap-2 border-t border-border py-2.5 pl-3 text-xs font-medium font-label text-card-foreground ${
                card.action ? 'pr-9' : 'pr-3'
              }`}>
                <span className="min-w-0 flex-1 break-words">{card.name}</span>
                <Check aria-hidden className={`h-3.5 w-3.5 shrink-0 text-primary ${checked ? '' : 'invisible'}`} />
                {card.mark}
              </span>
            </button>
            {card.action && <span className="absolute right-0 bottom-0 h-9 w-8">{card.action}</span>}
          </div>
        );
      })}
    </div>
  );
}
