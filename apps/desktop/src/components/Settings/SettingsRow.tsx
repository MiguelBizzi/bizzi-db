import type { ReactNode } from 'react';

interface SettingsRowProps {
  label: string;
  /** Id of the control, when it is a single one the label can focus. */
  htmlFor?: string;
  description?: ReactNode;
  control?: ReactNode;
  /** Shown under the row at full width, for a warning or longer text. */
  children?: ReactNode;
}

export function SettingsRow({ label, htmlFor, description, control, children }: SettingsRowProps) {
  const Label = htmlFor ? 'label' : 'div';
  return (
    <div className="py-6 border-t border-border">
      <div className="flex items-start justify-between gap-8">
        <div className="min-w-0 flex-1">
          <Label htmlFor={htmlFor} className="block text-sm font-medium text-foreground font-label">
            {label}
          </Label>
          {description && (
            <div className="mt-1.5 max-w-md space-y-2 text-xs leading-relaxed text-muted-foreground">
              {description}
            </div>
          )}
        </div>
        {control && <div className="shrink-0 flex items-center gap-2.5">{control}</div>}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
