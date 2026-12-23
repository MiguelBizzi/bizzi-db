import type { CSSProperties } from 'react';

const TONES: Record<string, string> = {
  String: '--syntax-string',
  Int32: '--syntax-constant',
  Int64: '--syntax-constant',
  Double: '--syntax-constant',
  Decimal128: '--syntax-constant',
  ObjectId: '--syntax-keyword',
  Date: '--syntax-function',
  Timestamp: '--syntax-function',
  Boolean: '--syntax-type',
  Null: '--syntax-type',
  Undefined: '--syntax-type',
  MinKey: '--syntax-type',
  MaxKey: '--syntax-type',
  Object: '--muted-foreground',
  Array: '--muted-foreground',
};

export function toneVar(label: string): string {
  return `var(${TONES[label] ?? '--syntax-operator'})`;
}

export function TypeBadge({ label }: { label: string }) {
  const tone = toneVar(label);
  const style: CSSProperties = {
    color: tone,
    backgroundColor: `color-mix(in oklch, ${tone} 12%, transparent)`,
    borderColor: `color-mix(in oklch, ${tone} 30%, transparent)`,
  };
  return (
    <span
      className="shrink-0 px-[0.6em] rounded-[4px] border text-[0.8333em] leading-[1.6] font-medium font-sans tabular-nums"
      style={style}
    >
      {label}
    </span>
  );
}
