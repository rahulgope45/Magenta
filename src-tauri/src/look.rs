//! Pictures for agents, for the list of designs and for files. A hidden window draws and measures the design, and is closed right after.
//!
//! Hidden, so that the user sees nothing of it, and a window of its own, because the canvas shows only a part of the
//! design at the size the user chose. It can take 175 MB, so there is never more than one.

use crate::{
    MAIN,
    pictures::{kind, shrink},
    state::Sight,
};
use cairo::{Context, Extend, Format, ImageSurface};
use gdk_pixbuf::{Colorspace, Pixbuf};
use magenta_agent::{Answer, Reply};
use magenta_core::{Area, Beyond, Crop, Doc, Drawing, Findings, Id, Places};
use magenta_store::Pictures;
use serde::Serialize;
use std::{
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicU64, Ordering},
        mpsc::{self, Sender},
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State as Managed, WebviewUrl, WebviewWindow, WebviewWindowBuilder, ipc::Response};
use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt, gio::Cancellable, glib};

/// Together with `TURN_TIME` well within the 30 s that `magenta-mcp` waits for an answer.
const DRAW_TIME: Duration = Duration::from_secs(10);

/// Nothing gives up on an export, and it can have forty times as many pixels.
const EXPORT_TIME: Duration = Duration::from_secs(30);

/// After this long, the agent would be gone before its picture is ready.
const TURN_TIME: Duration = Duration::from_secs(15);

const BUSY: &str = "Magenta is busy with other pictures. Wait a moment before you try again.";

const NOTHING_TO_SEE: &str = "There is nothing to see in this, so there is nothing to export.";

const TOO_SLOW: &str = "Magenta could not draw this in time. Try again, with fewer parts if there are several, or ask the user to look at its window.";

/// How many characters of an answer say where layers are. That is about 300 layers, and as much for an agent as two pictures.
const MAX_PLACES: usize = 12_000;

/// The most tokens in an answer without its findings. Claude Code refuses 25,000, and fifty findings take up to 4,000.
const MAX_TOKENS: f64 = 20_000.0;

/// A picture takes an agent one token for each square with this side, in pixels.
const TOKEN_SIDE: f64 = 28.0;

/// The numbers of the layers are short, so a token has fewer characters than in words.
const PLACES_PER_TOKEN: f64 = 1.9;

/// How many characters can say where layers are, next to these pictures. Several large ones leave less than usual.
fn room_for_places(crops: &[Crop]) -> usize {
    let squares = |side: f64, scale: f64| (side * scale / TOKEN_SIDE).ceil();
    let pictures: f64 = crops
        .iter()
        .map(|crop| squares(crop.w, crop.scale) * squares(crop.h, crop.scale))
        .sum();
    MAX_PLACES.min(((MAX_TOKENS - pictures).max(0.0) * PLACES_PER_TOKEN) as usize)
}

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
    doc: Doc,
    view: View,
    measured: Option<Measured>,
    /// Those that are ready, as PNGs, when there is more than one. The page goes on with the next part.
    ready: Vec<Vec<u8>>,
    /// How light each pixel is with white behind the design, for a picture that is taken over black after that.
    over_white: Option<Vec<u8>>,
    done: Sender<Result<Made, String>>,
}

/// What the page made of a design.
enum Made {
    Picture(Pixels),
    /// The text of an SVG.
    Vector(String),
}

impl Made {
    fn picture(self) -> Result<Pixels, String> {
        match self {
            Self::Picture(pixels) => Ok(pixels),
            Self::Vector(_) => Err(failed("it is not a picture")),
        }
    }
}

/// What came out of a job. Of several pictures, `made` is the last one.
struct Drawn {
    made: Made,
    measured: Measured,
    ready: Vec<Vec<u8>>,
}

/// What the picture is for.
#[derive(Clone)]
enum View {
    /// An agent, which also wants to know what may be wrong. A picture of each of these nodes, or one of everything.
    Agent(Vec<String>),
    /// The list of designs.
    Card,
    /// A file: only this node and what is in it, if there is one.
    File(Option<String>, Export),
}

/// How a design is exported, with how many times as large as it is.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Export {
    Png(u8),
    Jpeg(u8),
    /// It has no size of its own: it is drawn as large as one wants.
    Svg,
}

impl View {
    /// What is behind the design, as CSS has it.
    fn background(&self) -> &'static str {
        match self {
            Self::Agent(_) | Self::Card => "#ecece8",
            Self::File(_, Export::Png(_) | Export::Svg) => "transparent",
            // It has nothing to see through.
            Self::File(_, Export::Jpeg(_)) => "#ffffff",
        }
    }

    fn time(&self) -> Duration {
        match self {
            Self::Agent(_) | Self::Card => DRAW_TIME,
            Self::File(..) => EXPORT_TIME,
        }
    }

    fn layer(&self) -> Layer {
        match self {
            Self::File(_, Export::Png(_)) => Layer::Clear,
            _ => Layer::Solid,
        }
    }
}

/// Whether a picture can be seen through where there is nothing.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Layer {
    Solid,
    Clear,
}

impl Layer {
    fn format(self) -> Format {
        match self {
            Self::Solid => Format::Rgb24,
            Self::Clear => Format::ARgb32,
        }
    }

    fn options(self) -> SnapshotOptions {
        match self {
            Self::Solid => SnapshotOptions::NONE,
            Self::Clear => SnapshotOptions::TRANSPARENT_BACKGROUND,
        }
    }
}

/// What the page of the hidden window has to draw.
#[derive(Serialize)]
pub struct Task {
    /// Everything, also when one node is asked for: its size and its background can come from any other.
    doc: Doc,
    /// Only this one is in the picture, without what is around it.
    alone: Option<String>,
    background: &'static str,
    /// Whether it is for a file, which has no room around the design.
    file: bool,
    /// Whether to write it as an SVG, for `look_vector`, and not to show it for a picture.
    vector: bool,
    /// Whether to measure where each layer is in the frame around it, and where the letters are.
    places: bool,
}

struct Measured {
    /// One for each picture, and at least one.
    parts: Vec<Part>,
    /// Not for the list of designs.
    checked: Option<Checked>,
}

struct Checked {
    findings: Findings,
    places: Places,
    /// Kept for the texts that need a picture to be checked.
    drawing: Drawing,
}

/// What the page does after it has measured the design.
#[derive(Serialize)]
pub struct Next {
    /// In this order.
    pictures: Vec<Part>,
}

/// One picture to show.
#[derive(Clone, Serialize)]
struct Part {
    /// The part of the design.
    crop: Crop,
    /// Texts to leave out of a picture for `look_words`, if any.
    unclear: Vec<Id>,
}

/// The text of the answer.
#[derive(Serialize)]
struct Seen<'a> {
    design: &'a str,
    shown: Shown<'a>,
    #[serde(flatten)]
    findings: Findings,
    #[serde(flatten)]
    places: Places,
}

/// What the pictures show: one part, or one for each node.
#[derive(Serialize)]
#[serde(untagged)]
enum Shown<'a> {
    One(Crop),
    Each(Vec<Named<'a>>),
}

#[derive(Serialize)]
struct Named<'a> {
    id: &'a str,
    #[serde(flatten)]
    crop: Crop,
}

impl Job {
    /// Of the picture that the page works on.
    fn crop(&self) -> Result<Crop, String> {
        let measured = self.measured.as_ref().ok_or("Send the measurements first")?;
        let part = measured.parts.get(self.ready.len());
        part.map(|part| part.crop)
            .ok_or_else(|| "There are no more pictures to take".to_owned())
    }

    fn is_last(&self) -> bool {
        self.measured
            .as_ref()
            .is_none_or(|measured| self.ready.len() + 1 >= measured.parts.len())
    }
}

impl Look {
    /// Draws a design and says what may be wrong with it. Waits for its turn, and for the window.
    pub fn take(&self, app: &AppHandle, sight: Sight) -> Reply {
        let Drawn { made, measured, ready } = self.draw(app, sight.doc, View::Agent(sight.ids.clone()))?;
        let last = made.picture()?.png().map_err(|e| failed(&e))?;
        let pictures = ready.iter().chain([&last]).map(|png| glib::base64_encode(png).into());
        let checked = measured.checked.ok_or_else(|| failed("it was not checked"))?;
        let seen = Seen {
            design: sight.design.as_str(),
            shown: match (&sight.ids[..], &measured.parts[..]) {
                ([] | [_], [part, ..]) => Shown::One(part.crop),
                (ids, parts) => Shown::Each(
                    ids.iter()
                        .zip(parts)
                        .map(|(id, part)| Named { id, crop: part.crop })
                        .collect(),
                ),
            },
            findings: checked.findings.settled(),
            places: checked.places,
        };
        Ok(Answer {
            text: serde_json::to_string(&seen).map_err(|e| e.to_string())?,
            pictures: pictures.collect(),
        })
    }

    /// Draws a design for the list, as a PNG.
    pub fn card(&self, app: &AppHandle, doc: Doc) -> Result<Vec<u8>, String> {
        let drawn = self.draw(app, doc, View::Card)?;
        drawn.made.picture()?.png().map_err(|e| failed(&e))
    }

    /// Draws a design, or one node of it, as a file.
    pub fn export(&self, app: &AppHandle, sight: Sight, export: Export) -> Result<Vec<u8>, String> {
        let id = sight.ids.into_iter().next();
        let drawn = self.draw(app, sight.doc, View::File(id, export))?;
        match (drawn.made, export) {
            (Made::Vector(text), _) => Ok(text.into_bytes()),
            (Made::Picture(pixels), Export::Jpeg(_)) => pixels.jpeg(),
            (Made::Picture(pixels), Export::Png(_) | Export::Svg) => pixels.png(),
        }
        .map_err(|e| failed(&e))
    }

    fn draw(&self, app: &AppHandle, doc: Doc, view: View) -> Result<Drawn, String> {
        let _turn = self.wait_for_turn(TURN_TIME)?;
        let time = view.time();
        let label = format!("{LABEL}{}", self.count.fetch_add(1, Ordering::Relaxed));
        let (done, drawn) = mpsc::channel();
        *lock(&self.job) = Some(Job {
            window: label.clone(),
            doc,
            view,
            measured: None,
            ready: Vec::new(),
            over_white: None,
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
        let Ok(made) = drawn.recv_timeout(time) else {
            if let Some(window) = app.get_webview_window(&label) {
                end_page(&window);
            }
            return Err(TOO_SLOW.to_owned());
        };
        let made = made?;
        let job = lock(&self.job).take();
        let (measured, ready) = job.map(|job| (job.measured, job.ready)).unwrap_or_default();
        let measured = measured.ok_or_else(|| failed("it was not measured"))?;
        Ok(Drawn { made, measured, ready })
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

#[tauri::command(async)]
pub fn look_design(window: WebviewWindow, look: Managed<'_, Look>) -> Result<Task, String> {
    look.job(&window, |job| {
        Ok(Task {
            doc: job.doc.clone(),
            alone: match &job.view {
                View::File(id, _) => id.clone(),
                View::Agent(_) | View::Card => None,
            },
            background: job.view.background(),
            file: matches!(job.view, View::File(..)),
            vector: matches!(job.view, View::File(_, Export::Svg)),
            places: matches!(job.view, View::Agent(_)),
        })
    })
}

/// Checks the design, and says which part of it to show.
#[tauri::command(async)]
pub fn look_measured(
    window: WebviewWindow,
    look: Managed<'_, Look>,
    drawing: Drawing,
    beyond: Beyond,
) -> Result<Next, String> {
    // A copy, so that a picture that takes too long can be given up while this still runs.
    let (doc, view) = look.job(&window, |job| Ok((job.doc.clone(), job.view.clone())))?;
    let parts: Vec<Option<String>> = match &view {
        View::Agent(ids) if !ids.is_empty() => ids.iter().cloned().map(Some).collect(),
        _ => vec![None],
    };
    let (crops, checked) = match view {
        View::Agent(ids) => {
            let crops = parts.iter().map(|id| doc.crop(id.as_deref(), &drawing));
            let crops: Vec<Crop> = crops.collect::<Result<_, _>>().map_err(|e| e.to_string())?;
            let findings = doc.check(&ids, &drawing).map_err(|e| e.to_string())?;
            let places = doc.places(&ids, &drawing, room_for_places(&crops));
            let places = places.map_err(|e| e.to_string())?;
            let checked = Checked {
                findings,
                places,
                drawing,
            };
            (crops, Some(checked))
        }
        View::Card => (vec![doc.card(&drawing).map_err(|e| e.to_string())?], None),
        View::File(id, export) => {
            let area = doc.exported(id.as_deref(), &drawing, &beyond);
            let area = area.map_err(|_| NOTHING_TO_SEE.to_owned());
            let crop = area.and_then(|area| match export {
                Export::Png(scale) | Export::Jpeg(scale) => area.picture(scale),
                Export::Svg => Ok(area.whole()),
            });
            // Said as it is. What the page says goes behind "could not draw this".
            let crop = crop.inspect_err(|error| {
                let _ = look.job(&window, |job| {
                    job.done.send(Err(error.clone())).map_err(|e| e.to_string())
                });
            })?;
            (vec![crop], None)
        }
    };
    // Each text is looked at in the first picture that has it.
    let mut unclear = checked
        .as_ref()
        .map(|checked| checked.findings.unclear())
        .unwrap_or_default();
    let pictures = parts.iter().zip(&crops).map(|(id, crop)| {
        let own = doc.only_in(id.as_deref(), &unclear);
        unclear.retain(|id| !own.contains(id));
        Part {
            crop: *crop,
            unclear: own,
        }
    });
    let parts: Vec<Part> = pictures.collect();
    let next = Next {
        pictures: parts.clone(),
    };
    look.job(&window, |job| {
        job.measured = Some(Measured { parts, checked });
        Ok(next)
    })
}

/// Checks the contrast of the texts that the page has just left out, now that what is behind them can be seen.
/// The page is `shrink` times smaller by then.
#[tauri::command(async)]
pub fn look_words(window: WebviewWindow, look: Managed<'_, Look>, shrink: u8) -> Result<(), String> {
    let pixels = small_picture(&window, &look, shrink)?;
    look.job(&window, |job| {
        let (crop, at) = (job.crop()?, job.ready.len());
        let measured = job.measured.as_mut().ok_or("Send the measurements first")?;
        let hidden = &measured.parts[at].unclear;
        let Checked { findings, drawing, .. } =
            measured.checked.as_mut().ok_or("Nothing is checked in this picture")?;
        job.doc.check_on_picture(findings, drawing, hidden, |area, without| {
            pixels.of(area, without, crop)
        });
        Ok(())
    })
}

/// Takes the picture, now that the page shows it. Of one that is not the last, it is taken when this answers, so that the
/// page can show the next.
#[tauri::command(async)]
pub fn look_ready(window: WebviewWindow, look: Managed<'_, Look>) -> Result<(), String> {
    if !look.job(&window, |job| Ok(job.is_last()))? {
        let png = small_picture(&window, &look, 1)?.png().map_err(|e| failed(&e))?;
        return look.job(&window, |job| {
            job.ready.push(png);
            Ok(())
        });
    }
    let (crop, layer, white, done) = look.job(&window, |job| {
        Ok((job.crop()?, job.view.layer(), job.over_white.take(), job.done.clone()))
    })?;
    snapshot(&window, crop, layer, move |pixels| {
        let pixels = pixels.map(|pixels| match white {
            Some(white) => pixels.cleared(&white),
            None => pixels,
        });
        // Nobody waits any more when it took too long.
        let _ = done.send(pixels.map(Made::Picture));
    })
}

/// Keeps what the page shows with white behind the design. It has black there when `look_ready` is called.
#[tauri::command(async)]
pub fn look_over_white(window: WebviewWindow, look: Managed<'_, Look>) -> Result<(), String> {
    let white = small_picture(&window, &look, 1)?.greens();
    look.job(&window, |job| {
        job.over_white = Some(white);
        Ok(())
    })
}

/// Takes the text of an SVG.
#[tauri::command(async)]
pub fn look_vector(window: WebviewWindow, look: Managed<'_, Look>, text: String) -> Result<(), String> {
    look.job(&window, |job| {
        job.done.send(Ok(Made::Vector(text))).map_err(|e| e.to_string())
    })
}

/// A picture of the design as an address that holds all of it, for in an SVG.
#[tauri::command(async)]
pub fn look_photo(pictures: Managed<'_, Arc<Pictures>>, file: String) -> Result<String, String> {
    let bytes = pictures.small(&file, shrink).map_err(|e| e.to_string())?;
    Ok(format!("data:{};base64,{}", kind(&bytes), glib::base64_encode(&bytes)))
}

/// What the page shows so far, as the width of the picture and its pixels: red, green, blue and alpha. The page puts it
/// behind glass, because WebKit leaves `backdrop-filter` out of pictures. The page is that many times smaller by then.
#[tauri::command(async)]
pub fn look_behind(window: WebviewWindow, look: Managed<'_, Look>, shrink: u8) -> Result<Response, String> {
    Ok(Response::new(small_picture(&window, &look, shrink)?.for_page()))
}

fn small_picture(window: &WebviewWindow, look: &Look, shrink: u8) -> Result<Pixels, String> {
    let (mut crop, layer) = look.job(window, |job| Ok((job.crop()?, job.view.layer())))?;
    crop.scale /= f64::from(shrink.max(1));
    let (done, drawn) = mpsc::channel();
    snapshot(window, crop, layer, move |pixels| {
        // As above.
        let _ = done.send(pixels);
    })?;
    drawn.recv_timeout(DRAW_TIME).map_err(|_| TOO_SLOW.to_owned())?
}

/// Sends a picture of the page. WebKit takes it on the main thread, which goes on meanwhile.
fn snapshot(
    window: &WebviewWindow,
    crop: Crop,
    layer: Layer,
    done: impl FnOnce(Result<Pixels, String>) + Send + 'static,
) -> Result<(), String> {
    let take = move |view: tauri::webview::PlatformWebview| {
        let taken = move |surface: Result<cairo::Surface, glib::Error>| {
            let pixels = surface.map_err(|e| failed(&e.to_string()));
            done(pixels.and_then(|surface| Pixels::cut(surface, crop, layer).map_err(|e| failed(&e.to_string()))));
        };
        let region = SnapshotRegion::FullDocument;
        view.inner()
            .snapshot(region, layer.options(), None::<&Cancellable>, taken);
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
    layer: Layer,
    data: Vec<u8>,
}

/// Out of 100. More makes the file much larger, and nobody sees it.
const JPEG_QUALITY: &str = "92";

/// About as many pixels as are compared with one text.
const MAX_PIXELS: usize = 4_000;

impl Pixels {
    /// The part of the page with the design. A page is never captured smaller than its window.
    fn cut(page: cairo::Surface, crop: Crop, layer: Layer) -> Result<Self, cairo::Error> {
        let side = |length: f64| (length * crop.scale).round().max(1.0) as i32;
        let (width, height) = (side(crop.w), side(crop.h));
        let mut cut = ImageSurface::create(layer.format(), width, height)?;
        let context = Context::new(&cut)?;
        context.set_source_surface(&page, 0.0, 0.0)?;
        // Goes on with the colors at the edge, where the page is a part of a pixel too small.
        context.source().set_extend(Extend::Pad);
        context.paint()?;
        drop(context);
        // It can be 250 MB, and so is each of the next two.
        drop(page);
        let stride = cut.stride();
        let data = cut.data().map_err(|_| cairo::Error::SurfaceFinished)?.to_vec();
        Ok(Self {
            width,
            height,
            stride,
            layer,
            data,
        })
    }

    /// The colors in a part of the design, of which this picture shows `crop`, but not those in the boxes `without`. Of a
    /// large part only some, which is as good.
    fn of(&self, area: Area, without: &[Area], crop: Crop) -> Vec<[u8; 3]> {
        let (width, height) = (f64::from(self.width), f64::from(self.height));
        let (across, down) = (width / crop.w, height / crop.h);
        // Whole pixels, and at least one.
        let part = |start: f64, length: f64, scale: f64, all: f64| {
            let from = (start * scale).floor().clamp(0.0, all) as usize;
            from..((start + length) * scale).ceil().clamp(0.0, all) as usize
        };
        let columns = part(area.x - crop.x, area.w, across, width);
        let rows = part(area.y - crop.y, area.h, down, height);
        let step = (columns.len() * rows.len()).div_ceil(MAX_PIXELS).isqrt().max(1);
        let stride = self.stride.unsigned_abs() as usize;
        let pixel = |x: usize, y: usize| match self.data.get(y * stride + x * 4..)? {
            [blue, green, red, ..] => Some([*red, *green, *blue]),
            _ => None,
        };
        let places = rows
            .step_by(step)
            .flat_map(|y| columns.clone().step_by(step).map(move |x| (x, y)));
        let is_left_out = |&(x, y): &(usize, usize)| {
            let (x, y) = (crop.x + (x as f64 + 0.5) / across, crop.y + (y as f64 + 0.5) / down);
            let holds = |area: &Area| (area.x..area.x + area.w).contains(&x) && (area.y..area.y + area.h).contains(&y);
            without.iter().any(holds)
        };
        let places = places.filter(|place| !is_left_out(place));
        places.filter_map(|(x, y)| pixel(x, y)).collect()
    }

    /// As a page can put them on a canvas, after four bytes with the width. Cairo has blue first, and nothing for alpha when the picture
    /// is solid.
    fn for_page(self) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(4 + self.data.len());
        bytes.extend(self.width.cast_unsigned().to_le_bytes());
        for [blue, green, red, alpha] in self.data.as_chunks().0 {
            let alpha = if self.layer == Layer::Clear { *alpha } else { u8::MAX };
            bytes.extend([*red, *green, *blue, alpha]);
        }
        bytes
    }

    /// Only the green of each pixel. All of it could be 250 MB.
    fn greens(&self) -> Vec<u8> {
        self.data.iter().skip(1).step_by(4).copied().collect()
    }

    /// The same picture with nothing behind it, when this one has black there and the other one, of which these are the
    /// greens, has white. Where they are the same, one cannot see through it.
    fn cleared(mut self, white: &[u8]) -> Self {
        for (pixel, white) in self.data.as_chunks_mut::<4>().0.iter_mut().zip(white) {
            let [blue, green, red, alpha] = pixel;
            // No color can be more than its opacity, which a rounded one could.
            *alpha = (u8::MAX - white.saturating_sub(*green))
                .max(*blue)
                .max(*green)
                .max(*red);
        }
        self
    }

    fn png(self) -> Result<Vec<u8>, String> {
        let surface =
            ImageSurface::create_for_data(self.data, self.layer.format(), self.width, self.height, self.stride);
        let mut png = Vec::new();
        surface
            .map_err(|e| e.to_string())?
            .write_to_png(&mut png)
            .map_err(|e| e.to_string())?;
        Ok(png)
    }

    /// Red, green and blue of each pixel, without a fourth byte. In the place of what was there: a copy could be 200 MB.
    fn colors(self) -> Vec<u8> {
        let mut colors = self.data;
        let count = colors.len() / 4;
        for pixel in 0..count {
            let [blue, green, red] = [0, 1, 2].map(|part| colors[pixel * 4 + part]);
            colors[pixel * 3..pixel * 3 + 3].copy_from_slice(&[red, green, blue]);
        }
        colors.truncate(count * 3);
        colors
    }

    fn jpeg(self) -> Result<Vec<u8>, String> {
        let (width, height) = (self.width, self.height);
        let (bytes, across) = (glib::Bytes::from_owned(self.colors()), width * 3);
        let pixels = Pixbuf::from_bytes(&bytes, Colorspace::Rgb, false, 8, width, height, across);
        let written = pixels.save_to_bufferv("jpeg", &[("quality", JPEG_QUALITY)]);
        written.map_err(|e| e.message().to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use cairo::Surface;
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
        let pixels = Pixels::cut(Surface::clone(&page), crop, Layer::Solid).expect("cuts");
        assert_eq!(
            (pixels.width, pixels.height),
            (30, 15),
            "the page is already moved and scaled"
        );

        let png = pixels.png().expect("writes");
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
        let pixels = Pixels::cut(Surface::clone(&page), crop, Layer::Solid).expect("cuts");
        assert_eq!((pixels.width, pixels.data[100 * 4]), (101, 255));
    }

    /// Red on the left and blue on the right, 40 x 20 px, for a page to put behind glass.
    #[test]
    fn a_picture_for_behind_glass_is_in_the_order_of_a_canvas() {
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
        let bytes = Pixels::cut(Surface::clone(&page), crop, Layer::Solid)
            .expect("cuts")
            .for_page();
        let (width, pixels) = bytes.split_at(4);
        assert_eq!((width, pixels.len()), (&[40, 0, 0, 0][..], 40 * 20 * 4));
        assert_eq!(
            (&pixels[..4], &pixels[156..160]),
            (&[255, 0, 0, 255][..], &[0, 0, 255, 255][..])
        );
    }

    /// The left half is empty, and the right half is red at half strength.
    fn half_red(layer: Layer) -> Pixels {
        let page = ImageSurface::create(Format::ARgb32, 100, 100).expect("creates");
        let context = Context::new(&page).expect("draws");
        if layer == Layer::Solid {
            // The page has it white then.
            context.set_source_rgb(1.0, 1.0, 1.0);
            context.paint().expect("paints");
        }
        context.set_source_rgba(1.0, 0.0, 0.0, 0.5);
        context.rectangle(50.0, 0.0, 50.0, 100.0);
        context.fill().expect("fills");
        let (x, y, w, h, scale) = (0.0, 0.0, 100.0, 50.0, 1.0);
        Pixels::cut(Surface::clone(&page), Crop { x, y, w, h, scale }, layer).expect("cuts")
    }

    #[test]
    fn a_png_can_be_seen_through_where_there_is_nothing() {
        let png = half_red(Layer::Clear).png().expect("writes");
        // Not read with `Pixbuf`, which starts another program. That holds the locks of other tests for a moment.
        let mut read = ImageSurface::create_from_png(&mut &png[..]).expect("is a PNG");
        assert_eq!(read.format(), Format::ARgb32);
        let data = read.data().expect("only used here");
        let pixel = |x: usize| &data[x * 4..x * 4 + 4];
        assert_eq!((pixel(10)[3], pixel(90)), (0, &[0, 0, 128, 128][..]));
        drop(data);
        let behind_glass = half_red(Layer::Clear).for_page();
        assert_eq!(
            behind_glass[4 + 90 * 4..][..4],
            [128, 0, 0, 128],
            "as the page expects it"
        );
    }

    /// Nothing, red at half strength, and solid blue.
    #[test]
    fn a_picture_over_white_and_one_over_black_make_one_with_nothing_behind_it() {
        let over = |behind: f64| {
            let page = ImageSurface::create(Format::ARgb32, 3, 1).expect("creates");
            let context = Context::new(&page).expect("draws");
            context.set_source_rgb(behind, behind, behind);
            context.paint().expect("paints");
            for (x, color, opacity) in [(1.0, [1.0, 0.0, 0.0], 0.5), (2.0, [0.0, 0.0, 1.0], 1.0)] {
                context.set_source_rgba(color[0], color[1], color[2], opacity);
                context.rectangle(x, 0.0, 1.0, 1.0);
                context.fill().expect("fills");
            }
            let (x, y, w, h, scale) = (0.0, 0.0, 3.0, 1.0, 1.0);
            Pixels::cut(Surface::clone(&page), Crop { x, y, w, h, scale }, Layer::Clear).expect("cuts")
        };
        let clear = over(0.0).cleared(&over(1.0).greens());
        assert_eq!(clear.data, [0, 0, 0, 0, 0, 0, 128, 128, 255, 0, 0, 255]);
    }

    #[test]
    fn a_jpeg_gets_the_colors_in_its_own_order() {
        let pixels = half_red(Layer::Solid);
        let count = usize::try_from(pixels.width * pixels.height).expect("has a size");
        let colors = pixels.colors();
        assert_eq!(colors.len(), count * 3);
        assert_eq!(colors[10 * 3..][..3], [255, 255, 255]);
        assert_eq!(colors[(count - 1) * 3..], [255, 127, 127]);
    }

    /// Red on the left and blue on the right, in a picture at half the size of the design.
    #[test]
    fn the_colors_in_a_part_of_the_design_are_found_in_its_picture() {
        let page = ImageSurface::create(Format::ARgb32, 500, 100).expect("creates");
        let context = Context::new(&page).expect("draws");
        for (x, red, blue) in [(0.0, 1.0, 0.0), (250.0, 0.0, 1.0)] {
            context.set_source_rgb(red, 0.0, blue);
            context.rectangle(x, 0.0, 250.0, 100.0);
            context.fill().expect("fills");
        }
        let crop = Crop {
            x: -100.0,
            y: 50.0,
            w: 1_000.0,
            h: 200.0,
            scale: 0.5,
        };
        let pixels = Pixels::cut(Surface::clone(&page), crop, Layer::Solid).expect("cuts");
        let colors = |x: f64, w: f64| pixels.of(Area { x, y: 60.0, w, h: 20.0 }, &[], crop);
        assert_eq!(colors(0.0, 40.0), vec![[255, 0, 0]; 20 * 10]);
        assert_eq!(colors(400.0, 1.0), vec![[0, 0, 255]; 10]);
        assert_eq!(colors(2_000.0, 40.0), Vec::<[u8; 3]>::new(), "not in the picture");
        let all = colors(-100.0, 1_000.0);
        assert!((1_000..=2 * MAX_PIXELS).contains(&all.len()), "{}", all.len());
        assert_eq!(all.iter().filter(|color| **color == [255, 0, 0]).count() * 2, all.len());
        // From 400 on it is blue.
        let box_at = |x: f64, w: f64| Area {
            x,
            y: 50.0,
            w,
            h: 200.0,
        };
        let left = pixels.of(box_at(380.0, 40.0), &[box_at(300.0, 100.0)], crop);
        assert_eq!(left, vec![[0, 0, 255]; 10 * 100]);
        let both = [box_at(300.0, 100.0), box_at(400.0, 100.0)];
        assert_eq!(pixels.of(box_at(380.0, 40.0), &both, crop), Vec::<[u8; 3]>::new());
    }

    #[test]
    fn many_large_pictures_leave_less_room_for_where_layers_are() {
        let crop = |w: f64, h: f64| Crop {
            x: 0.0,
            y: 0.0,
            w,
            h,
            scale: 2.0,
        };
        let (square, wide) = (crop(784.0, 784.0), crop(784.0, 450.0));
        assert_eq!(room_for_places(&[square]), MAX_PLACES);
        assert_eq!(room_for_places(&[wide; 6]), MAX_PLACES);
        let room = room_for_places(&[square; 6]);
        assert!((1_500..3_000).contains(&room), "{room}");
        // Pictures, layers and findings together, for what Claude Code takes.
        assert!(6 * 56 * 56 + room * 31 / 60 + 4_000 < 25_000);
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
        let pixels = Pixels::cut(Surface::clone(&page), crop, Layer::Solid).expect("cuts");
        assert_eq!((pixels.width, pixels.height), (1568, 1));
    }
}
