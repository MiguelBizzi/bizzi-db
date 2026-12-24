import { useId, useState } from 'react';
import { useI18n } from '../../i18n';
import {
  BUCKET_NAME_SIGNS,
  bucketFormOf,
  createBucketStep,
  readBucketForm,
  SIZE_UNIT_NAMES,
  updateBucketStep,
  type BucketForm,
} from '../../lib/platformChanges';
import type { Bucket } from '../../lib/platformOverview';
import { Checkbox } from '../ui/Checkbox';
import { Select } from '../ui/Select';
import { ChangeDialog, FIELD, FIELD_LABEL, previewOf } from './ChangeDialog';
import type { Changes } from './changes';
import { BucketLink, PageLink } from './Dashboard';

const HINT = 'text-[0.625rem] text-muted-foreground';
const ERROR = 'text-[0.625rem] text-destructive break-words';

export function BucketDialog({
  bucket,
  taken,
  known,
  changes,
  onClose,
}: {
  /** The one being edited; absent to create one. */
  bucket?: Bucket;
  taken: string[];
  /** The settings this project's buckets have. */
  known: { sizeLimit: boolean; mimeTypes: boolean };
  changes: Changes;
  onClose: () => void;
}) {
  const { t, format } = useI18n();
  const id = useId();
  const [form, setForm] = useState(() => bucketFormOf(bucket));
  const [touched, setTouched] = useState(Boolean(bucket));
  const set = (part: Partial<BucketForm>) => {
    setForm((current) => ({ ...current, ...part }));
    setTouched(true);
  };
  const { name, settings, errors } = readBucketForm(form, bucket, taken, known);
  const step =
    settings &&
    (bucket ? updateBucketStep(bucket, settings, changes.context) : createBucketStep(name, settings, changes.context));

  return (
    <ChangeDialog
      title={bucket ? t('platform.bucket.editLabel', { name: bucket.name }) : t('platform.bucket.newTitle')}
      {...previewOf(step)}
      submitLabel={t('platform.dialog.stage')}
      disabled={changes.disabled || step?.kind !== 'stage'}
      onSubmit={() => {
        if (step) changes.run(step);
        onClose();
      }}
      onClose={onClose}
    >
      {!bucket && (
        <div className="space-y-1">
          <label htmlFor={`${id}-name`} className={FIELD_LABEL}>
            {t('platform.bucket.name')}
          </label>
          <input
            id={`${id}-name`}
            type="text"
            autoFocus
            value={form.name}
            onChange={(event) => set({ name: event.target.value })}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby={`${id}-name-note`}
            aria-invalid={touched && Boolean(errors.name)}
            className={FIELD}
          />
          <p id={`${id}-name-note`} className={touched && errors.name ? ERROR : HINT}>
            {touched && errors.name
              ? t(`platform.bucket.errors.${errors.name}`, { signs: BUCKET_NAME_SIGNS })
              : t('platform.bucket.nameHint')}
          </p>
        </div>
      )}
      <label className="flex items-start gap-2 text-foreground cursor-pointer">
        <Checkbox checked={form.isPublic} onCheckedChange={(isPublic) => set({ isPublic })} />
        <span>
          {t('platform.bucket.public')}
          {!form.isPublic && <span className={`block ${HINT}`}>{t('platform.bucket.privateHint')}</span>}
        </span>
      </label>
      {known.sizeLimit && (
        <div className="space-y-2">
          <label className="flex items-start gap-2 text-foreground cursor-pointer">
            <Checkbox checked={form.limited} onCheckedChange={(limited) => set({ limited })} />
            <span>
              {t('platform.bucket.limit')}
              <span className={`block ${HINT}`}>{t('platform.bucket.limitHint')}</span>
            </span>
          </label>
          <PageLink page="fileSettings" />
          {form.limited && (
            <>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={form.size}
                  onChange={(event) => set({ size: event.target.value })}
                  aria-label={t('platform.bucket.size')}
                  aria-invalid={Boolean(errors.size)}
                  className={FIELD}
                />
                <Select
                  value={form.unit}
                  className="w-24 shrink-0"
                  aria-label={t('platform.bucket.sizeUnit')}
                  options={SIZE_UNIT_NAMES.map((unit) => ({ value: unit, label: unit }))}
                  onChange={(unit) => set({ unit })}
                />
              </div>
              {errors.size && <p className={ERROR}>{t('platform.bucket.errors.size')}</p>}
            </>
          )}
        </div>
      )}
      {known.mimeTypes && (
        <div className="space-y-1">
          <label htmlFor={`${id}-types`} className={FIELD_LABEL}>
            {t('platform.bucket.types')}
          </label>
          <input
            id={`${id}-types`}
            type="text"
            value={form.types}
            onChange={(event) => set({ types: event.target.value })}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby={`${id}-types-note`}
            aria-invalid={Boolean(errors.types)}
            className={FIELD}
          />
          <p id={`${id}-types-note`} className={errors.types ? ERROR : HINT}>
            {errors.types
              ? t('platform.bucket.errors.types', { types: format.list(errors.types) })
              : t('platform.bucket.typesHint')}
          </p>
        </div>
      )}
      {bucket && (
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <p className={HINT}>{t('platform.bucket.deleteHint')}</p>
          <BucketLink id={bucket.id} name={bucket.name} />
        </div>
      )}
    </ChangeDialog>
  );
}
