import { useMemo } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  MONGO_FIELD_TYPES,
  emptyValidatorField,
  fieldErrors,
  type ValidatorField,
} from '../../lib/document/validator';
import { useI18n } from '../../i18n';
import { Checkbox } from '../ui/Checkbox';
import { Select } from '../ui/Select';

const inputClass =
  'w-full px-3 py-2 bg-background border border-border rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary disabled:opacity-50';
const labelClass = 'block text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground mb-1';

interface ValidatorFieldsEditorProps {
  /** Prefixes element ids, so two editors can be mounted at once. */
  idPrefix: string;
  fields: ValidatorField[];
  reject: boolean;
  disabled?: boolean;
  showErrors: boolean;
  onFieldsChange: (update: (prev: ValidatorField[]) => ValidatorField[]) => void;
  onRejectChange: (reject: boolean) => void;
}

/** The validation-rule field grid shared by the New Collection designer and the Structure view. */
export function ValidatorFieldsEditor({
  idPrefix,
  fields,
  reject,
  disabled,
  showErrors,
  onFieldsChange,
  onRejectChange,
}: ValidatorFieldsEditorProps) {
  const { t } = useI18n();
  const rowErrors = useMemo(() => fieldErrors(fields, t), [fields, t]);
  const updateField = (index: number, next: ValidatorField) =>
    onFieldsChange((prev) => prev.map((f, i) => (i === index ? next : f)));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className={labelClass}>{t('document.validator.fields')}</div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onFieldsChange((prev) => [...prev, emptyValidatorField()])}
          className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background hover:bg-accent border border-border text-xs font-medium disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t('document.validator.addField')}</span>
        </button>
      </div>
      {fields.length === 0 && (
        <div className="text-[0.6875rem] text-muted-foreground">{t('document.validator.noFields')}</div>
      )}

      {fields.map((field, index) => {
        const error = showErrors ? rowErrors[index] : null;
        return (
          <div key={index} className="rounded-xl border border-border bg-card p-3">
            <div className="flex items-end gap-3">
              <div className="flex-1 min-w-0">
                <label className={labelClass} htmlFor={`${idPrefix}-field-name-${index}`}>
                  {t('document.validator.fieldName')}
                </label>
                <input
                  id={`${idPrefix}-field-name-${index}`}
                  type="text"
                  value={field.name}
                  disabled={disabled}
                  placeholder={t('document.validator.namePlaceholder')}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  onChange={(event) => updateField(index, { ...field, name: event.target.value })}
                  className={inputClass}
                />
              </div>
              <div className="w-40 shrink-0">
                <label className={labelClass} htmlFor={`${idPrefix}-field-type-${index}`}>
                  {t('document.validator.type')}
                </label>
                <Select
                  id={`${idPrefix}-field-type-${index}`}
                  className="font-mono"
                  value={field.bsonType}
                  disabled={disabled}
                  aria-label={t('document.validator.fieldType')}
                  options={MONGO_FIELD_TYPES}
                  onChange={(bsonType) => updateField(index, { ...field, bsonType })}
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-label pb-2.5 shrink-0">
                <Checkbox
                  checked={field.required}
                  aria-label={t('document.validator.required')}
                  onCheckedChange={(required) => !disabled && updateField(index, { ...field, required })}
                />
                {t('document.validator.required')}
              </label>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onFieldsChange((prev) => prev.filter((_, i) => i !== index))}
                aria-label={t('document.validator.remove')}
                className="p-2 mb-0.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-rose-300 disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            {error && <div className="mt-1 text-[0.6875rem] text-rose-300">{error}</div>}
          </div>
        );
      })}

      {fields.length > 0 && (
        <label className="flex items-center gap-2 text-xs">
          <Checkbox
            checked={reject}
            aria-label={t('document.validator.reject')}
            onCheckedChange={(next) => !disabled && onRejectChange(next)}
          />
          {t('document.validator.reject')}
        </label>
      )}
    </div>
  );
}
