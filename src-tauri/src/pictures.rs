//! Makes the small copies of pictures, and gives them to the window at an address of their own: `picture://localhost/<name>`.
//!
//! The canvas never gets an original. Four photos of 24 megapixels took 370 MB there, and small ones take 50.

use gdk_pixbuf::Pixbuf;
use magenta_store::Pictures;
use std::{path::Path, sync::Arc, thread};
use tauri::{
    UriSchemeResponder,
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
    // In a thread that ends right after. The system keeps some 12 MB for each thread that did this, and the next one,
    // which only comes later, gets the same.
    let made = thread::scope(|scope| scope.spawn(|| make_small(file)).join());
    made.unwrap_or_else(|_| Err("Something went wrong in Magenta.".to_owned()))
}

fn make_small(file: &Path) -> Result<Vec<u8>, String> {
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

/// Answers the window's request for a picture, away from the main thread.
pub fn answer(pictures: Arc<Pictures>, request: &Request<Vec<u8>>, responder: UriSchemeResponder) {
    let name = name_in(request.uri().path());
    thread::spawn(move || {
        responder.respond(match pictures.small(&name, shrink) {
            Ok(bytes) => {
                // What it is, whatever its name says: the small copy of a WebP is not one.
                let kind = if bytes.starts_with(b"\x89PNG") {
                    "image/png"
                } else {
                    "image/jpeg"
                };
                let mut response = Response::new(bytes);
                response
                    .headers_mut()
                    .insert(header::CONTENT_TYPE, header::HeaderValue::from_static(kind));
                response
            }
            Err(error) => {
                let mut response = Response::new(error.to_string().into_bytes());
                *response.status_mut() = StatusCode::NOT_FOUND;
                response
            }
        });
    });
}

/// The name in an address, where a space is written as `%20`. Empty if it makes no sense, which no picture is called.
fn name_in(path: &str) -> String {
    let name = glib::Uri::unescape_string(path.trim_start_matches('/'), None::<&str>);
    name.map(Into::into).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use gdk_pixbuf::Colorspace;
    use std::{env, fs, path::PathBuf, process};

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

    #[test]
    fn what_can_be_seen_through_stays_so() {
        let file = File::new("clear", &picture("png", true, (30, 20), &[]));
        let small = File::new("clear-small", &shrink(&file.0).expect("reads"));
        assert!(Pixbuf::from_file(&small.0).expect("reads").has_alpha());
    }

    /// The camera held its side up, and wrote that down instead of turning the picture.
    #[test]
    fn a_turned_photo_is_put_upright() {
        let mut photo = picture("jpeg", false, (40, 20), &[]);
        // After the first two bytes: a block with nothing in it but "orientation: 6".
        let tag = b"\xff\xe1\0\x22Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
        photo.splice(2..2, tag.iter().copied());
        assert_eq!(shrunk("turned", &photo), ("jpeg".to_owned(), 20, 40));
    }

    #[test]
    fn a_file_that_is_no_picture_says_so() {
        let file = File::new("wrong", b"\xff\xd8\xff not a picture");
        assert!(shrink(&file.0).is_err());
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
