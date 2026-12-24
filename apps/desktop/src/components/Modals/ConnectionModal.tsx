import React, { useEffect, useMemo, useState } from "react";
import { OverlayPresence } from "../ui/OverlayPresence";
import { Modal, ModalPanel } from "../ui/Modal";
import {
  ConnectionFolder,
  ConnectionProfile,
  Environment,
  SaveConnectionInput,
  SshAuthMethod,
  SslMode,
} from "../../types";
import { engineMeta, SUPPORTED_ENGINES } from "@db/database";
import { ShieldCheck, X, AlertCircle, AlertTriangle, FolderOpen } from "lucide-react";
import { Select, SelectOption } from "../ui/Select";
import { Switch } from "../ui/Switch";
import { EngineLogo } from "../icons/EngineLogo";
import {
  defaultSslForHost,
  warnInsecureConnection,
} from "../../lib/connectionSecurity";
import {
  connectionFormErrors,
  connectionFormFromProfile,
  connectionFormToInput,
  connectionModalCopy,
  applyDialectDefaults,
  defaultConnectionForm,
  endpointIssueField,
  firstTabWithErrors,
  credentialsRequired,
  passwordRequiredFor,
  visibleConnectionFields,
  type ConnectionFormField,
  type ConnectionFormValues,
  type ConnectionModalTab,
} from "../../lib/connectionForm";
import {
  applyParsedConnection,
  parseConnectionString,
  type ConnectionNotice,
} from "../../lib/connectionString";
import { currentPlatform } from "../../lib/commands/shortcutLabel";
import { secretStoreName } from "../../lib/platformCopy";
import { invokeErrorMessage } from "../../lib/invokeError";
import { localizeInvokeError } from "../../lib/rustMessages";
import { useI18n, type T } from "../../i18n";

interface ConnectionModalProps {
  isOpen: boolean;
  editingProfile?: ConnectionProfile | null;
  folders: ConnectionFolder[];
  defaultFolderId?: string | null;
  keychainEnabled: boolean;
  onClose: () => void;
  onSave: (input: SaveConnectionInput) => Promise<void>;
  onTest: (
    input: SaveConnectionInput,
  ) => Promise<{ ok: boolean; message: string }>;
  onEnableKeychain: () => Promise<void>;
  onPickPrivateKey: () => Promise<string | null>;
}

const environmentOptions = (t: T): SelectOption<Environment>[] => [
  { value: "development", label: t("connection.environments.development"), dotClassName: "bg-blue-400" },
  { value: "staging", label: t("connection.environments.staging"), dotClassName: "bg-amber-400" },
  { value: "production", label: t("connection.environments.production"), dotClassName: "bg-emerald-400" },
];

const sslOptions = (t: T): SelectOption<SslMode>[] => [
  { value: "disabled", label: t("connection.ssl.modes.disabled") },
  { value: "require", label: t("connection.ssl.modes.require") },
  { value: "enabled", label: t("connection.ssl.modes.enabled") },
];

const sshModeOptions = (t: T): SelectOption<"off" | "on">[] => [
  { value: "off", label: t("connection.ssh.off") },
  { value: "on", label: t("connection.ssh.on") },
];

const sshAuthOptions = (t: T): SelectOption<SshAuthMethod>[] => [
  { value: "password", label: t("connection.ssh.methods.password") },
  { value: "privateKey", label: t("connection.ssh.methods.privateKey") },
];

type MessageKey = Parameters<T>[0];

const PARAM_LABEL_KEYS: Record<string, MessageKey> = {
  srv: "connection.params.srv",
  authSource: "connection.params.authSource",
  authMechanism: "connection.params.authMechanism",
  replicaSet: "connection.params.replicaSet",
  directConnection: "connection.params.directConnection",
  readPreference: "connection.params.readPreference",
  hosts: "connection.params.hosts",
};

const PARAM_OPTION_KEYS: Record<string, MessageKey> = {
  "": "connection.paramOptions.default",
  primary: "connection.paramOptions.primary",
  primaryPreferred: "connection.paramOptions.primaryPreferred",
  secondary: "connection.paramOptions.secondary",
  secondaryPreferred: "connection.paramOptions.secondaryPreferred",
  nearest: "connection.paramOptions.nearest",
};

const paramLabel = (key: string, fallback: string, t: T): string => {
  const messageKey = PARAM_LABEL_KEYS[key];
  return messageKey ? t(messageKey) : fallback;
};

const paramOptions = (options: SelectOption<string>[], t: T): SelectOption<string>[] =>
  options.map((option) => {
    const messageKey = PARAM_OPTION_KEYS[option.value];
    return messageKey ? { ...option, label: t(messageKey) } : option;
  });

const fieldClass =
  "font-mono placeholder:font-label h-9 w-full px-3 bg-background border border-border rounded-xl text-foreground focus:outline-none focus:border-primary";

function RequiredMark() {
  return <span className="text-destructive"> *</span>;
}

function formFromOpenState(
  profile: ConnectionProfile | null | undefined,
  defaultFolderId?: string | null,
): ConnectionFormValues {
  if (profile) return connectionFormFromProfile(profile);
  const form = defaultConnectionForm();
  return defaultFolderId ? { ...form, folderId: defaultFolderId } : form;
}

const ConnectionModalBody: React.FC<ConnectionModalProps> = ({
  isOpen,
  editingProfile,
  folders,
  defaultFolderId,
  keychainEnabled,
  onClose,
  onSave,
  onTest,
  onEnableKeychain,
  onPickPrivateKey,
}) => {
  const { t } = useI18n();
  const isEdit = Boolean(editingProfile);
  const copy = connectionModalCopy(isEdit, t);
  const secretStore = secretStoreName(currentPlatform(), t);
  const [form, setForm] = useState<ConnectionFormValues>(defaultConnectionForm);
  const [connectionString, setConnectionString] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [ignoredOptions, setIgnoredOptions] = useState<string[]>([]);
  const [notices, setNotices] = useState<ConnectionNotice[]>([]);
  const [tab, setTab] = useState<ConnectionModalTab>("connection");
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [testOk, setTestOk] = useState<boolean | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [touched, setTouched] = useState<
    Partial<Record<ConnectionFormField, boolean>>
  >({});
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setForm(formFromOpenState(editingProfile, defaultFolderId));
    setConnectionString("");
    setParseError(null);
    setIgnoredOptions([]);
    setNotices([]);
    setTab("connection");
    setTouched({});
    setAttempted(false);
    setTestOk(null);
    setTestResult(null);
    setIsTesting(false);
    setIsSaving(false);
  }, [isOpen, editingProfile, defaultFolderId]);

  const errors = useMemo(
    () =>
      connectionFormErrors(
        form,
        {
          passwordRequired: !isEdit,
          keychainEnabled,
        },
        t,
      ),
    [form, isEdit, keychainEnabled, t],
  );
  const isValid = Object.keys(errors).length === 0;
  const meta = engineMeta(form.dialect);
  const credentials = credentialsRequired(form.dialect);
  const showPort = visibleConnectionFields(meta, form).includes("port");
  const patchParam = (key: string, value: string) =>
    setForm((current) => ({
      ...current,
      params: { ...current.params, [key]: value },
    }));
  const sslWarning = warnInsecureConnection(
    form.host,
    form.sslMode,
    form.environment,
    t,
  );
  const endpointField = endpointIssueField(form);
  const showError = (field: ConnectionFormField) =>
    (touched[field] || attempted || field === endpointField) && errors[field];
  const markTouched = (field: ConnectionFormField) =>
    setTouched((current) => ({ ...current, [field]: true }));
  const patchForm = (patch: Partial<ConnectionFormValues>) =>
    setForm((current) => ({ ...current, ...patch }));

  const handleConnectionStringChange = (raw: string) => {
    setConnectionString(raw);
    const result = parseConnectionString(raw, t);
    if (!result.ok) {
      setParseError(result.error);
      setIgnoredOptions([]);
      setNotices([]);
      return;
    }
    if (result.empty) {
      setParseError(null);
      setIgnoredOptions([]);
      setNotices([]);
      return;
    }
    setParseError(null);
    setIgnoredOptions(result.ignoredOptions ?? []);
    setNotices(result.notices ?? []);
    setForm((current) => applyParsedConnection(current, result.value));
  };

  if (!isOpen) return null;

  const input = (): SaveConnectionInput =>
    connectionFormToInput(form, editingProfile?.id);

  const revealInvalidTab = () => {
    const next = firstTabWithErrors(errors);
    if (next) setTab(next);
  };

  const handleTestConnection = async () => {
    setAttempted(true);
    if (!isValid) {
      revealInvalidTab();
      return;
    }
    setIsTesting(true);
    setTestResult(null);
    setTestOk(null);
    try {
      const res = await onTest(input());
      setTestOk(res.ok);
      setTestResult(localizeInvokeError(res.message, t));
    } catch (e: unknown) {
      setTestOk(false);
      setTestResult(invokeErrorMessage(e, t("connection.actions.testFailed"), t));
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (!isValid) {
      revealInvalidTab();
      return;
    }
    setIsSaving(true);
    try {
      await onSave(input());
      onClose();
    } catch (err: unknown) {
      setTestOk(false);
      setTestResult(invokeErrorMessage(err, t("connection.actions.saveFailed"), t));
    } finally {
      setIsSaving(false);
    }
  };

  const tabClass = (id: ConnectionModalTab) =>
    `flex-1 py-2.5 px-4 font-semibold border-b-2 transition-colors ${
      tab === id
        ? "border-primary text-primary"
        : "border-transparent text-muted-foreground hover:text-foreground"
    }`;

  const fieldErrorClass = (field: ConnectionFormField) =>
    `${fieldClass} ${showError(field) ? "border-destructive focus:border-destructive" : ""}`;

  return (
    <Modal className="connection-modal  font-sans select-none text-foreground">
      <ModalPanel className="w-full max-w-xl bg-popover border border-border rounded-2xl shadow-2xl flex flex-col text-popover-foreground max-h-[90vh]">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-background/60 rounded-t-2xl">
          <div className="flex items-center gap-2.5 font-label">
            <span className="text-sm font-bold text-foreground">
              {copy.title}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex w-full border-b border-border bg-background font-label text-xs">
          <button
            type="button"
            onClick={() => setTab("connection")}
            className={tabClass("connection")}
          >
            {t("common.terms.connection")}
          </button>
          <button
            type="button"
            onClick={() => setTab("security")}
            className={tabClass("security")}
          >
            {t("connection.tabs.security")}
          </button>
        </div>

        <form
          onSubmit={handleSave}
          className="flex flex-col min-h-0 font-label text-xs"
          noValidate
        >
          <div className="p-5 space-y-4 overflow-y-auto max-h-[min(70vh,32rem)]">
            {tab === "connection" && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                    {t("connection.string.label")}
                  </label>
                  <textarea
                    value={connectionString}
                    onChange={(e) => handleConnectionStringChange(e.target.value)}
                    placeholder={t("connection.string.placeholder")}
                    rows={3}
                    aria-invalid={Boolean(parseError)}
                    className={`min-h-18 w-full px-3 py-2 bg-background border rounded-xl text-foreground font-mono placeholder:font-label text-xs resize-y focus:outline-none ${
                      parseError
                        ? "border-destructive focus:border-destructive"
                        : "border-border focus:border-primary"
                    }`}
                  />
                  {parseError && (
                    <p className="field-message text-[0.625rem] text-destructive">{parseError}</p>
                  )}
                  {!parseError && ignoredOptions.length > 0 && (
                    <p className="field-message text-[0.625rem] text-muted-foreground">
                      {t("connection.string.ignoredOptions", { options: ignoredOptions.join(", ") })}
                    </p>
                  )}
                  {!parseError &&
                    notices.map((notice) => (
                      <p key={notice} className="field-message text-[0.625rem] text-muted-foreground">
                        {t(`connection.string.${notice}`)}
                      </p>
                    ))}
                </div>

                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-border" />
                  <span className="text-[0.625rem] font-bold uppercase text-muted-foreground shrink-0">
                    {t("connection.string.orManual")}
                  </span>
                  <div className="h-px flex-1 bg-border" />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                    {t("connection.engine")}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {SUPPORTED_ENGINES.map((d) => {
                      const selected = form.dialect === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          aria-pressed={selected}
                          aria-label={d.label}
                          title={d.label}
                          onClick={() => {
                            if (!selected) setNotices([]);
                            setForm((current) => applyDialectDefaults(current, d.id));
                          }}
                          className={`p-2.5 rounded-xl border font-bold flex items-center justify-center gap-2 ${
                            selected
                              ? "bg-primary/20 border-primary text-primary"
                              : "bg-background border-border text-foreground"
                          }`}
                        >
                          <EngineLogo dialect={d.id} className="w-5 h-5" />
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                    {t("connection.name")}
                    <RequiredMark />
                  </label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => {
                      patchForm({ name: e.target.value });
                      markTouched("name");
                    }}
                    onBlur={() => markTouched("name")}
                    aria-invalid={Boolean(showError("name"))}
                    className={fieldErrorClass("name")}
                  />
                  {showError("name") && (
                    <p className="text-[0.625rem] text-destructive">{errors.name}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                    {t("connection.folder")}
                  </label>
                  <Select
                    value={form.folderId}
                    options={[
                      { value: "", label: t("connection.ungrouped") },
                      ...folders.map((folder) => ({
                        value: folder.id,
                        label: folder.name,
                      })),
                    ]}
                    onChange={(folderId) => patchForm({ folderId })}
                    placement="bottom"
                    className={form.folderId ? "font-mono" : undefined}
                    aria-label={t("connection.folder")}
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className={`${showPort ? "col-span-2" : "col-span-3"} space-y-1.5`}>
                    <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                      {t("connection.host")}
                      <RequiredMark />
                    </label>
                    <input
                      type="text"
                      value={form.host}
                      onChange={(e) => {
                        const next = e.target.value;
                        patchForm({
                          host: next,
                          sslMode: defaultSslForHost(next),
                        });
                        markTouched("host");
                      }}
                      onBlur={() => markTouched("host")}
                      aria-invalid={Boolean(showError("host"))}
                      className={fieldErrorClass("host")}
                    />
                    {showError("host") && (
                      <p className="text-[0.625rem] text-destructive">{errors.host}</p>
                    )}
                  </div>
                  {showPort && (
                    <div className="space-y-1.5">
                      <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                        {t("connection.port")}
                        <RequiredMark />
                      </label>
                      <input
                        type="number"
                        value={Number.isFinite(form.port) ? form.port : ""}
                        onChange={(e) => {
                          patchForm({
                            port:
                              e.target.value === ""
                                ? Number.NaN
                                : Number(e.target.value),
                          });
                          markTouched("port");
                        }}
                        onBlur={() => markTouched("port")}
                        aria-invalid={Boolean(showError("port"))}
                        className={fieldErrorClass("port")}
                      />
                      {showError("port") && (
                        <p className="text-[0.625rem] text-destructive">{errors.port}</p>
                      )}
                    </div>
                  )}
                </div>

                {meta?.hostSuffixes && (
                  <p className="text-[0.625rem] text-muted-foreground">{t("connection.hostHint")}</p>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                      {t("connection.databaseName")}
                      {meta?.databaseOptional ? (
                        <span className="ml-1 font-normal normal-case tracking-normal text-muted-foreground">
                          {t("connection.databaseOptional")}
                        </span>
                      ) : (
                        <RequiredMark />
                      )}
                    </label>
                    <input
                      type="text"
                      value={form.databaseName}
                      onChange={(e) => {
                        patchForm({ databaseName: e.target.value });
                        markTouched("databaseName");
                      }}
                      onBlur={() => markTouched("databaseName")}
                      aria-invalid={Boolean(showError("databaseName"))}
                      className={fieldErrorClass("databaseName")}
                    />
                    {showError("databaseName") && (
                      <p className="text-[0.625rem] text-destructive">
                        {errors.databaseName}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                      {t("connection.username")}
                      {credentials && <RequiredMark />}
                    </label>
                    <input
                      type="text"
                      value={form.username}
                      onChange={(e) => {
                        patchForm({ username: e.target.value });
                        markTouched("username");
                      }}
                      onBlur={() => markTouched("username")}
                      aria-invalid={Boolean(showError("username"))}
                      className={fieldErrorClass("username")}
                    />
                    {showError("username") && (
                      <p className="text-[0.625rem] text-destructive">
                        {errors.username}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                    {t("connection.password")}
                    {passwordRequiredFor(form.dialect, form.username) && !isEdit && <RequiredMark />}
                  </label>
                  <input
                    type="password"
                    value={form.password}
                    placeholder={copy.passwordHint}
                    onChange={(e) => {
                      patchForm({ password: e.target.value });
                      markTouched("password");
                    }}
                    onBlur={() => markTouched("password")}
                    aria-invalid={Boolean(showError("password"))}
                    className={fieldErrorClass("password")}
                  />
                  {showError("password") && (
                    <p className="text-[0.625rem] text-destructive">
                      {errors.password}
                    </p>
                  )}
                  {isEdit && copy.passwordHint && !showError("password") && (
                    <p className="text-[0.625rem] text-muted-foreground">
                      {copy.passwordHint}
                    </p>
                  )}
                </div>

                {meta && meta.connectionParams.length > 0 && (
                  <div className="space-y-3">
                    {meta.connectionParams.map((spec) => {
                      const value = form.params[spec.key] ?? "";
                      const label = (
                        <label
                          htmlFor={`param-${spec.key}`}
                          className="text-[0.625rem] font-bold uppercase text-muted-foreground"
                        >
                          {paramLabel(spec.key, spec.label, t)}
                        </label>
                      );
                      if (spec.kind === "boolean") {
                        return (
                          <div
                            key={spec.key}
                            className="flex items-center justify-between gap-3"
                          >
                            {label}
                            <Switch
                              id={`param-${spec.key}`}
                              checked={value === "true"}
                              onCheckedChange={(checked) =>
                                patchParam(spec.key, checked ? "true" : "false")
                              }
                            />
                          </div>
                        );
                      }
                      return (
                        <div key={spec.key} className="space-y-1.5">
                          {label}
                          {spec.kind === "select" ? (
                            <Select
                              id={`param-${spec.key}`}
                              value={value || spec.options?.[0]?.value || ""}
                              options={paramOptions(spec.options ?? [], t)}
                              onChange={(next) => patchParam(spec.key, next)}
                              placement="top"
                              aria-label={paramLabel(spec.key, spec.label, t)}
                            />
                          ) : (
                            <input
                              id={`param-${spec.key}`}
                              type="text"
                              value={value}
                              placeholder={spec.placeholder}
                              onChange={(e) => patchParam(spec.key, e.target.value)}
                              className={fieldClass}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                      {t("connection.environment")}
                    </label>
                    <Select
                      value={form.environment}
                      options={environmentOptions(t)}
                      onChange={(environment) => patchForm({ environment })}
                      placement="top"
                      aria-label={t("connection.environment")}
                    />
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                      {t("connection.poolSize")}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={32}
                      value={Number.isFinite(form.poolSize) ? form.poolSize : ""}
                      onChange={(e) => {
                        patchForm({
                          poolSize:
                            e.target.value === ""
                              ? Number.NaN
                              : Number(e.target.value),
                        });
                        markTouched("poolSize");
                      }}
                      onBlur={() => markTouched("poolSize")}
                      aria-invalid={Boolean(showError("poolSize"))}
                      className={fieldErrorClass("poolSize")}
                    />
                    {showError("poolSize") && (
                      <p className="text-[0.625rem] text-destructive">
                        {errors.poolSize}
                      </p>
                    )}
                    {meta?.extraConnections !== undefined && !errors.poolSize && (
                      <p className="text-[0.625rem] text-muted-foreground">
                        {t("connection.poolTotal", {
                          total: String(form.poolSize + meta.extraConnections),
                          extra: String(meta.extraConnections),
                        })}
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}

            {tab === "security" && (
              <>
                <div className="space-y-1.5">
                  <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                    {t("common.terms.sslMode")}
                  </label>
                  <Select
                    value={form.sslMode}
                    options={sslOptions(t)}
                    onChange={(sslMode) => patchForm({ sslMode })}
                    aria-label={t("common.terms.sslMode")}
                  />
                  <p className="text-[0.625rem] text-muted-foreground">
                    {t("connection.ssl.help")}
                  </p>
                </div>

                {sslWarning && (
                  <div className="p-2.5 rounded-xl border text-xs flex items-center gap-2 bg-amber-500/10 border-amber-500/30 text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{sslWarning}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                    {t("connection.ssh.tunnel")}
                  </label>
                  <Select
                    value={form.sshEnabled ? "on" : "off"}
                    options={sshModeOptions(t)}
                    onChange={(mode) => patchForm({ sshEnabled: mode === "on" })}
                    aria-label={t("connection.ssh.tunnel")}
                  />
                </div>

                {form.sshEnabled && (
                  <>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="col-span-2 space-y-1.5">
                        <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                          {t("connection.ssh.server")}
                          <RequiredMark />
                        </label>
                        <input
                          type="text"
                          value={form.sshHost}
                          onChange={(e) => {
                            patchForm({ sshHost: e.target.value });
                            markTouched("sshHost");
                          }}
                          onBlur={() => markTouched("sshHost")}
                          aria-invalid={Boolean(showError("sshHost"))}
                          className={fieldErrorClass("sshHost")}
                        />
                        {showError("sshHost") && (
                          <p className="text-[0.625rem] text-destructive">
                            {errors.sshHost}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                          {t("connection.port")}
                          <RequiredMark />
                        </label>
                        <input
                          type="number"
                          value={Number.isFinite(form.sshPort) ? form.sshPort : ""}
                          onChange={(e) => {
                            patchForm({
                              sshPort:
                                e.target.value === ""
                                  ? Number.NaN
                                  : Number(e.target.value),
                            });
                            markTouched("sshPort");
                          }}
                          onBlur={() => markTouched("sshPort")}
                          aria-invalid={Boolean(showError("sshPort"))}
                          className={fieldErrorClass("sshPort")}
                        />
                        {showError("sshPort") && (
                          <p className="text-[0.625rem] text-destructive">
                            {errors.sshPort}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                        {t("connection.username")}
                        <RequiredMark />
                      </label>
                      <input
                        type="text"
                        value={form.sshUser}
                        onChange={(e) => {
                          patchForm({ sshUser: e.target.value });
                          markTouched("sshUser");
                        }}
                        onBlur={() => markTouched("sshUser")}
                        aria-invalid={Boolean(showError("sshUser"))}
                        className={fieldErrorClass("sshUser")}
                      />
                      {showError("sshUser") && (
                        <p className="text-[0.625rem] text-destructive">
                          {errors.sshUser}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                        {t("connection.ssh.authentication")}
                      </label>
                      <Select
                        value={form.sshAuth}
                        options={sshAuthOptions(t)}
                        onChange={(sshAuth) => patchForm({ sshAuth })}
                        aria-label={t("connection.ssh.authenticationAria")}
                      />
                    </div>

                    {form.sshAuth === "password" ? (
                      <div className="space-y-1.5">
                        <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                          {t("connection.ssh.password")}
                          {!isEdit && <RequiredMark />}
                        </label>
                        <input
                          type="password"
                          value={form.sshPassword}
                          placeholder={
                            isEdit
                              ? t("lib.connection.modal.passwordHint")
                              : undefined
                          }
                          onChange={(e) => {
                            patchForm({ sshPassword: e.target.value });
                            markTouched("sshPassword");
                          }}
                          onBlur={() => markTouched("sshPassword")}
                          aria-invalid={Boolean(showError("sshPassword"))}
                          className={fieldErrorClass("sshPassword")}
                        />
                        {showError("sshPassword") && (
                          <p className="text-[0.625rem] text-destructive">
                            {errors.sshPassword}
                          </p>
                        )}
                        {!keychainEnabled && (
                          <div className="p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 bg-amber-500/10 border-amber-500/30 text-amber-200">
                            <span>
                              {t("connection.ssh.needsStore", { store: secretStore })}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void onEnableKeychain();
                              }}
                              className="px-2 py-1 rounded-lg bg-primary text-primary-foreground font-bold shrink-0"
                            >
                              {t("connection.ssh.enableStore", { store: secretStore })}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="space-y-1.5">
                          <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                            {t("connection.ssh.privateKey")}
                            <RequiredMark />
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={form.sshKeyPath}
                              onChange={(e) => {
                                patchForm({ sshKeyPath: e.target.value });
                                markTouched("sshKeyPath");
                              }}
                              onBlur={() => markTouched("sshKeyPath")}
                              aria-invalid={Boolean(showError("sshKeyPath"))}
                              className={fieldErrorClass("sshKeyPath")}
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const path = await onPickPrivateKey();
                                if (path) {
                                  patchForm({ sshKeyPath: path });
                                  markTouched("sshKeyPath");
                                }
                              }}
                              className="pressable h-9 px-3 rounded-xl bg-muted hover:bg-accent text-foreground font-bold border border-border shrink-0 inline-flex items-center gap-1.5"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                              {t("connection.ssh.import")}
                            </button>
                          </div>
                          {showError("sshKeyPath") && (
                            <p className="text-[0.625rem] text-destructive">
                              {errors.sshKeyPath}
                            </p>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[0.625rem] font-bold uppercase text-muted-foreground">
                            {t("connection.ssh.passphrase")}
                          </label>
                          <input
                            type="password"
                            value={form.sshPassphrase}
                            placeholder={
                              isEdit
                                ? t("connection.ssh.keepPassphrase")
                                : undefined
                            }
                            onChange={(e) => {
                              patchForm({ sshPassphrase: e.target.value });
                              markTouched("sshPassphrase");
                            }}
                            onBlur={() => markTouched("sshPassphrase")}
                            className={fieldClass}
                          />
                        </div>
                      </>
                    )}
                  </>
                )}
              </>
            )}

            {testResult && (
              <div
                className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                  testOk
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    : "bg-destructive/10 border-destructive/30 text-destructive"
                }`}
              >
                {testOk ? (
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{testResult}</span>
              </div>
            )}
          </div>

          <div className="px-5 py-4 border-t border-border flex items-center justify-between">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={isTesting || !isValid}
              title={!isValid ? t("connection.actions.fillRequired") : undefined}
              className="pressable px-3 py-2 rounded-xl bg-muted hover:bg-accent text-foreground font-bold border border-border transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isTesting ? t("connection.actions.testing") : t("connection.actions.test")}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="pressable px-3 py-2 rounded-xl hover:bg-accent text-muted-foreground hover:text-foreground font-bold transition-colors"
              >
                {t("common.actions.cancel")}
              </button>
              <button
                type="submit"
                disabled={isSaving || !isValid}
                title={!isValid ? t("connection.actions.fillRequired") : undefined}
                className="pressable px-4 py-2 rounded-xl bg-primary hover:opacity-90 text-primary-foreground font-bold shadow-md transition-colors disabled:opacity-40 disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none disabled:cursor-not-allowed"
              >
                {isSaving ? copy.submitting : copy.submit}
              </button>
            </div>
          </div>
        </form>
      </ModalPanel>
    </Modal>
  );
};

export const ConnectionModal: React.FC<ConnectionModalProps> = (props) => (
  <OverlayPresence isOpen={props.isOpen}>
    <ConnectionModalBody {...props} />
  </OverlayPresence>
);
