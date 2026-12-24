use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Manager};

const FALLBACK_DELAY: Duration = Duration::from_secs(3);

/// The main window starts hidden, or it shows empty and in the system's colors until the page
/// paints. It is shown once per launch: closing it on macOS only hides it, and a page that loads
/// again must not bring it back.
#[derive(Default)]
pub struct FirstShow(AtomicBool);

impl FirstShow {
    /// True for the first caller only.
    fn claim(&self) -> bool {
        !self.0.swap(true, Ordering::SeqCst)
    }
}

pub fn show_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if app.state::<FirstShow>().claim() {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// A page that never finishes loading would otherwise leave the app running with no window.
pub fn show_main_window_after_delay(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(FALLBACK_DELAY);
        show_main_window(&app);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_first_claim_shows_the_window() {
        let first_show = FirstShow::default();
        assert!(first_show.claim());
        assert!(!first_show.claim());
        assert!(!first_show.claim());
    }
}
