//! The pictures beside the designs: what is kept, under which name, and what is refused.

mod common;

use common::Scratch;
use magenta_store::{Pictures, read_picture};
use std::{cell::Cell, fs, path::Path};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n one";
const JPEG: &[u8] = b"\xff\xd8\xff\xe0 two";
const WEBP: &[u8] = b"RIFF\x10\0\0\0WEBPVP8 three";

/// Stands in for the real one, which needs a real picture.
fn small(_: &Path) -> Result<Vec<u8>, String> {
    Ok(b"small".to_vec())
}

/// What is in a folder, without what is in the folders in it.
fn files(folder: &Path) -> Vec<String> {
    let entries = fs::read_dir(folder).expect("reads").map(|entry| entry.expect("reads"));
    let mut names: Vec<String> = entries
        .filter(|entry| entry.path().is_file())
        .map(|entry| entry.file_name().into_string().expect("is text"))
        .collect();
    names.sort();
    names
}

#[test]
fn a_picture_is_kept_as_it_is_with_a_small_copy() {
    let scratch = Scratch::new("picture");
    let pictures = Pictures::new(&scratch.0);
    let name = pictures.keep("Beach.PNG", PNG, small).expect("keeps");
    assert_eq!(name, "Beach.png");
    let folder = scratch.0.join("pictures");
    assert_eq!(fs::read(folder.join(&name)).expect("is there"), PNG);
    assert_eq!(fs::read(folder.join("small").join(&name)).expect("is there"), b"small");
    assert_eq!(files(&folder), ["Beach.png"], "nothing left over");
}

#[test]
fn the_same_picture_is_kept_once_and_another_gets_a_number() {
    let scratch = Scratch::new("picture-twice");
    let pictures = Pictures::new(&scratch.0);
    let keep = |name: &str, bytes: &[u8]| pictures.keep(name, bytes, small).expect("keeps");
    assert_eq!(keep("image.png", PNG), "image.png");
    assert_eq!(keep("image.png", PNG), "image.png");
    assert_eq!(keep("other.png", PNG), "image.png", "whatever it is called");
    let another = [PNG, b"!"].concat();
    assert_eq!(keep("image.png", &another), "image 2.png");
    assert_eq!(keep("image.png", &[PNG, b"?"].concat()), "image 3.png");
    assert_eq!(keep("image.png", &another), "image 2.png");
}

#[test]
fn the_kind_comes_from_what_is_in_the_file() {
    let scratch = Scratch::new("picture-kind");
    let pictures = Pictures::new(&scratch.0);
    let keep = |name: &str, bytes: &[u8]| pictures.keep(name, bytes, small);
    assert_eq!(keep("a.png", JPEG).expect("keeps"), "a.jpg");
    assert_eq!(keep("b", WEBP).expect("keeps"), "b.webp");
    for wrong in [&b"GIF89a"[..], b"<svg/>", b""] {
        let error = keep("c.png", wrong).expect_err("is none of these").to_string();
        assert_eq!(error, "\"c.png\" is not a JPEG, PNG or WebP picture.");
    }
}

#[test]
fn a_name_never_leads_out_of_the_folder() {
    let scratch = Scratch::new("picture-names");
    let pictures = Pictures::new(&scratch.0);
    let long = "é".repeat(300);
    for (i, name) in [
        "../../up.png",
        "/etc/x.png",
        ".hidden.png",
        ".png",
        "",
        "a\nb.png",
        &long,
    ]
    .iter()
    .enumerate()
    {
        let name = pictures
            .keep(name, &[PNG, &[i as u8]].concat(), small)
            .expect("keeps under another name");
        assert!(scratch.0.join("pictures").join(&name).is_file(), "{name}");
        assert!(pictures.small(&name, small).is_ok(), "{name} can be asked for");
    }
    assert_eq!(files(&scratch.0), Vec::<String>::new());
    for name in [
        "../Brand.json",
        "../pictures/up.png",
        "small/up.png",
        ".new.tmp",
        "/etc/passwd",
        "",
    ] {
        assert!(pictures.small(name, small).is_err(), "{name}");
    }
}

#[test]
fn nothing_is_kept_of_a_picture_that_cannot_be_read() {
    let scratch = Scratch::new("picture-broken");
    let pictures = Pictures::new(&scratch.0);
    let error = pictures.keep("a.png", PNG, |file| {
        assert_eq!(fs::read(file).expect("can be read before it is kept"), PNG);
        Err("It is cut off.".to_owned())
    });
    assert_eq!(
        error.expect_err("refused").to_string(),
        "\"a.png\" could not be read. It is cut off."
    );
    assert_eq!(files(&scratch.0.join("pictures")), Vec::<String>::new());
}

#[test]
fn a_small_copy_that_is_gone_is_made_again() {
    let scratch = Scratch::new("picture-again");
    let pictures = Pictures::new(&scratch.0);
    let name = pictures.keep("a.png", PNG, small).expect("keeps");
    let made = Cell::new(0);
    let get = || {
        pictures.small(&name, |_| {
            made.set(made.get() + 1);
            Ok(b"again".to_vec())
        })
    };
    assert_eq!(get().expect("is there"), b"small");
    fs::remove_dir_all(scratch.0.join("pictures/small")).expect("removes");
    assert_eq!(get().expect("made"), b"again");
    assert_eq!((get().expect("is there"), made.get()), (b"again".to_vec(), 1));
    assert!(pictures.small("b.png", small).is_err(), "never kept");
}

#[test]
fn only_a_file_of_a_reasonable_size_is_read() {
    let scratch = Scratch::new("picture-read");
    fs::create_dir_all(&scratch.0).expect("creates");
    let path = scratch.0.join("a.png");
    fs::write(&path, PNG).expect("writes");
    assert_eq!(read_picture(&path).expect("reads"), PNG);

    let refused = |path: &Path| read_picture(path).expect_err("refused").to_string();
    assert!(refused(&scratch.0.join("b.png")).contains("b.png"), "says which one");
    assert!(refused(&scratch.0).ends_with("is not a file."));
    // Would never end.
    assert!(refused(Path::new("/dev/zero")).ends_with("is not a file."));
    let large = fs::File::create(&path).expect("creates");
    large.set_len(50 * 1024 * 1024 + 1).expect("takes no room on the disk");
    assert!(refused(&path).ends_with("is larger than 50 MB."));
}

#[test]
fn an_exported_file_takes_the_place_of_an_old_one_as_a_whole() {
    let folder = std::env::temp_dir().join(format!("magenta-export-{}", std::process::id()));
    std::fs::create_dir_all(&folder).expect("a folder");
    let file = folder.join("Page.png");
    magenta_store::save_export(&file, b"one").expect("saves");
    magenta_store::save_export(&file, b"two").expect("replaces it");
    let left = std::fs::read_dir(&folder).expect("reads").count();
    let read = std::fs::read(&file).expect("reads");
    let missing = magenta_store::save_export(&folder.join("none/Page.png"), b"x").expect_err("no such folder");
    std::fs::remove_dir_all(&folder).expect("removes");
    assert_eq!((read.as_slice(), left), (&b"two"[..], 1));
    assert!(missing.to_string().contains("save"), "{missing}");
}
