//! Undo, redo, and what happens when saving fails.

use magenta_core::{Doc, EditError, History, Op, parse_ops};
use serde_json::json;

#[derive(Debug, PartialEq)]
enum Failure {
    Edit(EditError),
    DiskFull,
}

impl From<EditError> for Failure {
    fn from(error: EditError) -> Self {
        Self::Edit(error)
    }
}

fn untitled() -> Doc {
    Doc::empty("Untitled").expect("has a name")
}

fn saved(_: &Doc) -> Result<(), Failure> {
    Ok(())
}

fn disk_full(_: &Doc) -> Result<(), Failure> {
    Err(Failure::DiskFull)
}

fn set_space(value: usize) -> Vec<Op> {
    parse_ops(json!([{ "op": "set_token", "name": "space", "value": value }])).expect("valid")
}

/// A history in which "space" was set to 0, 1, 2 and so on.
fn after(changes: usize) -> History {
    let mut history = History::new(untitled());
    for value in 0..changes {
        history.apply(&set_space(value), saved).expect("applies");
    }
    history
}

#[test]
fn undo_then_redo_returns_the_same_document() {
    let mut history = after(2);
    let latest = history.doc().clone();
    assert_eq!(history.undo(saved), Ok(true));
    assert_eq!(history.doc(), after(1).doc());
    assert_eq!(history.redo(saved), Ok(true));
    assert_eq!(history.doc(), &latest);
}

#[test]
fn nothing_to_undo_or_redo_saves_nothing() {
    let mut history = after(0);
    let never = |_: &Doc| -> Result<(), Failure> { panic!("nothing changed, so nothing should be saved") };
    assert_eq!(history.undo(never), Ok(false));
    assert_eq!(history.redo(never), Ok(false));
}

#[test]
fn a_new_change_clears_redo() {
    let mut history = after(2);
    history.undo(saved).expect("undoes");
    history.apply(&set_space(9), saved).expect("applies");
    assert_eq!(history.redo(saved), Ok(false));
}

/// Such as clearing a field that already has its default.
#[test]
fn a_change_that_changes_nothing_is_no_step_and_keeps_redo() {
    let mut history = after(2);
    history.undo(saved).expect("undoes");
    let never = |_: &Doc| -> Result<(), Failure> { panic!("nothing changed, so nothing should be saved") };
    assert_eq!(history.apply(&set_space(0), never), Ok(false));
    assert_eq!(history.redo(saved), Ok(true));
    assert_eq!(history.doc(), after(2).doc());
}

#[test]
fn keeps_the_last_200_changes() {
    let mut history = after(201);
    let mut undone = 0;
    while history.undo(saved).expect("undoes") {
        undone += 1;
    }
    assert_eq!(undone, 200);
    assert_eq!(
        history.doc(),
        after(1).doc(),
        "the oldest change can no longer be undone"
    );
}

#[test]
fn saves_the_new_document_before_showing_it() {
    let mut history = after(1);
    let mut written = None;
    history
        .apply(&set_space(7), |doc| {
            written = Some(doc.clone());
            Ok::<(), Failure>(())
        })
        .expect("applies");
    assert_eq!(written.as_ref(), Some(history.doc()));
}

#[test]
fn a_refused_change_is_not_saved_and_can_not_be_undone() {
    let mut history = after(0);
    let bad = parse_ops(json!([{ "op": "delete", "id": "nope" }])).expect("well formed");
    let never = |_: &Doc| -> Result<(), Failure> { panic!("a refused change must not be saved") };
    assert!(matches!(history.apply(&bad, never), Err(Failure::Edit(_))));
    assert_eq!(history.undo(saved), Ok(false));
}

#[test]
fn a_failed_save_changes_nothing() {
    let mut history = after(3);
    history.undo(saved).expect("undoes");
    let before = history.doc().clone();

    assert_eq!(history.apply(&set_space(9), disk_full), Err(Failure::DiskFull));
    assert_eq!(history.undo(disk_full), Err(Failure::DiskFull));
    assert_eq!(history.redo(disk_full), Err(Failure::DiskFull));
    assert_eq!(history.doc(), &before);

    // Both directions still work, so neither list lost anything.
    assert_eq!(history.redo(saved), Ok(true));
    assert_eq!(history.doc(), after(3).doc());
    for _ in 0..3 {
        assert_eq!(history.undo(saved), Ok(true));
    }
    assert_eq!(history.undo(saved), Ok(false));
}
