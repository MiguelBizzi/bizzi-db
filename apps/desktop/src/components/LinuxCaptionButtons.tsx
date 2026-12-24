import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useI18n } from "../i18n";
import { captionButtons } from "../lib/windowChrome";
import { CAPTION_GLYPHS, runCaptionAction } from "./captionGlyphs";

const IS_TAURI =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function LinuxCaptionButtons() {
  const { t } = useI18n();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!IS_TAURI) return;
    const win = getCurrentWindow();
    const sync = () => {
      void win
        .isMaximized()
        .then(setMaximized)
        .catch(() => {});
    };
    sync();
    const unlisten = win.onResized(sync);
    return () => {
      void unlisten.then((off) => off()).catch(() => {});
    };
  }, []);

  return (
    <div data-no-drag className="flex items-center gap-[8px] mr-[8px]">
      {captionButtons(maximized, "linux", t).map(({ action, label }) => (
        <button
          key={action}
          type="button"
          aria-label={label}
          title={label}
          onClick={() => {
            void runCaptionAction(action, getCurrentWindow()).catch((error) => {
              console.error(`Window control "${action}" failed`, error);
            });
          }}
          className="flex h-[24px] w-[24px] items-center justify-center rounded-full text-foreground outline-none transition-colors hover:bg-foreground/10"
        >
          <svg
            viewBox="0 0 10 10"
            aria-hidden="true"
            className="h-[10px] w-[10px]"
            fill="none"
            stroke="currentColor"
            strokeWidth={1}
          >
            {CAPTION_GLYPHS[action]}
          </svg>
        </button>
      ))}
    </div>
  );
}
