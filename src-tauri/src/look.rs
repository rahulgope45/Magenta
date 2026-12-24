//! Pictures for agents. A hidden window draws and measures the design, and is closed right after.
//!
//! Hidden, so that the user sees nothing of it, and a window of its own, because the canvas shows only a part of the
//! design at the size the user chose. It can take 175 MB, so there is never more than one.

use crate::{MAIN, state::Sight};
use cairo::{Context, Extend, Format, ImageSurface};
use magenta_agent::{Answer, Reply};
use magenta_core::{Crop, Doc, Drawing, Findings};
use serde::Serialize;
use std::{
    sync::{
        Mutex, MutexGuard, PoisonError,
        atomic::{AtomicU64, Ordering},
        mpsc::{self, Sender},
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State as Managed, WebviewUrl, WebviewWindow, WebviewWindowBuilder, ipc::Response};
use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt, gio::Cancellable, glib};

/// Together with `TURN_TIME` well within the 30 s that `magenta-mcp` waits for an answer.
const DRAW_TIME: Duration = Duration::from_secs(10);

/// After this long, the agent would be gone before its picture is ready.
const TURN_TIME: Duration = Duration::from_secs(15);

const BUSY: &str = "Magenta is busy with pictures for other agents. Wait a moment before you try again.";

const TOO_SLOW: &str = "Magenta could not draw this in time. Try again, or ask the user to look at its window.";

/// What every hidden window is called, with a number behind it. A window that is late can only reach its own job.
const LABEL: &str = "look-";

/// Takes one picture at a time.
#[derive(Default)]
pub struct Look {
    turn: Mutex<()>,
    count: AtomicU64,
    job: Mutex<Option<Job>>,
}

/// The picture that is being made.
struct Job {
    window: String,
    sight: Sight,
    measured: Option<(Crop, Findings)>,
    done: Sender<Result<Pixels, String>>,
}

/// The text of the answer.
#[derive(Serialize)]
struct Seen<'a> {
    design: &'a str,
    shown: Crop,
    #[serde(flatten)]
    findings: Findings,
}

impl Job {
    fn crop(&self) -> Result<Crop, String> {
        let (crop, _) = self.measured.as_ref().ok_or("Send the measurements first")?;
        Ok(*crop)
    }
}

impl Look {
    /// Draws a design and says what may be wrong with it. Waits for its turn, and for the window.
    pub fn take(&self, app: &AppHandle, sight: Sight) -> Reply {
        let _turn = self.wait_for_turn(TURN_TIME)?;
        let label = format!("{LABEL}{}", self.count.fetch_add(1, Ordering::Relaxed));
        let design = sight.design.clone();
        let (done, drawn) = mpsc::channel();
        *lock(&self.job) = Some(Job {
            window: label.clone(),
            sight,
            measured: None,
            done,
        });
        let _closing = Closing {
            look: self,
            app,
            label: &label,
        };
        // Without focus or a place in the task bar, in case a desktop shows something of a hidden window.
        WebviewWindowBuilder::new(app, &label, WebviewUrl::App("look.html".into()))
            .title("Magenta")
            .inner_size(100.0, 100.0)
            .visible(false)
            .focused(false)
            .skip_taskbar(true)
            .build()
            .map_err(|e| failed(&e.to_string()))?;
        if app.get_webview_window(MAIN).is_none() {
            // Closed while this window opened, so nobody else would close it.
            return Err(failed("it is closing"));
        }
        let Ok(pixels) = drawn.recv_timeout(DRAW_TIME) else {
            if let Some(window) = app.get_webview_window(&label) {
                end_page(&window);
            }
            return Err(TOO_SLOW.to_owned());
        };
        let pixels = pixels?;
        let measured = lock(&self.job).as_mut().and_then(|job| job.measured.take());
        let (shown, findings) = measured.ok_or_else(|| failed("it was not measured"))?;
        let seen = Seen {
            design: design.as_str(),
            shown,
            findings,
        };
        Ok(Answer {
            text: serde_json::to_string(&seen).map_err(|e| e.to_string())?,
            picture: Some(pixels.png().map_err(|e| failed(&e))?),
        })
    }

    /// Refuses a turn that comes later than `limit`, so a line of slow pictures ends as soon as nobody waits for them.
    fn wait_for_turn(&self, limit: Duration) -> Result<MutexGuard<'_, ()>, String> {
        let start = Instant::now();
        let turn = lock(&self.turn);
        if start.elapsed() > limit {
            return Err(BUSY.to_owned());
        }
        Ok(turn)
    }

    /// Runs something on the job of this window. A window that is too late has none.
    fn job<T>(&self, window: &WebviewWindow, run: impl FnOnce(&mut Job) -> Result<T, String>) -> Result<T, String> {
        let mut job = lock(&self.job);
        let job = job.as_mut().filter(|job| job.window == window.label());
        run(job.ok_or("This picture is no longer needed")?)
    }
}

/// Nothing in here is left half changed by a panic: a job is only replaced as a whole.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn failed(reason: &str) -> String {
    format!("Magenta could not draw this: {reason}")
}

/// Closes the window and forgets its job, however the picture ended.
struct Closing<'a> {
    look: &'a Look,
    app: &'a AppHandle,
    label: &'a str,
}

impl Drop for Closing<'_> {
    fn drop(&mut self) {
        *lock(&self.look.job) = None;
        if let Some(window) = self.app.get_webview_window(self.label) {
            // Fails only when it is already gone.
            let _ = window.destroy();
        }
    }
}

/// Closes hidden windows when the user closes Magenta. Otherwise it would go on, unseen, and keep the designs folder.
pub fn close_all(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with(LABEL) {
            end_page(&window);
            let _ = window.destroy();
        }
    }
}

/// Ends the page's process, which is its own. One that hangs would not notice that its window is gone.
fn end_page(window: &WebviewWindow) {
    // Fails only when the window is already gone.
    let _ = window.with_webview(|view| view.inner().terminate_web_process());
}

/// What to draw. Everything, also when one node is asked for: its size and its background can come from any other.
#[tauri::command(async)]
pub fn look_design(window: WebviewWindow, look: Managed<'_, Look>) -> Result<Doc, String> {
    look.job(&window, |job| Ok(job.sight.doc.clone()))
}

/// Says which part of the design to show.
#[tauri::command(async)]
pub fn look_measured(window: WebviewWindow, look: Managed<'_, Look>, drawing: Drawing) -> Result<Crop, String> {
    // A copy, so that a picture that takes too long can be given up while this still runs.
    let (doc, id) = look.job(&window, |job| Ok((job.sight.doc.clone(), job.sight.id.clone())))?;
    let crop = doc.crop(id.as_deref(), &drawing).map_err(|e| e.to_string())?;
    let findings = doc.check(id.as_deref(), &drawing).map_err(|e| e.to_string())?;
    look.job(&window, |job| {
        job.measured = Some((crop, findings));
        Ok(crop)
    })
}

/// Takes the picture, now that the page shows it.
#[tauri::command(async)]
pub fn look_ready(window: WebviewWindow, look: Managed<'_, Look>) -> Result<(), String> {
    let (crop, done) = look.job(&window, |job| Ok((job.crop()?, job.done.clone())))?;
    snapshot(&window, crop, 1, done)
}

/// What the page shows so far, as the width of the picture and its pixels: red, green, blue and alpha. The page puts it
/// behind glass, because WebKit leaves `backdrop-filter` out of pictures. `shrink` makes it that many times smaller.
#[tauri::command(async)]
pub fn look_behind(window: WebviewWindow, look: Managed<'_, Look>, shrink: u8) -> Result<Response, String> {
    let crop = look.job(&window, |job| job.crop())?;
    let (done, drawn) = mpsc::channel();
    snapshot(&window, crop, shrink, done)?;
    let pixels = drawn.recv_timeout(DRAW_TIME).map_err(|_| TOO_SLOW.to_owned())??;
    Ok(Response::new(pixels.for_page()))
}

/// Sends a picture of the page. WebKit takes it on the main thread, which goes on meanwhile.
fn snapshot(
    window: &WebviewWindow,
    crop: Crop,
    shrink: u8,
    done: Sender<Result<Pixels, String>>,
) -> Result<(), String> {
    let take = move |view: tauri::webview::PlatformWebview| {
        let taken = move |surface: Result<cairo::Surface, glib::Error>| {
            let pixels = surface.map_err(|e| failed(&e.to_string()));
            // Nobody waits any more when it took too long.
            let _ = done.send(
                pixels.and_then(|surface| Pixels::cut(&surface, crop, shrink).map_err(|e| failed(&e.to_string()))),
            );
        };
        let (region, options) = (SnapshotRegion::FullDocument, SnapshotOptions::NONE);
        view.inner().snapshot(region, options, None::<&Cancellable>, taken);
    };
    window.with_webview(take).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn look_failed(window: WebviewWindow, look: Managed<'_, Look>, reason: String) -> Result<(), String> {
    look.job(&window, |job| {
        let _ = job.done.send(Err(failed(&reason)));
        Ok(())
    })
}

/// A picture that can go to another thread, which a surface cannot. Writing a PNG would hold up the user's window.
struct Pixels {
    width: i32,
    height: i32,
    stride: i32,
    data: Vec<u8>,
}

const FORMAT: Format = Format::Rgb24;

impl Pixels {
    /// The part of the page with the design. A page is never captured smaller than its window.
    fn cut(page: &cairo::Surface, crop: Crop, shrink: u8) -> Result<Self, cairo::Error> {
        let smaller = 1.0 / f64::from(shrink.max(1));
        let side = |length: f64| ((length * crop.scale).round() * smaller).round().max(1.0) as i32;
        let (width, height) = (side(crop.w), side(crop.h));
        let mut cut = ImageSurface::create(FORMAT, width, height)?;
        let context = Context::new(&cut)?;
        context.scale(smaller, smaller);
        context.set_source_surface(page, 0.0, 0.0)?;
        // Goes on with the colors at the edge, where the page is a part of a pixel too small.
        context.source().set_extend(Extend::Pad);
        context.paint()?;
        drop(context);
        let stride = cut.stride();
        let data = cut.data().map_err(|_| cairo::Error::SurfaceFinished)?.to_vec();
        Ok(Self {
            width,
            height,
            stride,
            data,
        })
    }

    /// As a page can put them on a canvas, after four bytes with the width. Cairo has blue first and nothing for alpha.
    fn for_page(self) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(4 + self.data.len());
        bytes.extend(self.width.cast_unsigned().to_le_bytes());
        for [blue, green, red, _] in self.data.as_chunks().0 {
            bytes.extend([*red, *green, *blue, u8::MAX]);
        }
        bytes
    }

    /// As base64.
    fn png(self) -> Result<String, String> {
        let surface = ImageSurface::create_for_data(self.data, FORMAT, self.width, self.height, self.stride);
        let mut png = Vec::new();
        surface
            .map_err(|e| e.to_string())?
            .write_to_png(&mut png)
            .map_err(|e| e.to_string())?;
        Ok(glib::base64_encode(&png).into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    /// Otherwise the pictures of agents that gave up would hold up everybody after them.
    #[test]
    fn a_look_that_waited_too_long_for_its_turn_is_not_drawn() {
        let look = Look::default();
        let limit = Duration::from_millis(20);
        assert!(look.wait_for_turn(limit).is_ok());
        let turn = lock(&look.turn);
        thread::scope(|scope| {
            let late = scope.spawn(|| look.wait_for_turn(limit).map(drop));
            thread::sleep(limit * 5);
            drop(turn);
            assert_eq!(late.join().expect("ends"), Err(BUSY.to_owned()));
        });
        assert!(look.wait_for_turn(limit).is_ok(), "the next one has its turn");
    }

    /// A page of 100 x 100 px, red from x 20 on, as WebKit gives it.
    #[test]
    fn a_picture_is_cut_to_the_design_and_is_a_png() {
        let page = ImageSurface::create(Format::ARgb32, 100, 100).expect("creates");
        let context = Context::new(&page).expect("draws");
        context.set_source_rgb(1.0, 0.0, 0.0);
        context.rectangle(20.0, 0.0, 80.0, 100.0);
        context.fill().expect("fills");
        let crop = Crop {
            x: -5.0,
            y: 0.0,
            w: 20.0,
            h: 10.0,
            scale: 1.5,
        };
        let pixels = Pixels::cut(&page, crop, 1).expect("cuts");
        assert_eq!(
            (pixels.width, pixels.height),
            (30, 15),
            "the page is already moved and scaled"
        );

        let png = glib::base64_decode(&pixels.png().expect("writes"));
        let mut read = ImageSurface::create_from_png(&mut &png[..]).expect("is a PNG");
        assert_eq!((read.width(), read.height()), (30, 15));
        let data = read.data().expect("only used here");
        let red = |x: usize| (data[x * 4 + 2], data[x * 4]);
        assert_eq!((red(19), red(20)), ((0, 0), (255, 0)));
    }

    /// The page is whole pixels, and the design at its scale may be a part of a pixel larger.
    #[test]
    fn a_page_that_is_a_little_too_small_has_no_black_edge() {
        let page = ImageSurface::create(Format::ARgb32, 100, 10).expect("creates");
        let context = Context::new(&page).expect("draws");
        context.set_source_rgb(1.0, 1.0, 1.0);
        context.paint().expect("fills");
        let crop = Crop {
            x: 0.0,
            y: 0.0,
            w: 101.0,
            h: 10.0,
            scale: 1.0,
        };
        let pixels = Pixels::cut(&page, crop, 1).expect("cuts");
        assert_eq!((pixels.width, pixels.data[100 * 4]), (101, 255));
    }

    /// Red on the left and blue on the right, 40 x 20 px, for a page to put behind glass.
    #[test]
    fn a_picture_for_behind_glass_is_smaller_and_in_the_order_of_a_canvas() {
        let page = ImageSurface::create(Format::ARgb32, 100, 100).expect("creates");
        let context = Context::new(&page).expect("draws");
        for (x, red, blue) in [(0.0, 1.0, 0.0), (20.0, 0.0, 1.0)] {
            context.set_source_rgb(red, 0.0, blue);
            context.rectangle(x, 0.0, 20.0, 20.0);
            context.fill().expect("fills");
        }
        let crop = Crop {
            x: 0.0,
            y: 0.0,
            w: 40.0,
            h: 20.0,
            scale: 1.0,
        };
        let bytes = Pixels::cut(&page, crop, 4).expect("cuts").for_page();
        let (width, pixels) = bytes.split_at(4);
        assert_eq!((width, pixels.len()), (&[10, 0, 0, 0][..], 10 * 5 * 4));
        assert_eq!(
            (&pixels[..4], &pixels[36..40]),
            (&[255, 0, 0, 255][..], &[0, 0, 255, 255][..])
        );
    }

    #[test]
    fn a_design_a_thousand_times_wider_than_high_still_has_a_picture() {
        let page = ImageSurface::create(Format::ARgb32, 100, 100).expect("creates");
        let crop = Crop {
            x: 0.0,
            y: 0.0,
            w: 1e7,
            h: 64.0,
            scale: 1568.0 / 1e7,
        };
        let pixels = Pixels::cut(&page, crop, 1).expect("cuts");
        assert_eq!((pixels.width, pixels.height), (1568, 1));
    }
}
