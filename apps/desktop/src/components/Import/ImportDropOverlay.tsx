import { useI18n } from '../../i18n';
import { useImportDrop, type ImportDropOptions } from '../../lib/import/useImportDrop';

/** Holds the drag state itself, so a drag never re-renders the app or a grid. */
export function ImportDropOverlay(props: ImportDropOptions) {
  const { t } = useI18n();
  const hover = useImportDrop(props);
  if (!hover) return null;
  const { left, top, width, height } = hover.element.getBoundingClientRect();
  const blocked = hover.blocked !== null;

  return (
    <div
      className={`fixed z-30 pointer-events-none flex items-center justify-center p-4 rounded-lg border-2 border-dashed ${
        blocked ? 'border-rose-500 bg-rose-500/10' : 'border-primary bg-primary/10'
      }`}
      style={{ left, top, width, height }}
    >
      <p
        role="status"
        className={`max-w-full break-words rounded-xl border border-border bg-popover px-3 py-2 text-center text-xs font-label shadow-lg ${
          blocked ? 'text-rose-400' : 'text-popover-foreground'
        }`}
      >
        {hover.blocked ?? t('import.drop.over', { name: hover.name })}
      </p>
    </div>
  );
}
