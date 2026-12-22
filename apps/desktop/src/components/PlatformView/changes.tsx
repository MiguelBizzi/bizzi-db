import type { AccessStep } from '../../lib/accessChanges';
import { useI18n } from '../../i18n';
import type { ChangeContext } from '../../lib/platformChanges';
import type { StagedSchemaChange } from '../../lib/schemaQueue';
import { ACTION, PENDING, Warning } from './parts';

/** What a card needs to stage changes. */
export interface Changes {
  context: ChangeContext;
  staged: StagedSchemaChange[];
  disabled: boolean;
  /** From a card, a change with a warning is confirmed first. */
  run: (step: AccessStep) => void;
}

export function stagedWith(changes: Changes, key: string): StagedSchemaChange | undefined {
  return changes.staged.find((change) => change.key === key);
}

export function PendingBadge() {
  const { t } = useI18n();
  return <span className={PENDING}>{t('platform.pending')}</span>;
}

/** What the changes waiting for this row will do. */
export function StagedDetail({ changes }: { changes: (StagedSchemaChange | undefined)[] }) {
  const present = changes.filter((change) => change !== undefined);
  return (
    <>
      {present.map(({ key, title }) => (
        <span key={key} className="block text-foreground">
          {title}
        </span>
      ))}
      {[...new Set(present.flatMap(({ warnings }) => warnings))].map((warning) => (
        <Warning key={warning}>{warning}</Warning>
      ))}
    </>
  );
}

/** Starts a change, or takes back the staged one. */
export function ChangeButton({
  changes,
  staged,
  label,
  name,
  onClick,
}: {
  changes: Changes;
  staged: StagedSchemaChange | undefined;
  label: string;
  /** Names the button for a screen reader, with the row it is in. */
  name: string;
  onClick: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className={ACTION}
      disabled={changes.disabled}
      aria-label={staged ? `${t('platform.undo')}: ${staged.title}` : name}
      onClick={() => (staged ? changes.run({ kind: 'unstage', key: staged.key }) : onClick())}
    >
      {staged ? t('platform.undo') : label}
    </button>
  );
}
