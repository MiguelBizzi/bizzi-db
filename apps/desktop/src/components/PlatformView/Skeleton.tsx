const NAME_WIDTHS = ['w-32', 'w-40', 'w-28', 'w-36'];

/** `line` is the height of the text it stands for, so that the text takes the same room. */
export function SkeletonBar({ line, bar }: { line: string; bar: string }) {
  return (
    <span aria-hidden="true" className={`flex items-center ${line}`}>
      <span className={`table-skeleton-bar block max-w-full ${bar}`} />
    </span>
  );
}

export function SkeletonRows({ count, detail = true }: { count: number; detail?: boolean }) {
  return (
    <div aria-hidden="true" className="divide-y divide-border border border-border rounded-xl overflow-hidden">
      {Array.from({ length: count }, (_, row) => (
        <div key={row} className="p-2.5 space-y-0.5">
          <SkeletonBar line={detail ? 'h-4' : 'h-6'} bar={`h-3 ${NAME_WIDTHS[row % NAME_WIDTHS.length]}`} />
          {detail && <SkeletonBar line="h-[0.833125rem]" bar="h-2 w-48" />}
        </div>
      ))}
    </div>
  );
}
