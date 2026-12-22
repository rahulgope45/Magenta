//! Creating, opening and changing a design, and what is on disk after each.

mod common;

use common::Scratch;
use magenta_core::Doc;
use magenta_store::{DesignName, Folder, Session, StoreError};
use serde_json::{Value, json};
use std::{
    fs,
    os::unix::fs::symlink,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    thread,
};

fn name(text: &str) -> DesignName {
    DesignName::try_from(text.to_owned()).expect("a valid name")
}

fn frame(id: &str) -> Value {
    json!([{ "op": "create", "node": { "id": id, "name": id, "type": "frame" } }])
}

/// A folder with one new design, "Brand", open.
struct Fixture {
    folder: Folder,
    session: Session,
    file: PathBuf,
    scratch: Scratch,
}

fn brand(test: &str) -> Fixture {
    let scratch = Scratch::new(test);
    let folder = Folder::open(scratch.0.clone()).expect("opens the folder");
    let session = folder.create_design(name("Brand")).expect("creates");
    Fixture {
        folder,
        session,
        file: scratch.0.join("Brand.json"),
        scratch,
    }
}

impl Fixture {
    fn on_disk(&self) -> Doc {
        Doc::from_json(&fs::read_to_string(&self.file).expect("reads")).expect("a valid design")
    }
}

#[test]
fn a_new_design_is_on_disk_at_once() {
    let brand = brand("new");
    assert_eq!(&brand.on_disk(), brand.session.doc());
    assert_eq!(brand.session.doc().name(), "Brand");
    assert_eq!(brand.session.name().as_str(), "Brand");
    assert_eq!(brand.folder.list().expect("lists").len(), 1);
}

/// A crash can come at any moment, so nobody may ever see an unfinished file.
#[test]
fn a_new_design_is_never_visible_half_made() {
    let brand = brand("half");
    let done = AtomicBool::new(false);
    thread::scope(|scope| {
        scope.spawn(|| {
            for i in 0..300 {
                brand.folder.create_design(name(&format!("New {i}"))).expect("creates");
            }
            done.store(true, Ordering::Release);
        });
        let mut next = 0;
        while !done.load(Ordering::Acquire) {
            if let Ok(text) = fs::read_to_string(brand.scratch.0.join(format!("New {next}.json"))) {
                next += 1;
                if let Err(error) = Doc::from_json(&text) {
                    done.store(true, Ordering::Release);
                    panic!("{error} in {text:?}");
                }
            }
        }
    });
    let left = fs::read_dir(&brand.scratch.0).expect("reads").flatten();
    assert!(
        left.into_iter()
            .all(|file| !file.file_name().to_string_lossy().ends_with(".tmp"))
    );
}

#[test]
fn creating_never_replaces_a_design() {
    let mut brand = brand("exists");
    brand.session.edit(frame("a")).expect("edits");
    let before = fs::read(&brand.file).expect("reads");
    assert!(matches!(
        brand.folder.create_design(name("Brand")),
        Err(StoreError::Exists(_))
    ));
    assert_eq!(fs::read(&brand.file).expect("reads"), before);

    // A link that leads nowhere is still a name in use.
    symlink(brand.scratch.0.join("gone"), brand.scratch.0.join("Link.json")).expect("links");
    assert!(matches!(
        brand.folder.create_design(name("Link")),
        Err(StoreError::Exists(_))
    ));
}

#[test]
fn every_change_is_saved_and_survives_closing() {
    let mut brand = brand("saved");
    brand.session.edit(frame("a")).expect("edits");
    brand.session.edit(frame("b")).expect("edits");
    assert_eq!(&brand.on_disk(), brand.session.doc());
    let both = brand.session.doc().clone();
    let reopened = brand.folder.open_design(name("Brand")).expect("opens");
    assert_eq!(reopened.doc(), &both);

    assert!(brand.session.undo().expect("undoes"));
    assert_ne!(brand.session.doc(), &both);
    assert_eq!(&brand.on_disk(), brand.session.doc());
    assert!(brand.session.redo().expect("redoes"));
    assert_eq!(brand.session.doc(), &both);
    assert_eq!(brand.on_disk(), both);
}

#[test]
fn nothing_to_undo_or_redo_is_not_an_error() {
    let mut brand = brand("nothing");
    assert!(!brand.session.undo().expect("nothing to undo"));
    assert!(!brand.session.redo().expect("nothing to redo"));
}

#[test]
fn a_refused_edit_changes_nothing() {
    let mut brand = brand("refused");
    let before = fs::read(&brand.file).expect("reads");
    for ops in [json!([{ "op": "delete", "id": "nope" }]), json!([]), json!("delete")] {
        assert!(matches!(brand.session.edit(ops), Err(StoreError::Edit(_))));
    }
    assert_eq!(fs::read(&brand.file).expect("reads"), before);
}

#[test]
fn a_missing_design_is_not_found() {
    let brand = brand("not-found");
    let error = brand.folder.open_design(name("Other")).expect_err("no such file");
    assert!(matches!(error, StoreError::NotFound(_)), "{error}");
}

#[test]
fn a_damaged_design_keeps_its_exact_bytes_and_the_others_still_open() {
    let brand = brand("damaged");
    let files: [(&str, &[u8]); 3] = [
        ("Cut", b"{ \"version\": 1"),
        ("Empty", b""),
        ("Bytes", &[0xff, 0xfe, 0x00]),
    ];
    for (design, bytes) in files {
        let path = brand.scratch.0.join(format!("{design}.json"));
        fs::write(&path, bytes).expect("writes");
        let error = brand.folder.open_design(name(design)).expect_err(design).to_string();
        assert!(error.contains(&format!("\"{design}\"")), "says which one: {error}");
        assert_eq!(fs::read(&path).expect("reads"), bytes);
    }
    assert_eq!(brand.folder.list().expect("lists").len(), 4);
    assert!(brand.folder.open_design(name("Brand")).is_ok());
}

#[test]
fn never_saves_over_a_change_made_outside() {
    let mut brand = brand("outside");
    brand.session.edit(frame("a")).expect("edits");
    let shown = brand.session.doc().clone();
    let outside = fs::read_to_string(&brand.file)
        .expect("reads")
        .replace("\"Brand\"", "\"Edited elsewhere\"");
    fs::write(&brand.file, &outside).expect("writes");

    assert!(matches!(
        brand.session.edit(frame("b")),
        Err(StoreError::ChangedOutside(_))
    ));
    assert!(matches!(brand.session.undo(), Err(StoreError::ChangedOutside(_))));
    assert_eq!(fs::read_to_string(&brand.file).expect("reads"), outside);
    assert_eq!(brand.session.doc(), &shown);

    let mut reopened = brand.folder.open_design(name("Brand")).expect("opens");
    reopened.edit(frame("b")).expect("edits after opening again");
}

#[test]
fn a_deleted_file_comes_back_with_the_next_change() {
    let mut brand = brand("deleted");
    brand.session.edit(frame("a")).expect("edits");
    fs::remove_file(&brand.file).expect("deletes");
    brand.session.edit(frame("b")).expect("edits");
    assert_eq!(&brand.on_disk(), brand.session.doc());
}

#[test]
fn a_linked_design_stays_a_link() {
    let brand = brand("link");
    let real = brand.scratch.0.join("elsewhere");
    fs::create_dir(&real).expect("creates");
    fs::copy(&brand.file, real.join("real.json")).expect("copies");
    let link = brand.scratch.0.join("Linked.json");
    symlink(real.join("real.json"), &link).expect("links");

    let mut session = brand.folder.open_design(name("Linked")).expect("opens");
    session.edit(frame("a")).expect("edits");
    assert!(fs::symlink_metadata(&link).expect("exists").is_symlink());
    let saved = Doc::from_json(&fs::read_to_string(real.join("real.json")).expect("reads")).expect("valid");
    assert_eq!(&saved, session.doc());
}

/// Its text differs from ours, with no shadows and another order, which must not look like an outside change.
#[test]
fn a_file_from_the_browser_version_opens_and_can_be_changed() {
    let brand = brand("typescript");
    let text = r#"{ "version": 1, "tokens": {}, "name": "Untitled", "roots": ["z"],
        "nodes": { "z": { "type": "frame", "id": "z", "name": "Z", "children": [] } } }"#;
    fs::write(brand.scratch.0.join("Old.json"), text).expect("writes");
    let mut session = brand.folder.open_design(name("Old")).expect("opens");
    session.edit(frame("a")).expect("edits");
    session.edit(frame("b")).expect("edits again");
}
