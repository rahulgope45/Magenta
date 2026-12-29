//! Watches the designs folder while the list of designs is shown, and only then. The system tells of each change, so
//! nothing runs while there are none.

use std::{
    cell::RefCell,
    path::{Path, PathBuf},
    sync::mpsc::{self, Receiver},
};
use tauri::{AppHandle, Emitter};
use webkit2gtk::{
    gio::{
        self, Cancellable, FileMonitor, FileMonitorEvent, FileMonitorFlags,
        prelude::{FileExt, FileMonitorExt},
    },
    glib,
};

/// Tells the window to ask for the list again.
const CHANGED: &str = "designs-changed";

thread_local! {
    /// Only used on the main thread, which hears of the changes.
    static MONITOR: RefCell<Option<FileMonitor>> = const { RefCell::new(None) };
}

/// Starts to watch, unless that is going on already. Tells when no change can be missed any more.
pub fn start(app: &AppHandle, folder: PathBuf) -> Receiver<()> {
    let (ready, started) = mpsc::channel();
    let window = app.clone();
    let start = move || {
        // It ends by itself when the folder is gone, which can be back by now.
        if MONITOR.with_borrow(|monitor| monitor.as_ref().is_none_or(|monitor| monitor.is_cancelled())) {
            watch_for(&window, &folder);
        }
        // Nobody may be waiting any more.
        let _ = ready.send(());
    };
    // Fails only when the app is closing.
    let _ = app.run_on_main_thread(start);
    started
}

/// Watches what is at this place now, if the list is shown. It can be another folder than before.
pub fn renew(app: &AppHandle, folder: PathBuf) {
    let window = app.clone();
    let renew = move || {
        if MONITOR.with_borrow(Option::is_some) {
            watch_for(&window, &folder);
            let _ = window.emit(CHANGED, ());
        }
    };
    let _ = app.run_on_main_thread(renew);
}

pub fn stop(app: &AppHandle) {
    let _ = app.run_on_main_thread(|| replace(None));
}

/// Tells the window of changes, on the main thread.
fn watch_for(window: &AppHandle, folder: &Path) {
    let teller = window.clone();
    let monitor = watch(folder, move || drop(teller.emit(CHANGED, ())));
    // The list still follows when the window gets the focus.
    let monitor = monitor.inspect_err(|error| eprintln!("Cannot watch {}. {error}", folder.display()));
    replace(monitor.ok());
}

fn replace(monitor: Option<FileMonitor>) {
    if let Some(old) = MONITOR.replace(monitor) {
        old.cancel();
    }
}

/// Runs something each time a design in this folder comes, changes or goes, and once when the folder itself is gone.
fn watch(folder: &Path, run: impl Fn() + 'static) -> Result<FileMonitor, glib::Error> {
    let watched = gio::File::for_path(folder);
    let monitor = watched.monitor_directory(FileMonitorFlags::NONE, None::<&Cancellable>)?;
    let folder = folder.to_owned();
    monitor.connect_changed(move |monitor, file, _, event| {
        let Some(path) = file.path() else { return };
        if path == folder && event == FileMonitorEvent::Deleted {
            // Otherwise it would be looked for every few seconds.
            monitor.cancel();
            run();
        } else if is_design(&path) && is_whole(event) {
            run();
        }
    });
    Ok(monitor)
}

/// Not what Magenta writes before it saves.
fn is_design(path: &Path) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    name.ends_with(".json") && !name.starts_with('.')
}

/// Leaves out the many changes while a file is still being written.
fn is_whole(event: FileMonitorEvent) -> bool {
    use FileMonitorEvent::{ChangesDoneHint, Created, Deleted};
    matches!(event, Created | ChangesDoneHint | Deleted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        cell::Cell,
        env, fs, process,
        rc::Rc,
        time::{Duration, Instant},
    };
    use webkit2gtk::glib::MainContext;

    /// Whether a change is told of, while the system can say so.
    fn told(context: &MainContext, count: &Cell<usize>, within: Duration) -> bool {
        let end = Instant::now() + within;
        while count.get() == 0 && Instant::now() < end {
            if !context.iteration(false) {
                std::thread::sleep(Duration::from_millis(2));
            }
        }
        count.take() > 0
    }

    #[test]
    fn tells_when_designs_come_change_and_go() {
        let folder = env::temp_dir().join(format!("magenta-test-{}-watch", process::id()));
        fs::create_dir_all(folder.join(".previews")).expect("creates");
        let context = MainContext::new();
        context
            .with_thread_default(|| {
                let count = Rc::new(Cell::new(0));
                let counted = Rc::clone(&count);
                let monitor = watch(&folder, move || counted.set(counted.get() + 1)).expect("watches");
                let (soon, briefly) = (Duration::from_secs(5), Duration::from_millis(150));
                let design = folder.join("Brand.json");

                fs::write(folder.join(".Brand.json.tmp"), "{}").expect("writes");
                fs::write(folder.join(".previews/Brand.png"), "png").expect("writes");
                fs::write(folder.join("notes.txt"), "hi").expect("writes");
                assert!(!told(&context, &count, briefly), "none of these is a design");

                fs::rename(folder.join(".Brand.json.tmp"), &design).expect("saves as Magenta does");
                assert!(told(&context, &count, soon), "a new one");
                told(&context, &count, briefly);
                fs::write(&design, "{ }").expect("writes");
                assert!(told(&context, &count, soon), "another program changed it");
                told(&context, &count, briefly);
                fs::remove_file(&design).expect("deletes");
                assert!(told(&context, &count, soon), "it is gone");
                told(&context, &count, briefly);

                fs::remove_dir_all(&folder).expect("deletes");
                assert!(told(&context, &count, soon), "the folder is gone");
                assert!(monitor.is_cancelled(), "looking for it again would need a timer");
            })
            .expect("no other test uses this");
    }
}
