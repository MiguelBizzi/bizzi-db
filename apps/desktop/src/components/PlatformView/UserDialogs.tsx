import { useId, useState } from 'react';
import { useI18n } from '../../i18n';
import { banStep, canConfirmUser, deleteUserSteps, type UserRef } from '../../lib/platformChanges';
import type { BanLength } from '../../lib/ddl/types';
import { Checkbox } from '../ui/Checkbox';
import { Select } from '../ui/Select';
import { ChangeDialog, FIELD, FIELD_LABEL, previewOf } from './ChangeDialog';
import type { Changes } from './changes';

const LONGEST_BAN = 100_000;

export function BanUserDialog({
  user,
  changes,
  onClose,
}: {
  user: UserRef & { banned: boolean };
  changes: Changes;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [forever, setForever] = useState(false);
  const [amount, setAmount] = useState('7');
  const [unit, setUnit] = useState<BanLength['unit']>('day');
  const count = Number(amount);
  const valid = forever || (Number.isInteger(count) && count >= 1 && count <= LONGEST_BAN);
  const step = valid ? banStep(user, forever ? null : { amount: count, unit }, changes.context) : undefined;
  return (
    <ChangeDialog
      title={t('platform.user.banTitle')}
      {...previewOf(step)}
      submitLabel={t('platform.dialog.stage')}
      disabled={!step || changes.disabled}
      onSubmit={() => {
        if (step) changes.run(step);
        onClose();
      }}
      onClose={onClose}
    >
      <p className="text-foreground break-words">
        {t('platform.user.banIntro', { user: user.contact ?? user.id })}
      </p>
      <div>
        <label htmlFor={id} className={FIELD_LABEL}>
          {t('platform.user.banFor')}
        </label>
        <div className="flex gap-2">
          <input
            id={id}
            type="number"
            min={1}
            max={LONGEST_BAN}
            step={1}
            autoFocus
            value={amount}
            disabled={forever}
            onChange={(event) => setAmount(event.target.value)}
            className={FIELD}
          />
          <Select
            value={unit}
            disabled={forever}
            className="w-32 shrink-0"
            aria-label={t('platform.user.unit')}
            options={[
              { value: 'hour', label: t('platform.user.hours') },
              { value: 'day', label: t('platform.user.days') },
            ]}
            onChange={setUnit}
          />
        </div>
      </div>
      <label className="flex items-center gap-2 text-foreground cursor-pointer">
        <Checkbox checked={forever} onCheckedChange={setForever} />
        {t('platform.user.banForever')}
      </label>
    </ChangeDialog>
  );
}

export function DeleteUserDialog({
  user,
  changes,
  onClose,
}: {
  user: UserRef;
  changes: Changes;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [typed, setTyped] = useState('');
  const steps = deleteUserSteps(user, changes.staged, changes.context);
  return (
    <ChangeDialog
      title={t('platform.user.deleteTitle')}
      {...previewOf(steps.at(-1))}
      submitLabel={t('platform.dialog.stage')}
      danger
      disabled={changes.disabled || !canConfirmUser(typed, user)}
      onSubmit={() => {
        steps.forEach(changes.run);
        onClose();
      }}
      onClose={onClose}
    >
      <label htmlFor={id} className={`${FIELD_LABEL} break-words select-text`}>
        {user.contact
          ? t('platform.user.typeEither', { name: user.contact, id: user.id })
          : t('platform.user.typeToConfirm', { name: user.id })}
      </label>
      <input
        id={id}
        type="text"
        autoFocus
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        className={FIELD}
      />
    </ChangeDialog>
  );
}
