//! The socket between `magenta-mcp` and the app, with a stand-in for the app.

use magenta_agent::{Answer, Part, Reply, Request, listen};
use serde_json::json;
use std::{
    env, fs,
    io::{Read, Write},
    os::unix::{
        fs::PermissionsExt,
        net::{UnixListener, UnixStream},
    },
    path::{Path, PathBuf},
    process,
    sync::Barrier,
    thread,
};

/// A path for one test's socket, removed when it ends.
struct Scratch(PathBuf);

impl Scratch {
    fn new(test: &str) -> Self {
        Self(env::temp_dir().join(format!("magenta-test-{}-{test}.sock", process::id())))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn read(id: &str) -> Request {
    Request::Read(Part::Node(id.to_owned()))
}

/// The folder is only for the message when nobody listens.
fn ask(socket: &Path, request: &Request) -> Reply {
    magenta_agent::ask(socket, Path::new("/home/me/Magenta"), request)
}

/// It can also be open on another folder, so the message says which one was tried.
fn assert_not_open(reply: Reply) {
    let error = reply.expect_err("nobody listens");
    assert!(
        error.starts_with("Magenta is not open on /home/me/Magenta. Ask the user to start it"),
        "{error}"
    );
    assert!(error.contains("MAGENTA_DIR"), "{error}");
}

/// Answers a read with its id, and refuses the rest.
fn echo(request: Request) -> Reply {
    match request {
        Request::Read(Part::Node(id)) => Ok(id.into()),
        other => Err(format!("{other:?}")),
    }
}

#[test]
fn a_request_gets_its_answer() {
    let socket = Scratch::new("answer");
    let edit = Request::Edit {
        design: "Brand “1”\n".to_owned(),
        ops: json!([{ "x": 0.1, "big": 1e300, "text": "a\nb" }]),
    };
    let expected = format!("{edit:?}");
    let _listening = listen(&socket.0, echo).expect("listens");
    assert_eq!(ask(&socket.0, &read("one\ntwo")), Ok("one\ntwo".to_owned().into()));
    assert_eq!(
        ask(&socket.0, &edit),
        Err(expected),
        "arrives as it was sent, errors too"
    );
}

#[test]
fn two_at_once_are_both_answered() {
    let socket = Scratch::new("two");
    let both = Barrier::new(2);
    let _listening = listen(&socket.0, move |request| {
        // Goes on only when the other one is here as well.
        both.wait();
        echo(request)
    })
    .expect("listens");
    thread::scope(|scope| {
        let first = scope.spawn(|| ask(&socket.0, &read("a")));
        assert_eq!(ask(&socket.0, &read("b")), Ok("b".to_owned().into()));
        assert_eq!(first.join().expect("answered"), Ok("a".to_owned().into()));
    });
}

#[test]
fn says_when_magenta_is_not_open_and_works_after_a_crash() {
    let socket = Scratch::new("crash");
    assert_not_open(ask(&socket.0, &read("a")));
    // A program that is killed leaves the file behind.
    drop(UnixListener::bind(&socket.0).expect("binds"));
    assert!(socket.0.exists());
    assert_not_open(ask(&socket.0, &read("a")));
    let _listening = listen(&socket.0, echo).expect("takes the place of the old one");
    assert_eq!(ask(&socket.0, &read("a")), Ok("a".to_owned().into()));
}

#[test]
fn stopping_removes_the_file_but_never_somebody_elses() {
    let socket = Scratch::new("stop");
    drop(listen(&socket.0, echo).expect("listens"));
    assert!(!socket.0.exists());
    assert_not_open(ask(&socket.0, &read("a")));

    let old = listen(&socket.0, echo).expect("listens");
    let _new = listen(&socket.0, echo).expect("takes over");
    drop(old);
    assert_eq!(ask(&socket.0, &read("a")), Ok("a".to_owned().into()));
}

#[test]
fn only_this_user_can_use_it() {
    let socket = Scratch::new("mode");
    let _listening = listen(&socket.0, echo).expect("listens");
    let mode = fs::metadata(&socket.0).expect("exists").permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
}

#[test]
fn a_client_that_misbehaves_does_not_stop_the_next_one() {
    let socket = Scratch::new("bad");
    let _listening = listen(&socket.0, echo).expect("listens");
    let connect = || UnixStream::connect(&socket.0).expect("connects");
    let _silent = connect();
    let mut half = connect();
    half.write_all(b"{\"Read\"").expect("writes");
    assert_eq!(ask(&socket.0, &read("a")), Ok("a".to_owned().into()));

    let mut wrong = connect();
    wrong.write_all(b"{\"Dance\":{}}\n").expect("writes");
    let mut answer = String::new();
    wrong.read_to_string(&mut answer).expect("is answered");
    assert!(answer.contains("Err") && answer.contains("restart"), "{answer}");

    // The app stops reading at some point, and then writing fails.
    let mut endless = connect();
    let part = vec![b' '; 1 << 20];
    let sent = (0..64).take_while(|_| endless.write_all(&part).is_ok()).count();
    assert!((16..64).contains(&sent), "stops at 16 MB, not after {sent}");
    assert_eq!(ask(&socket.0, &read("b")), Ok("b".to_owned().into()));
}

#[test]
fn a_call_that_is_too_large_says_so() {
    let socket = Scratch::new("large");
    let _listening = listen(&socket.0, echo).expect("listens");
    let error = ask(&socket.0, &read(&"a".repeat(17 << 20))).expect_err("too large");
    assert!(error.contains("16 MB"), "{error}");
}

/// A large picture with a lot of detail. It is written as base64, on one line.
#[test]
fn a_picture_arrives_whole() {
    let socket = Scratch::new("picture");
    let answer = Answer {
        text: "a card".to_owned(),
        pictures: vec!["iVBO".repeat(2 << 20)],
    };
    let sent = answer.clone();
    let _listening = listen(&socket.0, move |_| Ok(sent.clone())).expect("listens");
    assert!(ask(&socket.0, &read("a")) == Ok(answer), "all 8 MB");
}

/// Claude Code keeps `magenta-mcp` running while Magenta is updated. If an older one could not read that an undo
/// worked, the agent would undo another step.
#[test]
fn an_answer_without_a_picture_is_the_same_as_before_there_were_pictures() {
    let reply: Reply = Ok("done".to_owned().into());
    let line = serde_json::to_value(&reply).expect("serializes");
    assert_eq!(line, json!({ "Ok": "done" }));
    let read: Reply = serde_json::from_value(line).expect("an older app answers like this");
    assert_eq!(read, reply);
}

/// One picture and one part look as they did before there could be more, for the same reason.
#[test]
fn a_look_at_one_part_is_the_same_as_before_there_were_several() {
    let line = |request: &Request| serde_json::to_value(request).expect("serializes");
    let look = |ids: &[&str]| Request::Look {
        design: "Brand".to_owned(),
        ids: ids.iter().map(|id| (*id).to_owned()).collect(),
    };
    for (ids, id) in [
        (&[][..], json!(null)),
        (&["a"], json!("a")),
        (&["a", "b"], json!(["a", "b"])),
    ] {
        let sent = line(&look(ids));
        assert_eq!(sent, json!({ "Look": { "design": "Brand", "id": id } }));
        assert_eq!(serde_json::from_value::<Request>(sent).expect("reads"), look(ids));
    }
    let answer = |pictures: &[&str]| -> Reply {
        Ok(Answer {
            text: "seen".to_owned(),
            pictures: pictures.iter().map(|picture| (*picture).to_owned()).collect(),
        })
    };
    let one = serde_json::to_value(answer(&["iVBO"])).expect("serializes");
    assert_eq!(one, json!({ "Ok": { "text": "seen", "picture": "iVBO" } }));
    for pictures in [&["iVBO"][..], &["iVBO", "iVBP"]] {
        let sent = serde_json::to_value(answer(pictures)).expect("serializes");
        assert_eq!(serde_json::from_value::<Reply>(sent).expect("reads"), answer(pictures));
    }
}

#[test]
fn says_when_magenta_closes_before_it_answers() {
    let socket = Scratch::new("closes");
    let app = UnixListener::bind(&socket.0).expect("binds");
    thread::scope(|scope| {
        scope.spawn(|| {
            let (mut stream, _) = app.accept().expect("connects");
            let _ = stream.read(&mut [0; 1024]).expect("reads");
        });
        let error = ask(&socket.0, &read("a")).expect_err("no answer");
        assert!(error.contains("closed before it answered"), "{error}");
        assert!(error.contains("read the design"), "{error}");
    });
}
