//! Makes the small copies of pictures, and gives them to the window at an address of their own: `picture://localhost/<name>`.
//!
//! The canvas never gets an original. Four photos of 24 megapixels took 370 MB there, and small ones take 50.

use crate::{commands::with, export::in_flatpak, state::State};
use gdk_pixbuf::{Pixbuf, PixbufLoader, prelude::PixbufLoaderExt};
use magenta_core::{is_picture_name, new_layers};
use magenta_store::{Pictures, read_picture};
use serde_json::Value;
use std::{
    collections::HashMap,
    mem,
    path::Path,
    sync::{Arc, Mutex, PoisonError},
    thread,
};
use tauri::{
    AppHandle, Manager, UriSchemeResponder,
    http::{Request, Response, StatusCode, header},
};
use webkit2gtk::glib;

/// The longest side of a small copy, in pixels. Enough for a photo across a page on a sharp screen.
const SMALL: i32 = 2_000;

const MAX_PIXELS: i64 = 100_000_000;

/// The small copy of a picture, upright, and without the motion of an animated one. It is a JPEG if the original is,
/// or a PNG for sharp edges and what can be seen through.
///
/// # Errors
/// Says why the file cannot be read.
pub fn shrink(file: &Path) -> Result<Vec<u8>, String> {
    let (format, width, height) = Pixbuf::file_info(file).ok_or("This computer cannot open it.")?;
    if i64::from(width) * i64::from(height) > MAX_PIXELS {
        return Err("It has more than 100 megapixels.".to_owned());
    }
    let read = if width.max(height) > SMALL {
        Pixbuf::from_file_at_scale(file, SMALL, SMALL, true)
    } else {
        Pixbuf::from_file(file)
    };
    let read = read.map_err(|error| format!("{}.", error.message().trim_end_matches('.')))?;
    // The camera says which way was up.
    let small = read.apply_embedded_orientation().unwrap_or(read);
    let is_photo = format.name().is_some_and(|name| name != "png") && !small.has_alpha();
    let written = if is_photo {
        small.save_to_bufferv("jpeg", &[("quality", "88")])
    } else {
        small.save_to_bufferv("png", &[("compression", "3")])
    };
    written.map_err(|error| error.message().to_owned())
}

/// Keeps every picture that an agent names with the whole path of a file, and puts its short name in the operations.
/// What makes no sense stays as it is, so that the format can say what is allowed.
///
/// # Errors
/// Says which operation names a picture that cannot be used, and why.
pub fn keep_named(pictures: &Pictures, ops: &mut Value) -> Result<(), String> {
    // One photo is often in many frames, and each can be 50 MB.
    let mut kept: HashMap<String, String> = HashMap::new();
    let mut keep = |place: &str, picture: Option<&mut Value>| {
        let Some(Value::String(file)) = picture.and_then(|picture| picture.get_mut("file")) else {
            return Ok(());
        };
        if let Some(short) = kept.get(file) {
            file.clone_from(short);
            return Ok(());
        }
        let refused = |reason: String| format!("Operation {place}picture.file: {reason}");
        if Path::new(file).is_absolute() {
            let short = keep_file(pictures, Path::new(file)).map_err(refused)?;
            kept.insert(mem::replace(file, short.clone()), short);
        } else if is_picture_name(file) && !pictures.has(file) {
            return Err(refused(format!(
                "There is no picture called \"{file}\" yet. Use the whole path of the file."
            )));
        }
        Ok(())
    };
    new_layers(ops, |i, place, layer| {
        // The node of the operation itself needs no place.
        let place = if place == "node" {
            String::new()
        } else {
            format!("{place}: ")
        };
        keep(&format!("{i} (create): {place}"), layer.get_mut("picture"))
    })?;
    for (i, op) in ops.as_array_mut().into_iter().flatten().enumerate() {
        let Some(name) = op.get("op").and_then(Value::as_str).map(str::to_owned) else {
            continue;
        };
        keep(&format!("{i} ({name}): "), op.pointer_mut("/props/picture"))?;
    }
    Ok(())
}

/// Keeps a file from anywhere on this computer, and gives back its short name.
pub fn keep_file(pictures: &Pictures, path: &Path) -> Result<String, String> {
    let bytes = read_picture(path).map_err(|e| unreadable(path, e.to_string(), in_flatpak()))?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    pictures.keep(&name, &bytes, shrink).map_err(|e| e.to_string())
}

/// Says why a file cannot be read, for the user and for agents. In a Flatpak, one out of reach looks as if it was not there.
fn unreadable(path: &Path, error: String, in_flatpak: bool) -> String {
    if !in_flatpak || path.exists() {
        return error;
    }
    format!(
        "Magenta cannot see \"{}\". As a Flatpak it only reaches the folder with the designs, usually ~/Magenta. \
         Copy it there and use that file, or choose it with Image in the bar below, or paste it.",
        path.display()
    )
}

/// What a frame changes about its picture. It is done here, because `WebKit` applies a `filter` at the size of the layout and
/// enlarges what comes out, so that a photo is no longer sharp when it is zoomed or exported.
#[derive(Debug, PartialEq)]
struct Adjust {
    brightness: f32,
    contrast: f32,
    grayscale: f32,
}

/// How much of the light of a color is in its red, green and blue, as `grayscale()` in CSS has it.
const LIGHT: [f32; 3] = [0.2126, 0.7152, 0.0722];

impl Adjust {
    /// What an address such as `beach.jpg?brightness=1.2&grayscale=1` asks for. Nothing if that leaves the picture as it is.
    fn asked(query: Option<&str>) -> Result<Option<Self>, String> {
        let same = Self {
            brightness: 1.0,
            contrast: 1.0,
            grayscale: 0.0,
        };
        let mut asked = Self { ..same };
        for part in query.unwrap_or_default().split('&').filter(|part| !part.is_empty()) {
            let (name, value) = part.split_once('=').unwrap_or((part, ""));
            let (place, most) = match name {
                "brightness" => (&mut asked.brightness, 4.0),
                "contrast" => (&mut asked.contrast, 4.0),
                "grayscale" => (&mut asked.grayscale, 1.0),
                _ => return Err(format!("A picture has no \"{name}\".")),
            };
            let number = value.parse().ok().filter(|number| (0.0..=most).contains(number));
            *place = number.ok_or_else(|| format!("{part} is not from 0 to {most}."))?;
        }
        Ok((asked != same).then_some(asked))
    }

    /// The picture with other colors, in the same kind of file. In the order of `adjusted` in picture.ts and of the filter in an SVG.
    fn apply(&self, bytes: &[u8]) -> Result<Vec<u8>, String> {
        let picture = open(bytes)?;
        let (channels, row) = (picture.n_channels() as usize, picture.rowstride() as usize);
        let wide = picture.width() as usize * channels;
        let light: Vec<f32> = (0..=u8::MAX)
            .map(|value| {
                let lighter = (f32::from(value) * self.brightness).min(255.0);
                ((lighter - 127.5) * self.contrast + 127.5).clamp(0.0, 255.0)
            })
            .collect();
        let mut pixels = picture.read_pixel_bytes().to_vec();
        for line in pixels.chunks_mut(row) {
            let end = wide.min(line.len());
            for pixel in line[..end].chunks_exact_mut(channels) {
                let color = [0, 1, 2].map(|part| light[usize::from(pixel[part])]);
                let gray: f32 = color.iter().zip(LIGHT).map(|(part, light)| part * light).sum();
                for (part, value) in color.into_iter().enumerate() {
                    pixel[part] = (value + (gray - value) * self.grayscale).round() as u8;
                }
            }
        }
        let changed = Pixbuf::from_bytes(
            &glib::Bytes::from_owned(pixels),
            picture.colorspace(),
            picture.has_alpha(),
            picture.bits_per_sample(),
            picture.width(),
            picture.height(),
            picture.rowstride(),
        );
        let written = if kind(bytes) == "image/jpeg" {
            changed.save_to_bufferv("jpeg", &[("quality", "95")])
        } else {
            // It is not kept, so quick is better than small.
            changed.save_to_bufferv("png", &[("compression", "1")])
        };
        written.map_err(|error| error.message().to_owned())
    }
}

fn open(bytes: &[u8]) -> Result<Pixbuf, String> {
    let loader = PixbufLoader::new();
    let read = loader.write(bytes).and_then(|()| loader.close());
    read.map_err(|error| error.message().to_owned())?;
    loader.pixbuf().ok_or_else(|| "It is not a picture.".to_owned())
}

/// One changed photo at a time. The window asks for all of a page at once, and 20 of them took 460 MB together.
static TURN: Mutex<()> = Mutex::new(());

/// Answers the window's request for a picture, away from the main thread.
pub fn answer(pictures: Arc<Pictures>, request: &Request<Vec<u8>>, responder: UriSchemeResponder) {
    let name = name_in(request.uri().path());
    let adjust = Adjust::asked(request.uri().query());
    let picture = move || {
        let small = pictures.small(&name, shrink).map_err(|e| e.to_string())?;
        let Some(adjust) = adjust? else { return Ok(small) };
        let _turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
        adjust.apply(&small)
    };
    thread::spawn(move || responder.respond(response(picture())));
}

/// The same for the small picture of a design in the list, at `preview://localhost/<name>`.
pub fn answer_preview(app: AppHandle, request: &Request<Vec<u8>>, responder: UriSchemeResponder) {
    let name = name_in(request.uri().path());
    thread::spawn(move || {
        let state = app.state::<Mutex<State>>();
        responder.respond(response(with(&state, |state| state.preview(&name))));
    });
}

fn response(picture: Result<Vec<u8>, String>) -> Response<Vec<u8>> {
    match picture {
        Ok(bytes) => {
            let kind = kind(&bytes);
            let mut response = Response::new(bytes);
            let headers = response.headers_mut();
            headers.insert(header::CONTENT_TYPE, header::HeaderValue::from_static(kind));
            // The page reads where one can see through a photo. Only Magenta's own windows know this address.
            headers.insert(
                header::ACCESS_CONTROL_ALLOW_ORIGIN,
                header::HeaderValue::from_static("*"),
            );
            response
        }
        Err(error) => {
            let mut response = Response::new(error.into_bytes());
            *response.status_mut() = StatusCode::NOT_FOUND;
            response
        }
    }
}

/// What a small copy is, whatever its name says: that of a WebP is not one.
pub fn kind(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(b"\x89PNG") {
        "image/png"
    } else {
        "image/jpeg"
    }
}

/// The name in an address, where a space is written as `%20`. Empty if it makes no sense, which no picture is called.
fn name_in(path: &str) -> String {
    let name = glib::Uri::unescape_string(path.trim_start_matches('/'), None::<&str>);
    name.map(Into::into).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::turns;
    use gdk_pixbuf::Colorspace;
    use serde_json::json;
    use std::{env, fs, path::PathBuf, process};

    #[test]
    fn the_page_may_look_at_the_pixels_of_a_picture() {
        let found = response(Ok(b"\x89PNG".to_vec()));
        assert_eq!(found.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
    }

    /// A file of its own for one test, removed when the test ends.
    struct File(PathBuf);

    impl File {
        fn new(test: &str, bytes: &[u8]) -> Self {
            let path = env::temp_dir().join(format!("magenta-test-{}-{test}", process::id()));
            fs::write(&path, bytes).expect("writes");
            Self(path)
        }

        fn info(&self) -> (String, i32, i32) {
            let (format, width, height) = Pixbuf::file_info(&self.0).expect("is a picture");
            (format.name().expect("has a name").into(), width, height)
        }
    }

    impl Drop for File {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.0);
        }
    }

    fn picture(kind: &str, alpha: bool, (width, height): (i32, i32), options: &[(&str, &str)]) -> Vec<u8> {
        let picture = Pixbuf::new(Colorspace::Rgb, alpha, 8, width, height).expect("has room");
        picture.fill(0xd600_6c80);
        picture.save_to_bufferv(kind, options).expect("writes")
    }

    fn shrunk(test: &str, bytes: &[u8]) -> (String, i32, i32) {
        let small = shrink(&File::new(test, bytes).0).expect("reads");
        File::new(&format!("{test}-small"), &small).info()
    }

    #[test]
    fn a_large_picture_gets_smaller_and_a_small_one_keeps_its_size() {
        let _turn = turns::starts_programs();
        let of = |kind, size| picture(kind, false, size, &[]);
        assert_eq!(
            shrunk("wide", &of("jpeg", (3_000, 1_500))),
            ("jpeg".to_owned(), 2_000, 1_000)
        );
        assert_eq!(
            shrunk("high", &of("png", (1_000, 4_000))),
            ("png".to_owned(), 500, 2_000)
        );
        assert_eq!(shrunk("small", &of("jpeg", (30, 20))), ("jpeg".to_owned(), 30, 20));
    }

    /// The first pixel of a picture in one color, after the change that an address asks for.
    fn changed(kind: &str, color: u32, asked: &str) -> Vec<u8> {
        let picture = Pixbuf::new(Colorspace::Rgb, kind == "png", 8, 16, 16).expect("has room");
        picture.fill(color);
        let bytes = picture.save_to_bufferv(kind, &[]).expect("writes");
        let adjust = Adjust::asked(Some(asked))
            .expect("makes sense")
            .expect("changes something");
        let changed = open(&adjust.apply(&bytes).expect("reads")).expect("is a picture");
        changed.read_pixel_bytes()[..changed.n_channels() as usize].to_vec()
    }

    /// The numbers are those of `filter` in CSS, which an SVG has too.
    #[test]
    fn a_picture_is_made_lighter_then_harder_then_gray() {
        let _turn = turns::starts_programs();
        assert_eq!(changed("png", 0x4080_c0ff, "brightness=1.5"), [96, 192, 255, 255]);
        assert_eq!(changed("png", 0x4080_c0ff, "contrast=2"), [1, 129, 255, 255]);
        assert_eq!(changed("png", 0x4080_c0ff, "contrast=0.5"), [96, 128, 160, 255]);
        assert_eq!(changed("png", 0x4080_c0ff, "grayscale=1"), [119, 119, 119, 255]);
        assert_eq!(
            changed("png", 0x4080_c080, "grayscale=0.5"),
            [92, 124, 156, 128],
            "can still be seen through"
        );
        // Light gray paper gets white, also when it is a photo.
        assert_eq!(
            changed("jpeg", 0xe4e4_e4ff, "brightness=1.1&contrast=1.1"),
            [255, 255, 255]
        );
        assert_eq!(
            changed("png", 0x4080_c0ff, "brightness=2&contrast=0.5&grayscale=1"),
            [178, 178, 178, 255]
        );
    }

    #[test]
    fn an_address_asks_for_a_change_or_for_none() {
        for nothing in [None, Some(""), Some("brightness=1&contrast=1&grayscale=0")] {
            assert_eq!(Adjust::asked(nothing), Ok(None));
        }
        for wrong in [
            "brightness=9",
            "contrast=-1",
            "grayscale=2",
            "grayscale=NaN",
            "blur=2",
            "brightness",
        ] {
            assert!(Adjust::asked(Some(wrong)).is_err(), "{wrong}");
        }
    }

    #[test]
    fn what_can_be_seen_through_stays_so() {
        let _turn = turns::starts_programs();
        let file = File::new("clear", &picture("png", true, (30, 20), &[]));
        let small = File::new("clear-small", &shrink(&file.0).expect("reads"));
        assert!(Pixbuf::from_file(&small.0).expect("reads").has_alpha());
    }

    /// The camera held its side up, and wrote that down instead of turning the picture.
    #[test]
    fn a_turned_photo_is_put_upright() {
        let _turn = turns::starts_programs();
        let mut photo = picture("jpeg", false, (40, 20), &[]);
        // After the first two bytes: a block with nothing in it but "orientation: 6".
        let tag = b"\xff\xe1\0\x22Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
        photo.splice(2..2, tag.iter().copied());
        assert_eq!(shrunk("turned", &photo), ("jpeg".to_owned(), 20, 40));
    }

    #[test]
    fn a_file_that_is_no_picture_says_so() {
        let _turn = turns::starts_programs();
        let file = File::new("wrong", b"\xff\xd8\xff not a picture");
        assert!(shrink(&file.0).is_err());
    }

    /// A folder with a designs folder in it and photos beside that, removed when the test ends.
    struct Scratch(PathBuf);

    impl Scratch {
        fn new(test: &str) -> (Self, Pictures) {
            let path = env::temp_dir().join(format!("magenta-test-{}-{test}", process::id()));
            fs::create_dir_all(path.join("designs")).expect("creates");
            let pictures = Pictures::new(&path.join("designs"));
            (Self(path), pictures)
        }

        fn photo(&self, name: &str, width: i32) -> String {
            let path = self.0.join(name);
            fs::write(&path, picture("jpeg", false, (width, 10), &[])).expect("writes");
            path.to_str().expect("is text").to_owned()
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn an_agent_names_a_file_and_the_design_gets_its_short_name() {
        let _turn = turns::starts_programs();
        let (scratch, pictures) = Scratch::new("photo-agent");
        let (beach, wood) = (scratch.photo("My beach.JPEG", 10), scratch.photo("wood.jpg", 20));
        let mut ops = json!([
            { "op": "create", "node": { "id": "a", "picture": { "file": beach, "zoom": 2 } } },
            { "op": "update", "id": "b", "props": { "picture": { "file": wood } } },
            { "op": "update", "id": "c", "props": { "picture": { "file": beach } } },
            { "op": "update", "id": "d", "props": { "picture": null, "name": "/tmp/a.jpg" } },
            { "op": "delete", "id": "e" },
        ]);
        keep_named(&pictures, &mut ops).expect("keeps");
        assert_eq!(ops[0]["node"]["picture"], json!({ "file": "My beach.jpg", "zoom": 2 }));
        assert_eq!(ops[1]["props"]["picture"]["file"], "wood.jpg");
        assert_eq!(ops[2]["props"]["picture"]["file"], "My beach.jpg");
        assert_eq!(ops[3]["props"], json!({ "picture": null, "name": "/tmp/a.jpg" }));
        let once = ops.clone();
        keep_named(&pictures, &mut ops).expect("short names stay");
        assert_eq!(ops, once);
        let deep = |file: &str| json!([{ "op": "create", "node": { "children": [{}, { "children": [{ "picture": { "file": file } }] }] } }]);
        let mut ops = deep(&beach);
        keep_named(&pictures, &mut ops).expect("keeps");
        assert_eq!(ops, deep("My beach.jpg"));
        let gone = keep_named(&pictures, &mut deep("a.jpg")).expect_err("refused");
        assert!(
            gone.starts_with("Operation 0 (create): node.children[1].children[0]: picture.file: There is no"),
            "{gone}"
        );
    }

    #[test]
    fn an_agent_hears_which_picture_is_wrong_and_why() {
        let _turn = turns::starts_programs();
        let (scratch, pictures) = Scratch::new("photo-agent-wrong");
        let photo = scratch.photo("a.jpg", 10);
        let refused = |file: &str| {
            let node = json!({ "id": "a", "picture": { "file": file } });
            let mut ops = json!([{ "op": "delete", "id": "e" }, { "op": "create", "node": node }]);
            keep_named(&pictures, &mut ops).expect_err("refused")
        };
        let gone = refused("/nowhere/a.jpg");
        assert!(
            gone.starts_with("Operation 1 (create): picture.file: Could not read \"/nowhere/a.jpg\""),
            "{gone}"
        );
        assert_eq!(
            refused("a.jpg"),
            "Operation 1 (create): picture.file: There is no picture called \"a.jpg\" yet. Use the whole path of the file."
        );
        fs::write(&photo, "words").expect("writes");
        assert!(refused(&photo).ends_with("is not a JPEG, PNG or WebP picture."));
    }

    /// The sandbox hides the file, so "no such file" would send an agent looking for another path.
    #[test]
    fn in_a_flatpak_a_file_out_of_reach_is_not_called_missing() {
        let _turn = turns::starts_programs();
        let (scratch, _) = Scratch::new("photo-reach");
        let (hidden, there) = (Path::new("/home/me/Pictures/cat.jpg"), scratch.photo("a.jpg", 10));
        let plain = || "Could not read it.".to_owned();
        let said = unreadable(hidden, plain(), true);
        assert!(
            said.starts_with("Magenta cannot see \"/home/me/Pictures/cat.jpg\"") && said.contains("Copy it"),
            "{said}"
        );
        assert_eq!(unreadable(hidden, plain(), false), plain());
        assert_eq!(
            unreadable(Path::new(&there), plain(), true),
            plain(),
            "it has another problem"
        );
    }

    /// Everything that is not a file on this computer is for the format to refuse, with its own message.
    #[test]
    fn what_makes_no_sense_is_passed_on() {
        let (_scratch, pictures) = Scratch::new("photo-agent-odd");
        for ops in [
            json!(null),
            json!([1, { "op": "create" }]),
            json!([{ "op": "create", "node": { "picture": 5 } }]),
            json!([{ "op": "create", "node": { "picture": { "file": 5 } } }]),
            json!([{ "op": "create", "node": { "picture": { "file": "../a.jpg" } } }]),
        ] {
            let mut same = ops.clone();
            keep_named(&pictures, &mut same).expect("passes on");
            assert_eq!(same, ops);
        }
    }

    #[test]
    fn an_address_has_the_name_of_a_picture() {
        assert_eq!(name_in("/Beach%20at%206%20%282%29.jpg"), "Beach at 6 (2).jpg");
        assert_eq!(name_in("/caf%C3%A9.png"), "café.png");
        assert_eq!(
            name_in("/%2E%2E%2FBrand.json"),
            "../Brand.json",
            "refused by the folder"
        );
        assert_eq!(name_in("/%ZZ"), "");
    }
}
