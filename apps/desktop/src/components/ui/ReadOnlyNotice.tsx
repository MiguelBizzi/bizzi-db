import { Lock } from 'lucide-react';

export function ReadOnlyNotice({ message }: { message: string }) {
  return (
    <div className="px-4 py-2 text-[0.6875rem] font-sans border-b border-border text-muted-foreground flex items-center gap-2 shrink-0">
      <Lock className="w-3.5 h-3.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
