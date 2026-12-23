import React from "react";
import { OverlayPresence } from "../ui/OverlayPresence";
import { Modal, ModalPanel } from "../ui/Modal";
import { Settings, X, AlertTriangle } from "lucide-react";
import { currentPlatform } from "../../lib/commands/shortcutLabel";
import { LOCALE_LABELS, SUPPORTED_LOCALES, type Locale } from "@db/i18n";
import { useI18n, type T } from "../../i18n";
import { useLocalePreference } from "../../lib/localePreference";
import { Switch } from "../ui/Switch";
import { Select, type SelectOption } from "../ui/Select";
import type { MotionPreference } from "../../lib/motionPreference";
import {
  canRestartToUpdate,
  downloadPercent,
  type AppUpdateStatus,
} from "../../lib/appUpdate";

interface SettingsModalProps {
  isOpen: boolean;
  keychainEnabled: boolean;
  keychainAvailable: boolean | null;
  appVersion: string;
  updateStatus: AppUpdateStatus;
  motionPreference: MotionPreference;
  onChangeMotionPreference: (pref: MotionPreference) => void;
  onClose: () => void;
  onToggleKeychain: (enabled: boolean) => Promise<void> | void;
  onCheckForUpdates: () => Promise<void> | void;
  onRestartToUpdate: () => Promise<void> | void;
}

const LANGUAGE_OPTIONS: SelectOption<Locale>[] = SUPPORTED_LOCALES.map((value) => ({
  value,
  label: LOCALE_LABELS[value],
}));

function updateStatusCopy(status: AppUpdateStatus, t: T): string {
  switch (status.phase) {
    case "idle":
      return t("settings.updates.idle");
    case "checking":
      return t("settings.updates.checking");
    case "upToDate":
      return t("settings.updates.upToDate");
    case "available":
      return t("settings.updates.available", { version: status.version });
    case "ready":
      return t("settings.updates.ready", { version: status.version });
    case "downloading": {
      const percent = downloadPercent(status.received, status.total);
      return percent == null
        ? t("settings.updates.downloading")
        : t("settings.updates.downloadingPercent", { percent: String(percent) });
    }
    case "installing":
      return t("settings.updates.installing");
    case "error":
      return t("settings.updates.failure", {
        reason: t(
          status.stage === "check"
            ? "settings.updates.checkFailed"
            : status.stage === "download"
              ? "settings.updates.downloadFailed"
              : "settings.updates.installFailed",
        ),
        message: status.message,
      });
  }
}

const SettingsModalBody: React.FC<SettingsModalProps> = ({
  isOpen,
  keychainEnabled,
  keychainAvailable,
  appVersion,
  updateStatus,
  motionPreference,
  onChangeMotionPreference,
  onClose,
  onToggleKeychain,
  onCheckForUpdates,
  onRestartToUpdate,
}) => {
  const { t } = useI18n();
  const [locale, setLocale] = useLocalePreference();
  if (!isOpen) return null;

  const platform = currentPlatform();
  const shortStore = t(`settings.keychain.stores.${platform}.short`);
  const longStore = t(`settings.keychain.stores.${platform}.long`);
  const storeLabel = shortStore.charAt(0).toUpperCase() + shortStore.slice(1);
  const motionOptions: SelectOption<MotionPreference>[] = [
    { value: "on", label: t("settings.state.on") },
    { value: "system", label: t("settings.motion.system") },
    { value: "reduced", label: t("settings.motion.reduced") },
  ];
  // An enabled toggle stays usable so the user can turn it off when the keyring disappears.
  const toggleDisabled = keychainAvailable !== true && !keychainEnabled;

  const checking = updateStatus.phase === "checking";
  const busy =
    checking ||
    updateStatus.phase === "available" ||
    updateStatus.phase === "downloading" ||
    updateStatus.phase === "ready" ||
    updateStatus.phase === "installing";
  const canRestart = canRestartToUpdate(updateStatus);

  return (
    <Modal className="font-sans select-none text-foreground">
      <ModalPanel className="w-full max-w-lg bg-popover border border-border rounded-2xl shadow-2xl flex flex-col text-popover-foreground">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-background/60 rounded-t-2xl">
          <div className="flex items-center gap-2.5 font-label">
            <Settings className="w-5 h-5 text-muted-foreground" />
            <span className="text-sm font-bold text-foreground">{t("common.actions.settings")}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 font-label text-xs">
          <div className="space-y-1.5">
            <label
              htmlFor="settings-keychain"
              className="text-[0.625rem] font-bold uppercase text-muted-foreground"
            >
              {storeLabel}
            </label>
            <div className="h-9 px-3 flex items-center gap-2 bg-background border border-border rounded-xl">
              <Switch
                id="settings-keychain"
                checked={keychainEnabled}
                disabled={toggleDisabled}
                onCheckedChange={(enabled) => {
                  void onToggleKeychain(enabled);
                }}
              />
              <span
                className={`font-bold uppercase text-[0.625rem] ${
                  keychainEnabled ? "text-primary" : "text-muted-foreground"
                }`}
              >
                {keychainEnabled ? t("settings.state.on") : t("settings.state.off")}
              </span>
            </div>
            <p className="text-[0.625rem] text-muted-foreground">
              {t("settings.keychain.storedIn", { store: longStore })}
            </p>
            {keychainAvailable === false && !keychainEnabled && (
              <p className="text-[0.625rem] text-muted-foreground">
                {t("settings.keychain.notFound", { store: longStore })}
              </p>
            )}
          </div>

          {!keychainEnabled && (
            <div className="p-2.5 rounded-xl border text-xs flex items-center gap-2 bg-amber-500/10 border-amber-500/30 text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{t("settings.keychain.lessSecure", { store: shortStore })}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="settings-language"
              className="text-[0.625rem] font-bold uppercase text-muted-foreground"
            >
              {t("common.language.label")}
            </label>
            <Select
              id="settings-language"
              size="sm"
              value={locale}
              options={LANGUAGE_OPTIONS}
              onChange={setLocale}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="settings-motion"
              className="text-[0.625rem] font-bold uppercase text-muted-foreground"
            >
              {t("settings.motion.label")}
            </label>
            <Select
              id="settings-motion"
              size="sm"
              value={motionPreference}
              options={motionOptions}
              onChange={onChangeMotionPreference}
            />
            <p className="text-[0.625rem] text-muted-foreground">
              {t("settings.motion.description")}
            </p>
          </div>

          <div className="space-y-1.5 pt-1">
            <span className="text-[0.625rem] font-bold uppercase text-muted-foreground">
              {t("settings.updates.title")}
            </span>
            <p className="text-[0.625rem] text-muted-foreground">
              {t("settings.updates.version", { version: appVersion })}
            </p>
            <p
              className={`text-[0.625rem] ${
                updateStatus.phase === "error"
                  ? "text-amber-200"
                  : "text-muted-foreground"
              }`}
            >
              {updateStatusCopy(updateStatus, t)}
            </p>
            {(updateStatus.phase === "available" ||
              updateStatus.phase === "downloading" ||
              updateStatus.phase === "ready") &&
            updateStatus.notes ? (
              <p className="text-[0.625rem] text-muted-foreground whitespace-pre-wrap max-h-24 overflow-y-auto">
                {updateStatus.notes}
              </p>
            ) : null}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void onCheckForUpdates();
                }}
                className="pressable h-9 px-3 rounded-xl border border-border bg-background font-bold uppercase text-[0.625rem] hover:bg-accent disabled:opacity-50"
              >
                {updateStatus.phase === "error"
                  ? t("settings.updates.retry")
                  : t("settings.updates.check")}
              </button>
              <button
                type="button"
                disabled={!canRestart}
                onClick={() => {
                  void onRestartToUpdate();
                }}
                className="pressable h-9 px-3 rounded-xl border border-border bg-primary text-primary-foreground font-bold uppercase text-[0.625rem] hover:opacity-90 disabled:opacity-50 disabled:bg-background disabled:text-muted-foreground"
              >
                {t("settings.updates.restart")}
              </button>
            </div>
          </div>
        </div>
      </ModalPanel>
    </Modal>
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = (props) => (
  <OverlayPresence isOpen={props.isOpen}>
    <SettingsModalBody {...props} />
  </OverlayPresence>
);
