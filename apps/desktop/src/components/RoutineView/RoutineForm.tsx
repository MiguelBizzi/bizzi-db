import { useId } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type { RoutineCapabilities } from "@db/database";
import type { DatabaseDialect } from "../../types";
import {
  emptyParameterDraft,
  type ReturnDraft,
  type RoutineDraft,
  type RoutineParameterDraft,
} from "../../lib/ddl/types";
import { Checkbox } from "../ui/Checkbox";
import { Select } from "../ui/Select";
import { SqlCodeViewer } from "../SqlEditor/SqlCodeViewer";
import { useI18n } from "../../i18n";

export const inputClass =
  "w-full px-3 py-2 bg-background border border-border rounded-xl text-xs font-mono text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed";
export const labelClass =
  "block text-[0.625rem] font-bold uppercase tracking-wider text-muted-foreground mb-1";
const iconButton =
  "p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30";

const MODE_LABEL: Record<RoutineParameterDraft["mode"], string> = {
  in: "IN",
  out: "OUT",
  inout: "INOUT",
  variadic: "VARIADIC",
};

interface RoutineFormProps {
  draft: RoutineDraft;
  dialect: DatabaseDialect;
  caps: RoutineCapabilities;
  schemas: string[];
  languages: string[];
  typeSuggestions: string[];
  disabled?: boolean;
  onChange: (next: RoutineDraft) => void;
}

function TypeInput({
  value,
  listId,
  disabled,
  label,
  placeholder = "integer", // i18n-ignore: SQL type name
  onChange,
}: {
  value: string;
  listId: string;
  disabled?: boolean;
  label: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="text"
      list={listId}
      value={value}
      disabled={disabled}
      spellCheck={false}
      placeholder={placeholder}
      aria-label={label}
      onChange={(event) => onChange(event.target.value)}
      className={`${inputClass} py-1.5`}
    />
  );
}

export function RoutineForm({
  draft,
  dialect,
  caps,
  schemas,
  languages,
  typeSuggestions,
  disabled,
  onChange,
}: RoutineFormProps) {
  const { t } = useI18n();
  const listId = useId();
  const isFunction = draft.kind === "function";
  const set = (patch: Partial<RoutineDraft>) => onChange({ ...draft, ...patch });
  const setParam = (position: number, patch: Partial<RoutineParameterDraft>) =>
    set({
      parameters: draft.parameters.map((param, i) => (i === position ? { ...param, ...patch } : param)),
    });
  const moveParam = (position: number, delta: number) => {
    const parameters = [...draft.parameters];
    const [param] = parameters.splice(position, 1);
    parameters.splice(position + delta, 0, param);
    set({ parameters });
  };
  const setReturns = (returns: ReturnDraft) => set({ returns });
  const languageOptions = Array.from(new Set([draft.language, ...languages].filter(Boolean)));
  const schemaOptions = Array.from(new Set([draft.schema, ...schemas].filter(Boolean)));
  const modeSource = isFunction && caps.functionParameterModes ? caps.functionParameterModes : caps.parameterModes;
  const modes = modeSource.filter(
    (mode): mode is RoutineParameterDraft["mode"] => mode !== "table",
  );
  const setReturnsSet = draft.returns.kind === "table" || draft.returns.setOf;

  return (
    <div className="space-y-4">
      <datalist id={listId}>
        {typeSuggestions.map((type) => (
          <option key={type} value={type} />
        ))}
      </datalist>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,10rem)_minmax(0,12rem)_minmax(10rem,1fr)] gap-3">
        <div>
          <label className={labelClass} htmlFor="routine-kind">
            {t("routine.form.kind")}
          </label>
          <Select
            id="routine-kind"
            value={draft.kind}
            disabled={disabled || caps.kinds.length < 2}
            aria-label={t("routine.form.kindLabel")}
            options={caps.kinds.map((kind) => ({
              value: kind,
              label: t(kind === "procedure" ? "pending.objects.procedure" : "pending.objects.function"),
            }))}
            onChange={(kind) => set({ kind })}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="routine-schema">
            {t("common.terms.schema")}
          </label>
          <Select
            id="routine-schema"
            className="font-mono"
            value={draft.schema}
            disabled={disabled}
            aria-label={t("common.terms.schema")}
            options={schemaOptions.map((schema) => ({ value: schema, label: schema }))}
            onChange={(schema) => set({ schema })}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="routine-name">
            {t("routine.form.name")}
          </label>
          <input
            id="routine-name"
            type="text"
            value={draft.name}
            disabled={disabled}
            spellCheck={false}
            placeholder={isFunction ? "function_name" : "procedure_name"}
            onChange={(event) => set({ name: event.target.value })}
            className={inputClass}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className={labelClass}>{t("routine.form.parameters")}</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => set({ parameters: [...draft.parameters, emptyParameterDraft()] })}
            className="pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background hover:bg-accent border border-border text-xs font-medium disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t("routine.form.addParameter")}</span>
          </button>
        </div>
        {draft.parameters.length === 0 ? (
          <p className="text-[0.6875rem] text-muted-foreground font-label">{t("routine.noParameters")}</p>
        ) : (
          <div className="space-y-1.5">
            {draft.parameters.map((param, position) => (
              <div key={position} className="flex items-center gap-2">
                <div className="w-28 shrink-0">
                  <Select
                    size="sm"
                    value={param.mode}
                    disabled={disabled}
                    aria-label={t("routine.form.paramMode", { number: String(position + 1) })}
                    options={modes.map((mode) => ({ value: mode, label: MODE_LABEL[mode] }))}
                    onChange={(mode) => setParam(position, { mode, default: mode === "out" ? "" : param.default })}
                  />
                </div>
                <input
                  type="text"
                  value={param.name}
                  disabled={disabled}
                  spellCheck={false}
                  placeholder={t("routine.form.namePlaceholder")}
                  aria-label={t("routine.form.paramName", { number: String(position + 1) })}
                  onChange={(event) => setParam(position, { name: event.target.value })}
                  className={`${inputClass} py-1.5 w-40 shrink-0`}
                />
                <div className="flex-1 min-w-0">
                  <TypeInput
                    value={param.dataType}
                    listId={listId}
                    disabled={disabled}
                    label={t("routine.form.paramType", { number: String(position + 1) })}
                    onChange={(dataType) => setParam(position, { dataType })}
                  />
                </div>
                <input
                  type="text"
                  value={param.default}
                  disabled={disabled || param.mode === "out"}
                  spellCheck={false}
                  placeholder={t("routine.form.defaultPlaceholder")}
                  aria-label={t("routine.form.paramDefault", { number: String(position + 1) })}
                  onChange={(event) => setParam(position, { default: event.target.value })}
                  className={`${inputClass} py-1.5 w-36 shrink-0`}
                />
                <div className="flex items-center shrink-0">
                  <button
                    type="button"
                    className={iconButton}
                    disabled={disabled || position === 0}
                    onClick={() => moveParam(position, -1)}
                    aria-label={t("routine.form.moveUp", { number: String(position + 1) })}
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className={iconButton}
                    disabled={disabled || position === draft.parameters.length - 1}
                    onClick={() => moveParam(position, 1)}
                    aria-label={t("routine.form.moveDown", { number: String(position + 1) })}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className={`${iconButton} hover:text-destructive`}
                    disabled={disabled}
                    onClick={() => set({ parameters: draft.parameters.filter((_, i) => i !== position) })}
                    aria-label={t("routine.form.removeParameter", { number: String(position + 1) })}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {isFunction && (
        <div className="space-y-1.5">
          <span className={labelClass}>{t("routine.form.returns")}</span>
          <div className="flex items-center gap-2">
            {caps.returnsTable && (
              <div className="w-32 shrink-0">
                <Select
                  size="sm"
                  value={draft.returns.kind}
                  disabled={disabled}
                  aria-label={t("routine.form.returnKind")}
                  options={[
                    { value: "type", label: t("routine.form.returnType") },
                    { value: "table", label: "TABLE (…)" }, // i18n-ignore: SQL syntax
                  ]}
                  onChange={(kind) =>
                    setReturns(
                      kind === "table"
                        ? { kind: "table", columns: [{ name: "", dataType: "" }] }
                        : { kind: "type", type: "void", setOf: false },
                    )
                  }
                />
              </div>
            )}
            {draft.returns.kind === "type" && (
              <>
                <div className="flex-1 min-w-0">
                  <TypeInput
                    value={draft.returns.type}
                    listId={listId}
                    disabled={disabled}
                    label={t("routine.form.returnTypeLabel")}
                    placeholder="void" // i18n-ignore: SQL type
                    onChange={(type) =>
                      draft.returns.kind === "type" && setReturns({ ...draft.returns, type })
                    }
                  />
                </div>
                <label className="flex items-center gap-1.5 text-xs font-mono shrink-0 cursor-pointer">
                  <Checkbox
                    checked={draft.returns.setOf}
                    aria-label={t("routine.form.returnsSet")}
                    onCheckedChange={(setOf) =>
                      draft.returns.kind === "type" && setReturns({ ...draft.returns, setOf })
                    }
                  />
                  SETOF{/* i18n-ignore: SQL keyword */}
                </label>
              </>
            )}
          </div>
          {draft.returns.kind === "table" && (
            <div className="space-y-1.5 pl-2 border-l-2 border-border">
              {draft.returns.columns.map((column, position) => (
                <div key={position} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={column.name}
                    disabled={disabled}
                    spellCheck={false}
                    placeholder={t("routine.form.columnPlaceholder")}
                    aria-label={t("routine.form.resultName", { number: String(position + 1) })}
                    onChange={(event) =>
                      draft.returns.kind === "table" &&
                      setReturns({
                        kind: "table",
                        columns: draft.returns.columns.map((c, i) =>
                          i === position ? { ...c, name: event.target.value } : c,
                        ),
                      })
                    }
                    className={`${inputClass} py-1.5 w-48 shrink-0`}
                  />
                  <div className="flex-1 min-w-0">
                    <TypeInput
                      value={column.dataType}
                      listId={listId}
                      disabled={disabled}
                      label={t("routine.form.resultType", { number: String(position + 1) })}
                      onChange={(dataType) =>
                        draft.returns.kind === "table" &&
                        setReturns({
                          kind: "table",
                          columns: draft.returns.columns.map((c, i) =>
                            i === position ? { ...c, dataType } : c,
                          ),
                        })
                      }
                    />
                  </div>
                  <button
                    type="button"
                    className={`${iconButton} hover:text-destructive`}
                    disabled={disabled || (draft.returns.kind === "table" && draft.returns.columns.length === 1)}
                    onClick={() =>
                      draft.returns.kind === "table" &&
                      setReturns({
                        kind: "table",
                        columns: draft.returns.columns.filter((_, i) => i !== position),
                      })
                    }
                    aria-label={t("routine.form.removeResult", { number: String(position + 1) })}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  draft.returns.kind === "table" &&
                  setReturns({
                    kind: "table",
                    columns: [...draft.returns.columns, { name: "", dataType: "" }],
                  })
                }
                className="pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-dashed border-border text-muted-foreground hover:text-foreground text-xs disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t("routine.form.addColumn")}</span>
              </button>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(max(9rem,calc(25%-0.75rem)),1fr))] gap-3">
        <div>
          <label className={labelClass} htmlFor="routine-language">
            {t("routine.form.language")}
          </label>
          <Select
            id="routine-language"
            className="font-mono"
            value={draft.language}
            disabled={disabled}
            aria-label={t("routine.form.language")}
            options={languageOptions.map((language) => ({ value: language, label: language }))}
            onChange={(language) => set({ language })}
          />
        </div>
        {isFunction && caps.volatilities.length > 0 && (
          <div>
            <label className={labelClass} htmlFor="routine-volatility">
              {t("routine.form.volatility")}
            </label>
            <Select
              id="routine-volatility"
              value={draft.volatility}
              disabled={disabled}
              aria-label={t("routine.form.volatility")}
              options={caps.volatilities.map((v) => ({ value: v, label: v.toUpperCase() }))}
              onChange={(volatility) => set({ volatility })}
            />
          </div>
        )}
        {isFunction && caps.parallelModes.length > 0 && (
          <div>
            <label className={labelClass} htmlFor="routine-parallel">
              {t("routine.form.parallel")}
            </label>
            <Select
              id="routine-parallel"
              value={draft.parallel || "unsafe"}
              disabled={disabled}
              aria-label={t("routine.form.parallelSafety")}
              options={caps.parallelModes.map((mode) => ({ value: mode, label: mode.toUpperCase() }))}
              onChange={(parallel) => set({ parallel })}
            />
          </div>
        )}
        {isFunction && caps.costAndRows && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelClass} htmlFor="routine-cost">
                {t("routine.form.cost")}
              </label>
              <input
                id="routine-cost"
                type="number"
                min={0}
                value={draft.cost}
                disabled={disabled}
                placeholder="100"
                onChange={(event) => set({ cost: event.target.value })}
                className={`${inputClass} py-1.5`}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="routine-rows">
                {t("common.terms.rows")}
              </label>
              <input
                id="routine-rows"
                type="number"
                min={0}
                value={draft.rows}
                disabled={disabled || !setReturnsSet}
                placeholder="1000"
                onChange={(event) => set({ rows: event.target.value })}
                className={`${inputClass} py-1.5`}
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {isFunction && caps.deterministic && (
          <label className="flex items-center gap-1.5 text-xs font-mono cursor-pointer">
            <Checkbox
              checked={draft.volatility === "immutable"}
              aria-label={t("routine.form.deterministic")}
              onCheckedChange={(deterministic) => set({ volatility: deterministic ? "immutable" : "volatile" })}
            />
            DETERMINISTIC{/* i18n-ignore: SQL keyword */}
            <span className="text-[0.625rem] text-muted-foreground font-sans">{t("routine.form.deterministicHint")}</span>
          </label>
        )}
        {isFunction && caps.dataAccessModes && caps.dataAccessModes.length > 0 && (
          <label className="flex items-center gap-1.5 text-xs font-label">
            <span className="text-[0.625rem] font-label font-bold uppercase tracking-wider text-muted-foreground">{t("routine.form.dataAccess")}</span>
            <Select
              value={draft.dataAccess ?? caps.dataAccessModes[0]}
              aria-label={t("routine.form.dataAccess")}
              className="font-mono"
              options={caps.dataAccessModes.map((mode) => ({ value: mode, label: mode }))}
              onChange={(dataAccess) =>
                set({ dataAccess: dataAccess as NonNullable<RoutineDraft["dataAccess"]> })
              }
            />
          </label>
        )}
        {isFunction && caps.strict && (
          <label className="flex items-center gap-1.5 text-xs font-mono cursor-pointer">
            <Checkbox checked={draft.strict} aria-label={t("routine.form.strict")} onCheckedChange={(strict) => set({ strict })} />
            STRICT{/* i18n-ignore: SQL keyword */}
            <span className="text-[0.625rem] text-muted-foreground font-sans">{t("routine.form.strictHint")}</span>
          </label>
        )}
        {caps.securityDefiner && (
          <label className="flex items-center gap-1.5 text-xs font-mono cursor-pointer">
            <Checkbox
              checked={draft.securityDefiner}
              aria-label={t("routine.form.securityDefiner")}
              onCheckedChange={(securityDefiner) => set({ securityDefiner })}
            />
            SECURITY DEFINER{/* i18n-ignore: SQL keyword */}
            <span className="text-[0.625rem] text-muted-foreground font-sans">{t("routine.form.securityDefinerHint")}</span>
          </label>
        )}
        {isFunction && caps.leakproof && (
          <label className="flex items-center gap-1.5 text-xs font-mono cursor-pointer">
            <Checkbox
              checked={draft.leakproof}
              aria-label={t("routine.form.leakproof")}
              onCheckedChange={(leakproof) => set({ leakproof })}
            />
            LEAKPROOF{/* i18n-ignore: SQL keyword */}
            <span className="text-[0.625rem] text-muted-foreground font-sans">{t("routine.form.leakproofHint")}</span>
          </label>
        )}
      </div>

      <div>
        <label className={labelClass} htmlFor="routine-comment">
          {t("routine.form.comment")}
        </label>
        <input
          id="routine-comment"
          type="text"
          value={draft.comment}
          disabled={disabled}
          placeholder={t("routine.form.commentPlaceholder")}
          onChange={(event) => set({ comment: event.target.value })}
          className={`${inputClass} placeholder:font-label`}
        />
      </div>

      <div>
        <span className={labelClass}>{t("routine.form.body")}</span>
        <div className="rounded-xl border border-border bg-card overflow-hidden min-h-[16rem] [&_.cm-editor]:min-h-[16rem]">
          <SqlCodeViewer
            value={draft.body}
            dialect={dialect}
            aria-label={t("routine.form.bodyLabel")}
            onChange={disabled ? undefined : (body) => set({ body })}
          />
        </div>
      </div>
    </div>
  );
}
