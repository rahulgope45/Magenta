//! The real `magenta-mcp`, started as Claude Code does, with a stand-in for the app.

use magenta_agent::{Answer, Listening, Part, Reply, Request, listen, socket_path};
use serde_json::{Value, json};
use std::{
    env, fs,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{self, Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::mpsc::{self, Receiver},
};

const NEW: &str = "2026-07-28";
const OLD: &str = "2025-11-25";

struct Mcp {
    child: Child,
    input: Option<ChildStdin>,
    output: BufReader<ChildStdout>,
    folder: PathBuf,
}

impl Mcp {
    fn start(test: &str) -> Self {
        let folder = env::temp_dir().join(format!("magenta-test-{}-mcp-{test}", process::id()));
        fs::create_dir_all(&folder).expect("creates");
        let mut child = Command::new(env!("CARGO_BIN_EXE_magenta-mcp"))
            .env("MAGENTA_DIR", &folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("starts");
        Self {
            input: child.stdin.take(),
            output: BufReader::new(child.stdout.take().expect("piped")),
            child,
            folder,
        }
    }

    fn send(&mut self, line: &str) {
        let input = self.input.as_mut().expect("not closed yet");
        writeln!(input, "{line}").expect("is read");
    }

    fn receive(&mut self) -> Value {
        let mut line = String::new();
        self.output.read_line(&mut line).expect("reads");
        serde_json::from_str(&line).unwrap_or_else(|e| panic!("{e}: {line:?}"))
    }

    /// Sends a request with these params, and checks that the answer belongs to it.
    fn ask(&mut self, method: &str, params: Value) -> Value {
        self.send(&json!({ "jsonrpc": "2.0", "id": method, "method": method, "params": params }).to_string());
        let answer = self.receive();
        assert_eq!((&answer["jsonrpc"], &answer["id"]), (&json!("2.0"), &json!(method)));
        answer
    }

    /// The same as [`Self::ask`], as a client of the newest protocol does it.
    fn ask_new(&mut self, method: &str, mut params: Value) -> Value {
        params["_meta"] = meta(NEW);
        self.ask(method, params)
    }

    fn initialize(&mut self) -> Value {
        let client = json!({ "name": "test", "version": "1" });
        self.ask(
            "initialize",
            json!({ "protocolVersion": OLD, "capabilities": {}, "clientInfo": client }),
        )
    }

    /// Calls a tool with arguments written by hand. Returns whether it failed, and the text.
    fn call(&mut self, name: &str, arguments: &str) -> (bool, String) {
        let meta = meta(NEW);
        self.send(&format!(
            r#"{{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{{"name":"{name}","arguments":{arguments},"_meta":{meta}}}}}"#
        ));
        let result = &self.receive()["result"];
        assert_eq!(result["resultType"], "complete", "{result}");
        assert_eq!(result["content"].as_array().map(Vec::len), Some(1));
        assert_eq!(result["content"][0]["type"], "text");
        let text = result["content"][0]["text"].as_str().expect("a text");
        (
            result["isError"].as_bool().expect("says whether it failed"),
            text.to_owned(),
        )
    }

    /// A stand-in for the app, which passes on what it was asked.
    fn app(&self, reply: Reply) -> (Listening, Receiver<Request>) {
        let (sender, receiver) = mpsc::channel();
        let path = socket_path(&self.folder).expect("has a place for sockets");
        let listening = listen(&path, move |request| {
            sender.send(request).expect("the test is still there");
            reply.clone()
        });
        (listening.expect("listens"), receiver)
    }
}

impl Drop for Mcp {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = fs::remove_dir_all(&self.folder);
    }
}

fn meta(version: &str) -> Value {
    json!({
        "io.modelcontextprotocol/protocolVersion": version,
        "io.modelcontextprotocol/clientCapabilities": {},
    })
}

#[test]
fn speaks_the_newest_protocol() {
    let mut mcp = Mcp::start("new");
    let discovered = mcp.ask_new("server/discover", json!({}))["result"].clone();
    assert_eq!(discovered["resultType"], "complete");
    assert_eq!(discovered["supportedVersions"], json!([NEW]));
    assert_eq!(discovered["capabilities"], json!({ "tools": {} }));
    assert_eq!(
        discovered["_meta"]["io.modelcontextprotocol/serverInfo"]["name"],
        "magenta"
    );
    let instructions = discovered["instructions"].as_str().expect("has instructions");
    assert!(
        instructions.contains("Inter")
            && instructions.contains("plain names")
            && instructions.contains("call look")
            && instructions.contains("open_design")
            && instructions.contains("Fraunces")
            && instructions.contains("one idea")
            && instructions.contains("each part")
            && instructions.contains("separate canvases")
            && instructions.len() < 1_600,
        "{instructions}"
    );

    let listed = mcp.ask_new("tools/list", json!({}))["result"].clone();
    for result in [&discovered, &listed] {
        assert!(result["ttlMs"].is_u64() && result["cacheScope"].is_string(), "{result}");
    }
    assert_eq!(listed["resultType"], "complete");
    assert_eq!(listed["tools"].as_array().map(Vec::len), Some(5));
}

#[test]
fn refuses_a_version_it_does_not_know_and_a_request_without_one() {
    let mut mcp = Mcp::start("version");
    let error = mcp.ask("server/discover", json!({ "_meta": meta("2031-01-01") }))["error"].clone();
    assert_eq!(error["code"], -32022);
    assert_eq!(error["data"], json!({ "supported": [NEW], "requested": "2031-01-01" }));
    assert_eq!(mcp.ask("tools/list", json!({}))["error"]["code"], -32602);
    let mut half = json!({ "_meta": meta(NEW) });
    half["_meta"]
        .as_object_mut()
        .expect("an object")
        .remove("io.modelcontextprotocol/clientCapabilities");
    assert_eq!(mcp.ask("tools/list", half)["error"]["code"], -32602);
}

#[test]
fn speaks_the_protocol_before_it() {
    let mut mcp = Mcp::start("old");
    let result = mcp.initialize()["result"].clone();
    assert_eq!(result["protocolVersion"], OLD);
    assert_eq!(result["capabilities"], json!({ "tools": {} }));
    assert_eq!(result["serverInfo"]["name"], "magenta");
    assert!(result["instructions"].is_string());
    // A notification gets no answer, so the next one is for the ping.
    mcp.send(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#);
    assert_eq!(mcp.ask("ping", json!({}))["result"], json!({}));
    let listed = mcp.ask("tools/list", json!({}))["result"].clone();
    assert_eq!(
        listed.as_object().expect("an object").keys().collect::<Vec<_>>(),
        ["tools"]
    );
}

#[test]
fn describes_the_tools() {
    let mut mcp = Mcp::start("tools");
    let tools = mcp.ask_new("tools/list", json!({}))["result"]["tools"].clone();
    let tools: Vec<_> = tools.as_array().expect("a list").clone();
    let names: Vec<_> = tools
        .iter()
        .map(|tool| tool["name"].as_str().expect("a name"))
        .collect();
    assert_eq!(names, ["read_design", "open_design", "edit_design", "look", "undo"]);
    for tool in &tools {
        let schema = &tool["inputSchema"];
        assert_eq!(
            (&schema["type"], &schema["additionalProperties"]),
            (&json!("object"), &json!(false))
        );
        assert!(tool["description"].as_str().is_some_and(|text| text.len() < 2_000));
        let changes_nothing = tool["name"] == "read_design" || tool["name"] == "look";
        assert_eq!(tool["annotations"]["readOnlyHint"], changes_nothing);
    }
    let edit = &tools[2]["inputSchema"];
    assert_eq!(edit["required"], json!(["design", "ops"]));
    // References start at the top of the whole schema, not at "ops".
    assert!(edit["$defs"]["frame"].is_object() && edit["properties"]["ops"].get("$defs").is_none());
}

#[test]
fn a_mistake_in_a_message_does_not_stop_it() {
    let mut mcp = Mcp::start("mistakes");
    mcp.initialize();
    assert_eq!(mcp.ask("resources/list", json!({}))["error"]["code"], -32601);
    let unknown = mcp.ask("tools/call", json!({ "name": "dance" }))["error"].clone();
    assert_eq!(unknown["code"], -32602);
    assert!(unknown["message"].as_str().is_some_and(|text| text.contains("dance")));
    assert_eq!(mcp.ask("tools/call", json!([1]))["error"]["code"], -32602);
    for (line, code) in [
        ("{ nope", -32700),
        ("[]", -32600),
        (r#"{"jsonrpc":"2.0","id":1}"#, -32600),
    ] {
        mcp.send(line);
        assert_eq!(mcp.receive()["error"]["code"], code, "{line}");
    }
    mcp.send("");
    assert_eq!(mcp.ask("ping", json!({}))["result"], json!({}));
}

#[test]
fn stops_when_its_input_ends() {
    let mut mcp = Mcp::start("stops");
    mcp.initialize();
    drop(mcp.input.take());
    assert!(mcp.child.wait().expect("ends").success());
    let mut rest = String::new();
    mcp.output.read_line(&mut rest).expect("reads");
    assert_eq!(rest, "", "nothing but answers");
}

#[test]
fn passes_calls_to_the_app_and_answers_back() {
    let mut mcp = Mcp::start("calls");
    let (app, asked) = mcp.app(Ok("done: “1”\n".to_owned().into()));
    let done = (false, "done: “1”\n".to_owned());
    let next = || asked.recv().expect("was asked");
    assert_eq!(mcp.call("read_design", "{}"), done);
    assert_eq!(next(), Request::Read(Part::All));
    assert_eq!(mcp.call("read_design", r#"{"id":"card"}"#), done);
    assert_eq!(next(), Request::Read(Part::Node("card".to_owned())));
    assert_eq!(mcp.call("read_design", r#"{"after":"card"}"#), done);
    assert_eq!(next(), Request::Read(Part::After("card".to_owned())));
    assert_eq!(mcp.call("undo", r#"{"design":"Brand"}"#), done);
    assert_eq!(
        next(),
        Request::Undo {
            design: "Brand".to_owned()
        }
    );
    for (arguments, create) in [
        (r#"{"design":"Brand"}"#, false),
        (r#"{"design":"Brand","create":false}"#, false),
        (r#"{"design":"Brand","create":true}"#, true),
    ] {
        assert_eq!(mcp.call("open_design", arguments), done);
        let design = "Brand".to_owned();
        assert_eq!(next(), Request::Open { design, create });
    }
    for (arguments, ids) in [
        (r#"{"design":"Brand"}"#, vec![]),
        (r#"{"design":"Brand","id":"card"}"#, vec!["card".to_owned()]),
        (
            r#"{"design":"Brand","id":["card","hero"]}"#,
            vec!["card".to_owned(), "hero".to_owned()],
        ),
    ] {
        assert_eq!(mcp.call("look", arguments), done);
        let design = "Brand".to_owned();
        assert_eq!(next(), Request::Look { design, ids });
    }
    assert_eq!(
        mcp.call("edit_design", r#"{"design":"Brand","ops":[{"op":"nonsense","x":0.1}]}"#),
        done
    );
    let ops = json!([{ "op": "nonsense", "x": 0.1 }]);
    assert_eq!(
        next(),
        Request::Edit {
            design: "Brand".to_owned(),
            ops
        },
        "the app checks the operations"
    );

    // Arguments can be left out when a tool needs none.
    assert_eq!(
        mcp.ask_new("tools/call", json!({ "name": "read_design" }))["result"]["isError"],
        false
    );
    drop(app);
    let (_app, _asked) = mcp.app(Err("No design is open in Magenta.".to_owned()));
    assert_eq!(
        mcp.call("read_design", "{}"),
        (true, "No design is open in Magenta.".to_owned())
    );
}

#[test]
fn pictures_come_after_the_text() {
    let mut mcp = Mcp::start("picture");
    let (_app, _asked) = mcp.app(Ok(Answer {
        text: "a card".to_owned(),
        pictures: vec!["iVBORw0KGgo=".to_owned(), "iVBORw0KGgp=".to_owned()],
    }));
    let params = json!({ "name": "look", "arguments": { "design": "Brand" } });
    let result = mcp.ask_new("tools/call", params)["result"].clone();
    assert_eq!(result["isError"], false);
    assert_eq!(
        result["content"],
        json!([
            { "type": "text", "text": "a card" },
            { "type": "image", "data": "iVBORw0KGgo=", "mimeType": "image/png" },
            { "type": "image", "data": "iVBORw0KGgp=", "mimeType": "image/png" },
        ])
    );
}

#[test]
fn arguments_that_are_wrong_never_reach_the_app() {
    let mut mcp = Mcp::start("strict");
    let (_app, asked) = mcp.app(Ok(String::new().into()));
    let cases = [
        ("read_design", r#"{"node":"a"}"#, vec!["\"node\"", "id"]),
        ("read_design", r#"{"id":5}"#, vec!["\"id\"", "text"]),
        (
            "read_design",
            r#"{"id":"a","after":"b"}"#,
            vec!["id", "after", "not both"],
        ),
        ("read_design", "[]", vec!["object"]),
        ("undo", "{}", vec!["\"design\"", "read_design"]),
        ("open_design", "{}", vec!["\"design\"", "read_design"]),
        (
            "open_design",
            r#"{"design":"a","create":"yes"}"#,
            vec!["\"create\"", "true or false"],
        ),
        ("open_design", r#"{"design":"a","new":true}"#, vec!["\"new\"", "create"]),
        ("look", "{}", vec!["\"design\"", "read_design"]),
        ("look", r#"{"design":"a","scale":3}"#, vec!["\"scale\"", "design", "id"]),
        ("look", r#"{"design":"a","id":7}"#, vec!["\"id\"", "a list"]),
        ("look", r#"{"design":"a","id":["b",7]}"#, vec!["\"id\"", "a list"]),
        (
            "look",
            r#"{"design":"a","id":[]}"#,
            vec!["\"id\"", "empty", "leave it out"],
        ),
        ("look", r#"{"design":"a","id":["b","b"]}"#, vec!["\"b\"", "twice"]),
        (
            "look",
            r#"{"design":"a","id":["a","b","c","d","e","f","g"]}"#,
            vec!["at most 6", "7"],
        ),
        ("undo", r#"{"desing":"a"}"#, vec!["\"desing\"", "design"]),
        ("edit_design", r#"{"design":"a"}"#, vec!["\"ops\"", "operations"]),
        (
            "edit_design",
            r#"{"design":"a","ops":[{"op":"update","id":"a","props":{"gap":1,"gap":2}}]}"#,
            vec!["\"gap\"", "twice"],
        ),
    ];
    for (tool, arguments, expected) in cases {
        let (failed, text) = mcp.call(tool, arguments);
        assert!(failed, "{tool} {arguments}: {text}");
        assert!(
            expected.iter().all(|part| text.contains(part)),
            "{tool} {arguments}: {text}"
        );
    }
    assert!(asked.try_recv().is_err());
}

#[test]
fn says_when_magenta_is_not_open() {
    let mut mcp = Mcp::start("closed");
    let (failed, text) = mcp.call("read_design", "{}");
    assert!(
        failed && text.starts_with("Magenta is not open on ") && text.contains("mcp-closed"),
        "{text}"
    );
}
