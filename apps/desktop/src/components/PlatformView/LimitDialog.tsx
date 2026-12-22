import { useId, useState } from 'react';
import { useI18n } from '../../i18n';
import { exactDuration } from '../../lib/platformCards';
import { limitForm, readLimitForm, timeoutStep, type LimitForm, type RoleLimit } from '../../lib/platformChanges';
import { Select } from '../ui/Select';
import { ChangeDialog, FIELD, FIELD_LABEL, previewOf } from './ChangeDialog';
import type { Changes } from './changes';

export function LimitDialog({ role, changes, onClose }: { role: RoleLimit; changes: Changes; onClose: () => void }) {
  const { t, format } = useI18n();
  const id = useId();
  const [form, setForm] = useState(() => limitForm(role));
  const set = (part: Partial<LimitForm>) => setForm((current) => ({ ...current, ...part }));
  const limitMs = readLimitForm(form);
  const { fallbackMs } = role;
  const fallback =
    fallbackMs === undefined
      ? t('platform.api.notSet')
      : fallbackMs === 0
        ? t('platform.api.noLimit')
        : exactDuration(fallbackMs, format);
  const step = limitMs === undefined ? undefined : timeoutStep(role, limitMs, changes.context);
  return (
    <ChangeDialog
      title={t('platform.limit.title', { role: role.name })}
      {...previewOf(step)}
      submitLabel={t('platform.dialog.stage')}
      disabled={changes.disabled || step?.kind !== 'stage'}
      onSubmit={() => {
        if (step) changes.run(step);
        onClose();
      }}
      onClose={onClose}
    >
      <div>
        <label htmlFor={`${id}-mode`} className={FIELD_LABEL}>
          {t('platform.limit.mode')}
        </label>
        <Select
          id={`${id}-mode`}
          value={form.mode}
          options={(['own', 'none', 'inherit'] as const).map((mode) => ({
            value: mode,
            label: mode === 'inherit' ? t('platform.limit.inherit', { limit: fallback }) : t(`platform.limit.${mode}`),
          }))}
          onChange={(mode) => set({ mode })}
        />
      </div>
      {form.mode === 'own' && (
        <div>
          <label htmlFor={`${id}-length`} className={FIELD_LABEL}>
            {t('platform.limit.length')}
          </label>
          <div className="flex gap-2">
            <input
              id={`${id}-length`}
              type="number"
              min={0}
              step="any"
              autoFocus
              value={form.length}
              onChange={(event) => set({ length: event.target.value })}
              aria-invalid={limitMs === undefined}
              className={FIELD}
            />
            <Select
              value={form.unit}
              className="w-32 shrink-0"
              aria-label={t('platform.user.unit')}
              options={[
                { value: 'second', label: t('platform.limit.seconds') },
                { value: 'minute', label: t('platform.limit.minutes') },
              ]}
              onChange={(unit) => set({ unit })}
            />
          </div>
          {limitMs === undefined && (
            <p className="mt-1 text-[10px] text-destructive">{t('platform.limit.invalid')}</p>
          )}
        </div>
      )}
      <p className="text-[10px] text-muted-foreground">{t('platform.limit.note')}</p>
    </ChangeDialog>
  );
}
