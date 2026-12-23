import { useEffect, useRef } from "react";
import { AnimatePresence } from "motion/react";
import { Popover } from "./ui/Popover";
import {
  Search,
  Activity,
  Plus,
  Logs,
  ChevronDown,
  ChevronRight,
  Folder,
  Loader2,
  ListChecks,
  Settings,
  Sparkles,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { handleTitlebarMouseDown } from "../lib/windowDrag";
import { ConnectionFolder, ConnectionProfile, DatabaseSchema } from "../types";
import { EngineLogo } from "./icons/EngineLogo";
import { BrandMark } from "./icons/BrandMark";
import {
  connectionSwitcherEntries,
  groupConnections,
} from "../lib/connectionFolders";
import { useHoverMenu } from "../lib/hoverMenu";
import { WindowControls } from "./WindowControls";
import { WindowsCaptionButtons } from "./WindowsCaptionButtons";
import { LinuxCaptionButtons } from "./LinuxCaptionButtons";
import { navbarEndGroupClass, navbarPadding } from "../lib/windowChrome";
import { currentPlatform, shortcutLabel } from "../lib/commands/shortcutLabel";
import { useI18n } from "../i18n";
import { useAppearanceValue } from "../lib/appearance/appearance";
import { UI_SIZE } from "../lib/appearance/preferences";

const PALETTE_SHORTCUT = shortcutLabel("view.palette");
const PLATFORM = currentPlatform();
const END_GROUP_CLASS = navbarEndGroupClass(PLATFORM);

interface NavbarProps {
  profiles: ConnectionProfile[];
  folders: ConnectionFolder[];
  currentDatabase: DatabaseSchema | null;
  variant?: "picker" | "workspace";
  pendingCount?: number;
  connectingId?: string | null;
  onSelectDatabase: (dbId: string) => void;
  onOpenCommandPalette: () => void;
  onOpenActivityLog: () => void;
  /** Omitted where the paradigm has no Pending Changes (the button is hidden). */
  onOpenPendingChanges?: () => void;
  onOpenNewConnection: () => void;
  /** Omitted where the paradigm has no metrics (the button is hidden). */
  onOpenMetrics?: () => void;
  onOpenSettings: () => void;
  onOpenWhatsNew: () => void;
  onBackToConnections?: () => void;
  /** Increment to open the connection switcher (menu bar "Switch Connection…"). */
  switcherRequest?: number;
}

function SwitcherFolderRow({
  name,
  count,
  profiles,
  currentId,
  connectingId,
  onSelect,
}: {
  name: string;
  count: number;
  profiles: ConnectionProfile[];
  currentId?: string;
  connectingId?: string | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const { open, onMouseEnter, onMouseLeave } = useHoverMenu();

  return (
    <div
      className="relative"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-xs font-medium text-popover-foreground hover:bg-accent">
        <span className="flex items-center gap-2 min-w-0">
          <Folder className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{name}</span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          <span className="text-[0.625rem] text-muted-foreground font-mono">
            {count}
          </span>
          <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />
        </span>
      </div>
      <AnimatePresence>
      {open && (
        <Popover origin="left" role="menu" className="absolute top-0 left-full z-50 pl-1">
          <div className="min-w-44 bg-popover border border-border rounded-xl shadow-2xl p-1.5">
            {profiles.length === 0 ? (
              <div className="px-2.5 py-1.5 text-xs text-muted-foreground">
                {t('shell.navbar.noConnections')}
              </div>
            ) : (
              profiles.map((profile) => (
                <button
                  key={profile.id}
                  type="button"
                  role="menuitem"
                  disabled={connectingId != null}
                  onClick={() => onSelect(profile.id)}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs font-medium transition-colors disabled:cursor-default ${
                    profile.id === currentId || profile.id === connectingId
                      ? "bg-primary/20 text-primary font-semibold"
                      : "text-popover-foreground hover:bg-accent disabled:opacity-50 disabled:hover:bg-transparent"
                  }`}
                >
                  {profile.id === connectingId ? (
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                  ) : (
                    <EngineLogo dialect={profile.dialect} className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate font-mono">{profile.name}</span>
                </button>
              ))
            )}
          </div>
        </Popover>
      )}
      </AnimatePresence>
    </div>
  );
}

export const Navbar: React.FC<NavbarProps> = ({
  profiles,
  folders,
  currentDatabase,
  variant = "workspace",
  pendingCount = 0,
  connectingId = null,
  onSelectDatabase,
  onOpenCommandPalette,
  onOpenActivityLog,
  onOpenPendingChanges,
  onOpenNewConnection,
  onOpenMetrics,
  onOpenSettings,
  onOpenWhatsNew,
  onBackToConnections,
  switcherRequest = 0,
}) => {
  const { t } = useI18n();
  // The title bar keeps its layout at the default size; larger text needs the search to give way.
  const enlarged = useAppearanceValue(({ uiSize }) => uiSize) > UI_SIZE.default;
  const isPicker = variant === "picker";
  const switcher = useHoverMenu();
  const switcherRef = useRef<HTMLDivElement>(null);
  const { show: showSwitcher, close: closeSwitcher } = switcher;

  useEffect(() => {
    if (switcherRequest > 0 && !isPicker) showSwitcher();
    // Only a new request opens it; a variant change alone must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [switcherRequest]);

  // A switcher opened from the menu has no pointer to leave, so dismiss it on an outside click or Escape.
  useEffect(() => {
    if (!switcher.open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!switcherRef.current?.contains(event.target as Node)) closeSwitcher();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeSwitcher();
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [switcher.open, closeSwitcher]);
  const chooseConnection = (id: string) => {
    closeSwitcher();
    onSelectDatabase(id);
  };
  const connectingProfile = connectingId
    ? profiles.find((p) => p.id === connectingId)
    : undefined;

  const getEnvBadgeColor = (env: string) => {
    switch (env) {
      case "production":
        return "bg-emerald-500/10 text-emerald-400 border-emerald-500/30";
      case "staging":
        return "bg-amber-500/10 text-amber-400 border-amber-500/30";
      case "development":
      default:
        return "bg-blue-500/10 text-blue-400 border-blue-500/30";
    }
  };

  const toolbar = (
    <div className="flex items-center gap-2">
      {!isPicker && (
        <>
          {onOpenPendingChanges && (
            <button
              type="button"
              onClick={onOpenPendingChanges}
              title={
                pendingCount > 0
                  ? t("shell.navbar.pending", {
                      count: pendingCount,
                      amount: String(pendingCount),
                    })
                  : t("shell.navbar.pendingNone")
              }
              className={`relative p-2 rounded-lg border transition-colors ${
                pendingCount > 0
                  ? "bg-amber-500/10 text-amber-400 border-amber-500/30"
                  : "bg-muted hover:bg-accent border-border text-foreground"
              }`}
            >
              {pendingCount > 0 && (
                <span className="pending-changes-ring" aria-hidden />
              )}
              <ListChecks className="w-4 h-4 relative z-10" />
              {pendingCount > 0 && (
                <span className="absolute -top-1 -right-1 z-10 min-w-4 h-4 px-1 rounded-full bg-amber-500 text-amber-950 text-[0.5625rem] font-bold flex items-center justify-center leading-none">
                  {pendingCount > 99 ? "99+" : pendingCount}
                </span>
              )}
            </button>
          )}

          {onOpenMetrics && (
            <button
              onClick={onOpenMetrics}
              title={t("shell.navbar.metrics")}
              className="p-2 rounded-lg bg-muted hover:bg-accent border border-border text-foreground transition-colors"
            >
              <Activity className="w-4 h-4 text-emerald-400" />
            </button>
          )}

          <button
            onClick={onOpenActivityLog}
            title={t("shell.navbar.activityLog")}
            className="p-2 rounded-lg bg-muted hover:bg-accent border border-border text-foreground transition-colors"
          >
            <Logs className="w-4 h-4 text-secondary" />
          </button>
        </>
      )}
      <button
        type="button"
        onClick={onOpenWhatsNew}
        title={t("common.actions.whatsNew")}
        aria-label={t("common.actions.whatsNew")}
        className="p-2 rounded-lg bg-muted hover:bg-accent border border-border text-foreground transition-colors"
      >
        <Sparkles className="w-4 h-4 text-muted-foreground" />
      </button>
      <button
        type="button"
        onClick={onOpenSettings}
        title={t("common.actions.settings")}
        className="p-2 rounded-lg bg-muted hover:bg-accent border border-border text-foreground transition-colors"
      >
        <Settings className="w-4 h-4 text-muted-foreground" />
      </button>
    </div>
  );

  return (
    <header
      data-tauri-drag-region
      onMouseDown={(event) => {
        handleTitlebarMouseDown(event, () => {
          void getCurrentWindow()
            .startDragging()
            .catch(() => {});
        }, PLATFORM === "macos" ? undefined : () => {
          void getCurrentWindow()
            .toggleMaximize()
            .catch(() => {});
        });
      }}
      className={`relative h-13 bg-card border-b border-border text-card-foreground flex items-center justify-between ${navbarPadding(PLATFORM)} select-none z-30 shrink-0`}
    >
      <WindowControls />
      <div className={`flex items-center gap-3 ${enlarged ? "shrink-0" : "min-w-0"}`}>
        <button
          type="button"
          onClick={isPicker ? undefined : onBackToConnections}
          title={isPicker ? undefined : t("shell.navbar.allConnections")}
          className="flex items-center gap-2 font-semibold text-sm tracking-tight text-foreground pr-3 border-r border-border"
        >
          <BrandMark size="sm" />
          <span>
            Bizzi <span className="text-primary">DB</span>{/* i18n-ignore: product name */}
          </span>
        </button>

        {!isPicker && (
          <>
            <div
              ref={switcherRef}
              className="relative"
              data-no-drag
              onMouseEnter={switcher.onMouseEnter}
              onMouseLeave={switcher.onMouseLeave}
            >
              <button
                type="button"
                className="pressable flex items-center gap-2 px-3 py-1.5 rounded-lg bg-muted hover:bg-accent border border-border cursor-pointer transition-colors text-xs font-medium text-foreground"
              >
                {connectingId ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin text-primary" />
                ) : (
                  <EngineLogo
                    dialect={currentDatabase?.dialect}
                    className="w-4 h-4 shrink-0"
                  />
                )}
                <span className={`max-w-[160px] truncate ${currentDatabase?.name && !connectingId ? "font-mono" : "font-label"}`}>
                  {connectingId
                    ? t("shell.navbar.connectingTo", { name: connectingProfile?.name ?? "…" })
                    : currentDatabase?.name || t("shell.navbar.noConnection")}
                </span>
                <ChevronDown className="w-3 h-3 text-muted-foreground ml-1" />
              </button>

              <AnimatePresence>
              {switcher.open && (
                <Popover origin="top" className="absolute top-full left-0 z-50 pt-1 w-64">
                  <div className="bg-popover border border-border rounded-xl shadow-2xl p-1.5">
                    <div className="px-2 py-1 text-[0.625rem] uppercase font-bold text-muted-foreground tracking-wider">
                      {t("shell.navbar.connections")}
                    </div>
                    {profiles.length === 0 && (
                      <div className="px-2.5 py-2 text-xs text-muted-foreground">
                        {t("shell.navbar.noSavedConnections")}
                      </div>
                    )}
                    {connectionSwitcherEntries(
                      groupConnections(folders, profiles),
                    ).map((entry) =>
                      entry.kind === "connection" ? (
                        <button
                          key={entry.profile.id}
                          type="button"
                          disabled={connectingId != null}
                          onClick={() => chooseConnection(entry.profile.id)}
                          className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors disabled:cursor-default ${
                            entry.profile.id === currentDatabase?.id ||
                            entry.profile.id === connectingId
                              ? "bg-primary/20 text-primary border border-primary/30 font-semibold"
                              : "text-popover-foreground hover:bg-accent disabled:opacity-50 disabled:hover:bg-transparent"
                          }`}
                        >
                          {entry.profile.id === connectingId ? (
                            <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                          ) : (
                            <EngineLogo dialect={entry.profile.dialect} className="w-4 h-4 shrink-0" />
                          )}
                          <span className="truncate font-mono">
                            {entry.profile.name}
                          </span>
                        </button>
                      ) : (
                        <SwitcherFolderRow
                          key={entry.folder.id}
                          name={entry.folder.name}
                          count={entry.count}
                          profiles={entry.profiles}
                          currentId={currentDatabase?.id}
                          connectingId={connectingId}
                          onSelect={chooseConnection}
                        />
                      ),
                    )}

                    <div className="my-1 border-t border-border" />

                    <button
                      type="button"
                      onClick={onOpenNewConnection}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-primary hover:bg-accent rounded-lg transition-colors font-medium"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t("shell.navbar.connectNew")}</span>
                    </button>
                  </div>
                </Popover>
              )}
              </AnimatePresence>
            </div>

            {currentDatabase && (
              <span
                className={`text-[0.625rem] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider border font-label ${getEnvBadgeColor(
                  currentDatabase.environment,
                )}`}
              >
                {currentDatabase.environment}
              </span>
            )}
          </>
        )}
      </div>

      {!isPicker && (
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title={t("shell.navbar.openPalette", { shortcut: PALETTE_SHORTCUT })}
          className={`pressable hidden md:flex items-center justify-between w-80 ${enlarged ? "min-w-0 mx-2" : ""} px-3 py-1.5 rounded-lg bg-background hover:bg-muted border border-border text-muted-foreground hover:text-foreground transition-all text-xs cursor-pointer group shadow-inner`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Search className={`w-3.5 h-3.5 ${enlarged ? "shrink-0" : ""} text-muted-foreground group-hover:text-primary transition-colors`} />
            <span className={enlarged ? "truncate" : ""}>{t("shell.navbar.searchPlaceholder")}</span>
          </div>
          <kbd className="px-1.5 py-0.5 text-[0.625rem] font-mono bg-muted border border-border rounded text-muted-foreground">
            {PALETTE_SHORTCUT}
          </kbd>
        </button>
      )}

      {END_GROUP_CLASS ? (
        <div className={END_GROUP_CLASS}>
          {toolbar}
          {PLATFORM === "linux" ? <LinuxCaptionButtons /> : <WindowsCaptionButtons />}
        </div>
      ) : (
        toolbar
      )}
    </header>
  );
};
