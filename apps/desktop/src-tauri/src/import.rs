//! The webview never names a path: it holds ids issued here for files the user picked or dropped.

use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use db_import::{
    ImportError, ImportErrorCode, ImportOptions, ImportRow, ImportSummary, ParsedImport,
    MAX_IMPORT_BYTES,
};
use serde::Serialize;
use tauri::{DragDropEvent, Emitter, Manager, State, Window, WindowEvent};
use uuid::Uuid;

const CLOSED: &str = "The import file is no longer open";
const DRAG_EVENT: &str = "import-drag";
const MAX_PAGE_ROWS: usize = 1_000;
const EXTENSIONS: [&str; 6] = ["csv", "tsv", "txt", "json", "ndjson", "jsonl"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportFileInfo {
    id: String,
    name: String,
    size_bytes: u64,
}

#[derive(Serialize)]
pub struct ImportParseResult {
    #[serde(skip_serializing_if = "Option::is_none")]
    summary: Option<ImportSummary>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<ImportError>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum DragPhase {
    Enter,
    Over,
    Leave,
    Drop,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportDragEvent {
    phase: DragPhase,
    x: f64,
    y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    file: Option<ImportFileInfo>,
    file_count: usize,
}

struct Entry {
    path: PathBuf,
    name: String,
    latest_request: u64,
    parsed: Option<Arc<ParsedImport>>,
}

struct ParseRequest {
    id: String,
    number: u64,
    path: PathBuf,
    name: String,
}

#[derive(Clone, Default)]
pub struct ImportStore(Arc<Mutex<HashMap<String, Entry>>>);

fn closed() -> String {
    CLOSED.to_string()
}

fn read_capped(reader: impl Read) -> Result<Vec<u8>, ImportErrorCode> {
    let mut bytes = Vec::new();
    reader
        .take(MAX_IMPORT_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| ImportErrorCode::Unreadable)?;
    if bytes.len() > MAX_IMPORT_BYTES {
        return Err(ImportErrorCode::TooLarge);
    }
    Ok(bytes)
}

fn read_file(path: &Path) -> Result<Vec<u8>, ImportErrorCode> {
    // Checked before opening: opening a FIFO blocks until something writes to it.
    let metadata = std::fs::metadata(path).map_err(|_| ImportErrorCode::Unreadable)?;
    if !metadata.is_file() {
        return Err(ImportErrorCode::Unreadable);
    }
    if metadata.len() > MAX_IMPORT_BYTES as u64 {
        return Err(ImportErrorCode::TooLarge);
    }
    read_capped(File::open(path).map_err(|_| ImportErrorCode::Unreadable)?)
}

impl ImportStore {
    fn entries(&self) -> MutexGuard<'_, HashMap<String, Entry>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn register(&self, path: PathBuf) -> ImportFileInfo {
        let info = ImportFileInfo {
            id: Uuid::new_v4().to_string(),
            name: path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
            size_bytes: std::fs::metadata(&path).map_or(0, |metadata| metadata.len()),
        };
        let entry = Entry {
            path,
            name: info.name.clone(),
            latest_request: 0,
            parsed: None,
        };
        self.entries().insert(info.id.clone(), entry);
        info
    }

    /// Orders the parses of one file, so it has to run before the work moves to another thread.
    fn begin(&self, id: &str) -> Result<ParseRequest, String> {
        let mut entries = self.entries();
        let entry = entries.get_mut(id).ok_or_else(closed)?;
        entry.latest_request += 1;
        entry.parsed = None;
        Ok(ParseRequest {
            id: id.to_string(),
            number: entry.latest_request,
            path: entry.path.clone(),
            name: entry.name.clone(),
        })
    }

    fn finish(
        &self,
        request: ParseRequest,
        options: &ImportOptions,
    ) -> Result<ImportParseResult, String> {
        let parsed = read_file(&request.path)
            .map_err(ImportError::from)
            .and_then(|bytes| ParsedImport::parse(&request.name, &bytes, options));
        let mut entries = self.entries();
        let entry = entries.get_mut(&request.id).ok_or_else(closed)?;
        Ok(match parsed {
            Ok(parsed) => {
                let summary = parsed.summary.clone();
                if entry.latest_request == request.number {
                    entry.parsed = Some(Arc::new(parsed));
                }
                ImportParseResult {
                    summary: Some(summary),
                    error: None,
                }
            }
            Err(error) => ImportParseResult {
                summary: None,
                error: Some(error),
            },
        })
    }

    fn rows(&self, id: &str, offset: usize, limit: usize) -> Result<Vec<ImportRow>, String> {
        let parsed = self
            .entries()
            .get(id)
            .and_then(|entry| entry.parsed.clone())
            .ok_or_else(closed)?;
        Ok(parsed.rows(offset, limit.min(MAX_PAGE_ROWS)))
    }

    fn release(&self, id: &str) {
        self.entries().remove(id);
    }
}

#[tauri::command]
pub async fn import_pick_file(
    store: State<'_, ImportStore>,
    title: String,
) -> Result<Option<ImportFileInfo>, String> {
    let file = rfd::AsyncFileDialog::new()
        .add_filter(&title, &EXTENSIONS)
        .set_title(&title)
        .pick_file()
        .await;
    Ok(file.map(|handle| store.register(handle.path().to_path_buf())))
}

#[tauri::command]
pub async fn import_parse(
    store: State<'_, ImportStore>,
    id: String,
    options: ImportOptions,
) -> Result<ImportParseResult, String> {
    let store = store.inner().clone();
    let request = store.begin(&id)?;
    tokio::task::spawn_blocking(move || store.finish(request, &options))
        .await
        .map_err(crate::map_err)?
}

#[tauri::command]
pub async fn import_rows(
    store: State<'_, ImportStore>,
    id: String,
    offset: usize,
    limit: usize,
) -> Result<Vec<ImportRow>, String> {
    let store = store.inner().clone();
    tokio::task::spawn_blocking(move || store.rows(&id, offset, limit))
        .await
        .map_err(crate::map_err)?
}

#[tauri::command]
pub async fn import_release(store: State<'_, ImportStore>, id: String) -> Result<(), String> {
    store.release(&id);
    Ok(())
}

fn drag_event(store: &ImportStore, event: &DragDropEvent, scale: f64) -> Option<ImportDragEvent> {
    let (phase, position, paths) = match event {
        DragDropEvent::Enter { paths, position } => (DragPhase::Enter, Some(position), Some(paths)),
        DragDropEvent::Over { position } => (DragPhase::Over, Some(position), None),
        DragDropEvent::Drop { paths, position } => (DragPhase::Drop, Some(position), Some(paths)),
        DragDropEvent::Leave => (DragPhase::Leave, None, None),
        _ => return None,
    };
    // wry 0.48 reports logical pixels on macOS and GTK despite the `PhysicalPosition` type.
    let divisor = if cfg!(windows) { scale } else { 1.0 };
    Some(ImportDragEvent {
        phase,
        x: position.map_or(0.0, |position| position.x / divisor),
        y: position.map_or(0.0, |position| position.y / divisor),
        file: paths
            .filter(|_| phase == DragPhase::Drop)
            .and_then(|paths| paths.first())
            .map(|path| store.register(path.clone())),
        file_count: paths.map_or(0, Vec::len),
    })
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::DragDrop(drag) = event else {
        return;
    };
    let scale = window.scale_factor().unwrap_or(1.0);
    if let Some(payload) = drag_event(&window.state::<ImportStore>(), drag, scale) {
        // A failed emit only loses the drop highlight or the drop, which the user can repeat.
        let _ = window.emit(DRAG_EVENT, payload);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use db_import::ImportCell;
    use tauri::PhysicalPosition;

    const HEADER: ImportOptions = ImportOptions {
        format: None,
        encoding: None,
        delimiter: None,
        has_header: true,
    };

    struct Dir(PathBuf);

    impl Dir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("bizzi-import-{}", Uuid::new_v4()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        fn file(&self, name: &str, content: &str) -> PathBuf {
            let path = self.0.join(name);
            std::fs::write(&path, content).unwrap();
            path
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn first_cell(store: &ImportStore, id: &str) -> ImportCell {
        store.rows(id, 0, 1).unwrap()[0].cells[0].clone()
    }

    fn parse(
        store: &ImportStore,
        id: &str,
        options: &ImportOptions,
    ) -> Result<ImportParseResult, String> {
        store.finish(store.begin(id)?, options)
    }

    fn text(value: &str) -> ImportCell {
        ImportCell::Text(value.into())
    }

    fn error_code(store: &ImportStore, path: PathBuf) -> ImportErrorCode {
        let id = store.register(path).id;
        let result = parse(store, &id, &HEADER).unwrap();
        assert!(result.summary.is_none());
        result.error.unwrap().code
    }

    fn with_delimiter(delimiter: char) -> ImportOptions {
        ImportOptions {
            delimiter: Some(delimiter),
            ..HEADER
        }
    }

    #[test]
    fn unknown_id_is_refused() {
        let store = ImportStore::default();
        assert_eq!(store.rows("nope", 0, 10).unwrap_err(), CLOSED);
        assert_eq!(parse(&store, "nope", &HEADER).err().unwrap(), CLOSED);
    }

    #[test]
    fn a_registered_file_has_no_rows_before_it_is_parsed() {
        let dir = Dir::new();
        let store = ImportStore::default();
        let id = store.register(dir.file("a.csv", "a\n1")).id;
        assert_eq!(store.rows(&id, 0, 10).unwrap_err(), CLOSED);
    }

    #[test]
    fn file_info_has_the_name_and_size_but_no_path() {
        let dir = Dir::new();
        let store = ImportStore::default();
        let info = store.register(dir.file("people.csv", "a\n1"));
        assert!(Uuid::parse_str(&info.id).is_ok());
        assert_eq!(
            serde_json::to_value(&info).unwrap(),
            serde_json::json!({ "id": info.id, "name": "people.csv", "sizeBytes": 3 })
        );
    }

    #[test]
    fn rows_come_from_the_parsed_copy() {
        let dir = Dir::new();
        let path = dir.file("a.csv", "a\nfirst");
        let store = ImportStore::default();
        let id = store.register(path.clone()).id;
        let result = parse(&store, &id, &HEADER).unwrap();
        assert_eq!(result.summary.unwrap().row_count, 1);
        assert!(result.error.is_none());
        std::fs::write(&path, "a\nsecond").unwrap();
        assert_eq!(first_cell(&store, &id), text("first"));
    }

    #[test]
    fn a_page_is_capped() {
        let dir = Dir::new();
        let body = "1\n".repeat(MAX_PAGE_ROWS + 1);
        let store = ImportStore::default();
        let id = store.register(dir.file("a.csv", &format!("a\n{body}"))).id;
        parse(&store, &id, &HEADER).unwrap();
        assert_eq!(store.rows(&id, 0, usize::MAX).unwrap().len(), MAX_PAGE_ROWS);
        assert_eq!(store.rows(&id, MAX_PAGE_ROWS, 10).unwrap().len(), 1);
    }

    #[test]
    fn a_failed_parse_leaves_no_rows_from_an_older_one() {
        let dir = Dir::new();
        let path = dir.file("a.csv", "a\n1");
        let store = ImportStore::default();
        let id = store.register(path.clone()).id;
        parse(&store, &id, &HEADER).unwrap();
        std::fs::write(&path, "a\n\"never closed").unwrap();
        let result = parse(&store, &id, &HEADER).unwrap();
        assert_eq!(result.error.unwrap().code, ImportErrorCode::UnclosedQuote);
        assert_eq!(store.rows(&id, 0, 10).unwrap_err(), CLOSED);
    }

    #[test]
    fn the_last_requested_parse_wins_whatever_finishes_first() {
        let dir = Dir::new();
        let path = dir.file("a.csv", "a;b,c\n1;2,3");
        for newest_finishes_first in [true, false] {
            let store = ImportStore::default();
            let id = store.register(path.clone()).id;
            let older = store.begin(&id).unwrap();
            let newer = store.begin(&id).unwrap();
            if newest_finishes_first {
                store.finish(newer, &with_delimiter(',')).unwrap();
                store.finish(older, &with_delimiter(';')).unwrap();
            } else {
                store.finish(older, &with_delimiter(';')).unwrap();
                assert_eq!(store.rows(&id, 0, 1).unwrap_err(), CLOSED);
                store.finish(newer, &with_delimiter(',')).unwrap();
            }
            assert_eq!(first_cell(&store, &id), text("1;2"));
        }
    }

    #[test]
    fn release_forgets_the_file() {
        let dir = Dir::new();
        let store = ImportStore::default();
        let id = store.register(dir.file("a.csv", "a\n1")).id;
        parse(&store, &id, &HEADER).unwrap();
        store.release(&id);
        assert_eq!(store.rows(&id, 0, 10).unwrap_err(), CLOSED);
        assert_eq!(parse(&store, &id, &HEADER).err().unwrap(), CLOSED);
    }

    #[test]
    fn a_release_during_a_parse_is_final() {
        let dir = Dir::new();
        let store = ImportStore::default();
        let id = store.register(dir.file("a.csv", "a\n1")).id;
        let request = store.begin(&id).unwrap();
        store.release(&id);
        assert_eq!(store.finish(request, &HEADER).err().unwrap(), CLOSED);
        assert_eq!(store.rows(&id, 0, 10).unwrap_err(), CLOSED);
    }

    #[test]
    fn size_is_checked_before_reading() {
        let dir = Dir::new();
        let path = dir.0.join("big.csv");
        std::fs::File::create(&path)
            .unwrap()
            .set_len(MAX_IMPORT_BYTES as u64 + 1)
            .unwrap();
        let store = ImportStore::default();
        assert_eq!(error_code(&store, path), ImportErrorCode::TooLarge);
    }

    #[test]
    fn a_file_that_grows_is_read_only_up_to_the_limit() {
        let endless = std::io::repeat(b'a');
        assert_eq!(read_capped(endless).err(), Some(ImportErrorCode::TooLarge));
        assert_eq!(read_capped(&b"abc"[..]).unwrap(), b"abc");
    }

    #[test]
    fn a_directory_is_unreadable() {
        let dir = Dir::new();
        let store = ImportStore::default();
        assert_eq!(
            error_code(&store, dir.0.clone()),
            ImportErrorCode::Unreadable
        );
        assert_eq!(
            error_code(&store, dir.0.join("missing.csv")),
            ImportErrorCode::Unreadable
        );
    }

    #[cfg(unix)]
    #[test]
    fn only_regular_files_are_read() {
        let dir = Dir::new();
        let store = ImportStore::default();
        let fifo = dir.0.join("pipe.csv");
        let made = std::process::Command::new("mkfifo")
            .arg(&fifo)
            .status()
            .unwrap();
        assert!(made.success());
        assert_eq!(error_code(&store, fifo), ImportErrorCode::Unreadable);
        assert_eq!(
            error_code(&store, PathBuf::from("/dev/null")),
            ImportErrorCode::Unreadable
        );

        let link = dir.0.join("link.csv");
        std::os::unix::fs::symlink(dir.file("a.csv", "a\nlinked"), &link).unwrap();
        let id = store.register(link).id;
        parse(&store, &id, &HEADER).unwrap();
        assert_eq!(first_cell(&store, &id), text("linked"));
    }

    fn drop_event(paths: Vec<PathBuf>) -> DragDropEvent {
        DragDropEvent::Drop {
            paths,
            position: PhysicalPosition::new(300.0, 100.0),
        }
    }

    #[test]
    fn only_a_drop_registers_the_first_file() {
        let dir = Dir::new();
        let store = ImportStore::default();
        let paths = vec![dir.file("a.csv", "a\nfirst"), dir.file("b.csv", "a\n2")];
        let entered = DragDropEvent::Enter {
            paths: paths.clone(),
            position: PhysicalPosition::new(300.0, 100.0),
        };
        let entered = drag_event(&store, &entered, 1.0).unwrap();
        assert_eq!(
            serde_json::to_value(entered).unwrap(),
            serde_json::json!({ "phase": "enter", "x": 300.0, "y": 100.0, "fileCount": 2 })
        );
        assert!(store.entries().is_empty());

        let dropped = drag_event(&store, &drop_event(paths), 1.0).unwrap();
        assert_eq!(dropped.phase, DragPhase::Drop);
        assert_eq!(dropped.file_count, 2);
        let file = dropped.file.unwrap();
        assert_eq!(file.name, "a.csv");
        assert_eq!(store.entries().len(), 1);

        let left = drag_event(&store, &DragDropEvent::Leave, 1.0).unwrap();
        assert_eq!(left.phase, DragPhase::Leave);
    }

    #[test]
    fn a_drop_without_files_registers_nothing() {
        let store = ImportStore::default();
        let dropped = drag_event(&store, &drop_event(Vec::new()), 1.0).unwrap();
        assert!(dropped.file.is_none());
        assert_eq!(dropped.file_count, 0);
    }

    #[test]
    fn positions_are_in_css_pixels() {
        let store = ImportStore::default();
        let event = drag_event(&store, &drop_event(Vec::new()), 2.0).unwrap();
        if cfg!(windows) {
            assert_eq!((event.x, event.y), (150.0, 50.0));
        } else {
            assert_eq!((event.x, event.y), (300.0, 100.0));
        }
    }
}
