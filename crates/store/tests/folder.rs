//! Design names, the list of designs, and the lock.

mod common;

use common::Scratch;
use magenta_store::{DesignName, Folder, StoreError};
use std::{
    fs::{self, File},
    os::unix::fs::symlink,
    time::{Duration, SystemTime},
};

fn name(text: &str) -> Result<DesignName, StoreError> {
    DesignName::try_from(text.to_owned())
}

fn names(folder: &Folder) -> Vec<String> {
    folder
        .list()
        .expect("lists")
        .iter()
        .map(|design| design.name.to_string())
        .collect()
}

#[test]
fn a_design_name_is_a_safe_file_name() {
    for good in ["Brand page", "Größe 2", "v1.2 (final)", "a", &"é".repeat(60)] {
        assert_eq!(name(good).expect(good).to_string(), good);
    }
    let bad = [
        ("", "empty"),
        ("../notes", "/"),
        ("/etc/passwd", "/"),
        (".hidden", "dot"),
        ("..", "dot"),
        (" Brand", "space"),
        ("Brand ", "space"),
        ("Brand\npage", "line breaks"),
        ("Brand\0", "line breaks"),
        (&"a".repeat(61), "60"),
    ];
    for (text, reason) in bad {
        let error = name(text).expect_err(text).to_string();
        assert!(error.contains(reason), "{text:?}: {error:?} should mention {reason:?}");
    }
}

#[test]
fn creates_the_folder_when_it_is_missing() {
    let scratch = Scratch::new("missing");
    let path = scratch.0.join("deep/Magenta");
    let folder = Folder::open(path.clone()).expect("opens");
    assert!(path.is_dir());
    assert!(names(&folder).is_empty());
}

#[test]
fn a_folder_that_cannot_be_made_says_why() {
    let scratch = Scratch::new("blocked");
    fs::write(scratch.0.join("file"), "").expect("writes");
    let error = Folder::open(scratch.0.join("file/Magenta"))
        .expect_err("a file is in the way")
        .to_string();
    assert!(
        error.contains("designs folder") && error.contains("file/Magenta"),
        "{error}"
    );
}

#[test]
fn lists_designs_newest_first_and_nothing_else() {
    let scratch = Scratch::new("list");
    let folder = Folder::open(scratch.0.clone()).expect("opens");
    let write = |file: &str, age: u64| {
        let made = File::create(scratch.0.join(file)).expect("creates");
        made.set_modified(SystemTime::now() - Duration::from_secs(age))
            .expect("sets the time");
    };
    write("Old.json", 300);
    write("New.json", 100);
    write("Damaged.json", 200);
    write("notes.txt", 0);
    write(".New.json.tmp", 0);
    write(".hidden.json", 0);
    fs::create_dir(scratch.0.join("Folder.json")).expect("creates");
    symlink(scratch.0.join("gone"), scratch.0.join("Broken link.json")).expect("links");
    assert_eq!(names(&folder), ["New", "Damaged", "Old"]);

    let newest = &folder.list().expect("lists")[0];
    let now = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .expect("after 1970")
        .as_millis() as u64;
    assert!(
        (99_000..110_000).contains(&(now - newest.modified)),
        "{} ms ago",
        now - newest.modified
    );
}

/// JavaScript cannot show a later date, and throws instead.
#[test]
fn a_far_future_date_is_one_the_window_can_show() {
    let scratch = Scratch::new("future");
    let folder = Folder::open(scratch.0.clone()).expect("opens");
    let file = File::create(scratch.0.join("Future.json")).expect("creates");
    file.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(9_999_999_999_999))
        .expect("sets the time");
    // Some disks have a last date of their own, such as the year 2446 with ext4.
    let kept = file.metadata().and_then(|data| data.modified()).expect("has a date");
    let kept = kept
        .duration_since(SystemTime::UNIX_EPOCH)
        .expect("after 1970")
        .as_millis();
    let shown = u128::from(folder.list().expect("lists")[0].modified);
    assert_eq!(shown, kept.min(8_640_000_000_000_000));
}

#[test]
fn only_one_magenta_at_a_time() {
    let scratch = Scratch::new("lock");
    let first = Folder::open(scratch.0.clone()).expect("opens");
    let second = Folder::open(scratch.0.clone());
    assert!(matches!(second, Err(StoreError::AlreadyOpen)));
    assert!(second.expect_err("locked").to_string().contains("already open"));
    drop(first);
    assert!(
        Folder::open(scratch.0.clone()).is_ok(),
        "free again once the first is closed"
    );
}
