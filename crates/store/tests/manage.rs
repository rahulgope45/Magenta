//! Renaming, copying and deleting designs, and the small pictures of them.

mod common;

use common::Scratch;
use magenta_store::{DesignName, Folder, Preview, StoreError};
use serde_json::json;
use std::{
    fs,
    os::unix::fs::symlink,
    path::Path,
    time::{Duration, SystemTime},
};

fn name(text: &str) -> DesignName {
    DesignName::try_from(text.to_owned()).expect(text)
}

fn names(folder: &Folder) -> Vec<String> {
    let mut names: Vec<_> = folder
        .list()
        .expect("lists")
        .iter()
        .map(|d| d.name.to_string())
        .collect();
    names.sort();
    names
}

fn state(folder: &Folder, design: &str) -> Preview {
    let list = folder.list().expect("lists");
    list.iter().find(|d| d.name.as_str() == design).expect(design).preview
}

/// A folder with one design that has a frame in it.
fn set_up(test: &str) -> (Scratch, Folder) {
    let scratch = Scratch::new(test);
    let folder = Folder::open(scratch.0.clone()).expect("opens");
    let mut brand = folder.create_design(name("Brand")).expect("creates");
    brand
        .edit(json!([{ "op": "create", "node": { "id": "a", "name": "A", "type": "frame" } }]))
        .expect("edits");
    (scratch, folder)
}

fn draw(folder: &Folder, design: &str) {
    let at = folder.modified(&name(design)).expect("exists");
    folder.save_preview(&name(design), b"png", at).expect("saves");
}

#[test]
fn a_renamed_design_keeps_what_is_in_it_and_its_date() {
    let (scratch, folder) = set_up("rename");
    let file = fs::File::options()
        .write(true)
        .open(scratch.0.join("Brand.json"))
        .expect("opens");
    let old = SystemTime::now() - Duration::from_secs(1_000);
    file.set_modified(old).expect("sets");
    folder.rename_design(&name("Brand"), &name("Brand 2")).expect("renames");
    assert_eq!(names(&folder), ["Brand 2"]);
    assert_eq!(folder.modified(&name("Brand 2")).expect("exists"), old);
    assert_eq!(
        folder.open_design(name("Brand 2")).expect("opens").doc().node_count(),
        1
    );
    folder
        .rename_design(&name("Brand 2"), &name("Brand 2"))
        .expect("the same name is fine");
    assert_eq!(names(&folder), ["Brand 2"]);
}

#[test]
fn a_new_name_never_replaces_another_design() {
    let (scratch, folder) = set_up("taken");
    folder.create_design(name("Other")).expect("creates");
    let other = fs::read(scratch.0.join("Other.json")).expect("reads");
    let refused = folder.rename_design(&name("Brand"), &name("Other"));
    assert!(matches!(refused, Err(StoreError::Exists(taken)) if taken.as_str() == "Other"));
    assert_eq!(names(&folder), ["Brand", "Other"]);
    assert_eq!(fs::read(scratch.0.join("Other.json")).expect("reads"), other);
}

#[test]
fn what_is_gone_cannot_be_renamed_copied_or_deleted() {
    let (_scratch, folder) = set_up("gone");
    let gone = name("Gone");
    let answers = [
        folder.rename_design(&gone, &name("New")),
        folder.duplicate_design(&gone).map(|_| ()),
        folder.delete_design(&gone, |_| panic!("nothing to put in the trash")),
    ];
    for answer in answers {
        assert!(matches!(answer, Err(StoreError::NotFound(_))), "{answer:?}");
    }
    assert_eq!(names(&folder), ["Brand"]);
}

#[test]
fn a_copy_gets_a_name_of_its_own() {
    let (_scratch, folder) = set_up("copy");
    let copy = |of: &str| folder.duplicate_design(&name(of)).expect("copies").to_string();
    assert_eq!(copy("Brand"), "Brand copy");
    assert_eq!(copy("Brand"), "Brand copy 2");
    assert_eq!(copy("Brand copy"), "Brand copy 3", "and not \"Brand copy copy\"");
    let long = "é".repeat(60);
    folder.create_design(name(&long)).expect("creates");
    assert_eq!(copy(&long), format!("{} copy", "é".repeat(55)));

    let mut changed = folder.open_design(name("Brand copy")).expect("opens");
    changed.edit(json!([{ "op": "delete", "id": "a" }])).expect("edits");
    let original = folder.open_design(name("Brand")).expect("opens");
    assert_eq!(original.doc().node_count(), 1, "the original stays as it is");
}

#[test]
fn a_deleted_design_goes_where_the_system_puts_it() {
    let (scratch, folder) = set_up("delete");
    draw(&folder, "Brand");
    let trash = scratch.0.join("trash");
    let put = |path: &Path| fs::rename(path, &trash).map_err(|e| e.to_string());
    folder.delete_design(&name("Brand"), put).expect("deletes");
    assert!(names(&folder).is_empty());
    assert!(trash.is_file());
    assert!(folder.preview(&name("Brand")).is_err(), "its picture is gone too");
}

#[test]
fn a_design_that_cannot_go_to_the_trash_stays() {
    let (_scratch, folder) = set_up("no-trash");
    draw(&folder, "Brand");
    let refused = folder.delete_design(&name("Brand"), |_| Err("There is no trash here.".to_owned()));
    let message = refused.expect_err("is refused").to_string();
    assert!(
        message.contains("still here") && message.contains("There is no trash here."),
        "{message}"
    );
    assert_eq!(state(&folder, "Brand"), Preview::New);
}

/// A design can be a link to a file elsewhere, which is not Magenta's to move.
#[test]
fn renaming_a_link_leaves_the_file_it_leads_to() {
    let (scratch, folder) = set_up("link");
    let real = scratch.0.join("elsewhere");
    fs::rename(scratch.0.join("Brand.json"), &real).expect("moves");
    symlink(&real, scratch.0.join("Brand.json")).expect("links");
    folder.rename_design(&name("Brand"), &name("New")).expect("renames");
    assert_eq!(fs::read_link(scratch.0.join("New.json")).expect("still a link"), real);
    assert_eq!(names(&folder), ["New"]);
}

/// The file manager deletes a design, but knows nothing of its picture.
#[test]
fn a_design_never_gets_the_picture_of_one_that_is_gone() {
    let (scratch, folder) = set_up("leftover");
    for gone in ["Renamed", "Created", "Brand copy"] {
        folder.create_design(name(gone)).expect("creates");
        draw(&folder, gone);
        fs::remove_file(scratch.0.join(format!("{gone}.json"))).expect("as the file manager does");
    }
    folder.create_design(name("Created")).expect("creates");
    folder.duplicate_design(&name("Brand")).expect("copies");
    folder.rename_design(&name("Brand"), &name("Renamed")).expect("renames");
    for design in ["Renamed", "Created", "Brand copy"] {
        assert_eq!(state(&folder, design), Preview::None, "{design}");
    }
}

#[test]
fn a_picture_is_old_once_the_design_has_changed() {
    let (_scratch, folder) = set_up("preview");
    let brand = name("Brand");
    assert_eq!(state(&folder, "Brand"), Preview::None);
    assert!(folder.preview(&brand).is_err());
    let before = folder.modified(&brand).expect("exists") - Duration::from_secs(1);
    folder.save_preview(&brand, b"old", before).expect("saves");
    assert_eq!(state(&folder, "Brand"), Preview::Old, "it changed while it was drawn");
    draw(&folder, "Brand");
    assert_eq!(state(&folder, "Brand"), Preview::New);
    assert_eq!(folder.preview(&brand).expect("reads"), b"png");
    assert_eq!(names(&folder), ["Brand"], "a picture is not a design");

    folder.rename_design(&brand, &name("New")).expect("renames");
    assert_eq!(state(&folder, "New"), Preview::New, "the picture goes with it");
    folder.forget_preview(&name("New"));
    assert_eq!(state(&folder, "New"), Preview::None);
}
