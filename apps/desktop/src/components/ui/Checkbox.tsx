import { Check } from 'lucide-react';

interface CheckboxProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  id?: string;
  'aria-label'?: string;
  /** Keeps its pixel size at every interface size, for data grid rows. */
  fixedSize?: boolean;
}

export function Checkbox({
  checked,
  onCheckedChange,
  id,
  'aria-label': ariaLabel,
  fixedSize = false,
}: CheckboxProps) {
  const box = fixedSize ? 'h-[16px] w-[16px]' : 'h-4 w-4';
  return (
    <span className={`relative inline-flex ${box} shrink-0`}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-label={ariaLabel}
        onChange={(event) => onCheckedChange(event.target.checked)}
        className={`peer ${box} cursor-pointer appearance-none rounded-[5px] border border-border bg-background transition-colors checked:border-primary checked:bg-primary hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60`}
      />
      <Check
        className={`pointer-events-none absolute inset-0 m-auto ${fixedSize ? 'h-[12px] w-[12px]' : 'h-3 w-3'} text-primary-foreground opacity-0 scale-75 transition-[opacity,scale] peer-checked:opacity-100 peer-checked:scale-100`}
        strokeWidth={3}
      />
    </span>
  );
}
