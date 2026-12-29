//! The Model Context Protocol on stdin and stdout, as far as a server with only tools needs it.
//! <https://modelcontextprotocol.io/specification/2026-07-28/basic>

use crate::{
    tools::{self, Refused},
    wire::{Answer, Reply, Request},
};
use serde::Deserialize;
use serde_json::{Value, json, value::RawValue};
use std::io::{self, BufRead, Write};

/// Every request says which version it uses, and there is no greeting.
const VERSION: &str = "2026-07-28";

/// The one before it, which starts with `initialize`.
const OLD_VERSION: &str = "2025-11-25";

/// How long a client may keep the list of tools, which only changes with a new version of the program.
const KEEP_MS: u64 = 3_600_000;

const INVALID_JSON: i32 = -32700;
const INVALID_REQUEST: i32 = -32600;
const UNKNOWN_METHOD: i32 = -32601;
const INVALID_PARAMS: i32 = -32602;
const UNSUPPORTED_VERSION: i32 = -32022;

/// A request or a notification. Other properties are allowed, because later versions may add some.
#[derive(Deserialize)]
struct Message<'a> {
    id: Option<Value>,
    method: String,
    /// Still text, so that nothing in it is lost before it is checked.
    #[serde(borrow)]
    params: Option<&'a RawValue>,
}

#[derive(Default, Deserialize)]
struct Params {
    #[serde(rename = "_meta")]
    meta: Option<Meta>,
}

#[derive(Deserialize)]
struct Meta {
    #[serde(rename = "io.modelcontextprotocol/protocolVersion")]
    version: Option<String>,
    #[serde(rename = "io.modelcontextprotocol/clientCapabilities")]
    capabilities: Option<Value>,
}

#[derive(Deserialize)]
struct Call<'a> {
    name: String,
    #[serde(borrow)]
    arguments: Option<&'a RawValue>,
}

/// Why a request has no result.
struct Failure {
    code: i32,
    message: String,
    data: Option<Value>,
}

impl Failure {
    fn new(code: i32, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            data: None,
        }
    }
}

/// Which protocol a request uses.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Protocol {
    Old,
    New,
}

/// Answers one message after the other until the input ends.
///
/// # Errors
/// When the client can no longer be read from or written to.
pub fn serve(mut input: impl BufRead, mut output: impl Write, app: impl Fn(&Request) -> Reply) -> io::Result<()> {
    let mut greeted = false;
    let mut line = Vec::new();
    loop {
        line.clear();
        if input.read_until(b'\n', &mut line)? == 0 {
            return Ok(());
        }
        if line.trim_ascii().is_empty() {
            continue;
        }
        if let Some(answer) = answer(&line, &mut greeted, &app) {
            // In one piece. Line ends inside texts are written as \n.
            output.write_all(format!("{answer}\n").as_bytes())?;
            output.flush()?;
        }
    }
}

/// Nothing for a notification.
fn answer(line: &[u8], greeted: &mut bool, app: &impl Fn(&Request) -> Reply) -> Option<Value> {
    let message: Message<'_> = match serde_json::from_slice(line) {
        Ok(message) => message,
        Err(error) => {
            // An answer that can be matched to its request is worth a second look.
            let json: Option<Value> = serde_json::from_slice(line).ok();
            let code = if json.is_some() { INVALID_REQUEST } else { INVALID_JSON };
            let id = json.and_then(|mut json| json.get_mut("id").map(Value::take));
            return Some(failure(&id.unwrap_or_default(), Failure::new(code, error.to_string())));
        }
    };
    let id = message.id?;
    let result = protocol(&message.method, message.params, *greeted)
        .and_then(|protocol| Ok((protocol, result(&message.method, message.params, protocol, app)?)));
    Some(match result {
        Ok((protocol, mut result)) => {
            *greeted |= message.method == "initialize";
            if protocol == Protocol::New {
                result["resultType"] = "complete".into();
            }
            json!({ "jsonrpc": "2.0", "id": id, "result": result })
        }
        Err(error) => failure(&id, error),
    })
}

fn failure(id: &Value, error: Failure) -> Value {
    let mut object = json!({ "code": error.code, "message": error.message });
    if let Some(data) = error.data {
        object["data"] = data;
    }
    json!({ "jsonrpc": "2.0", "id": id, "error": object })
}

/// Each request of the new protocol says so itself. The old one is for clients that sent `initialize`.
fn protocol(method: &str, params: Option<&RawValue>, greeted: bool) -> Result<Protocol, Failure> {
    let invalid = |message: String| Failure::new(INVALID_PARAMS, message);
    let params = params.map_or(Ok(Params::default()), |params| serde_json::from_str(params.get()));
    let meta = params.map_err(|e| invalid(e.to_string()))?.meta;
    let capable = meta.as_ref().is_some_and(|meta| meta.capabilities.is_some());
    match meta.and_then(|meta| meta.version) {
        Some(version) if version != VERSION => Err(Failure {
            code: UNSUPPORTED_VERSION,
            message: format!("Unsupported protocol version {version}"),
            data: Some(json!({ "supported": [VERSION], "requested": version })),
        }),
        Some(_) if capable => Ok(Protocol::New),
        Some(_) => Err(invalid(
            "_meta needs io.modelcontextprotocol/clientCapabilities".to_owned(),
        )),
        None if greeted || method == "initialize" => Ok(Protocol::Old),
        None => Err(invalid(format!(
            "_meta needs io.modelcontextprotocol/protocolVersion, such as {VERSION}"
        ))),
    }
}

fn result(
    method: &str,
    params: Option<&RawValue>,
    protocol: Protocol,
    app: &impl Fn(&Request) -> Reply,
) -> Result<Value, Failure> {
    let server = json!({ "name": "magenta", "title": "Magenta", "version": env!("CARGO_PKG_VERSION") });
    let capabilities = json!({ "tools": {} });
    match (method, protocol) {
        ("initialize", Protocol::Old) => Ok(json!({
            "protocolVersion": OLD_VERSION,
            "capabilities": capabilities,
            "serverInfo": server,
            "instructions": tools::INSTRUCTIONS,
        })),
        ("ping", Protocol::Old) => Ok(json!({})),
        ("server/discover", Protocol::New) => Ok(json!({
            "supportedVersions": [VERSION],
            "capabilities": capabilities,
            "_meta": { "io.modelcontextprotocol/serverInfo": server },
            "instructions": tools::INSTRUCTIONS,
            "ttlMs": KEEP_MS,
            "cacheScope": "public",
        })),
        ("tools/list", Protocol::Old) => Ok(json!({ "tools": tools::list() })),
        ("tools/list", Protocol::New) => {
            Ok(json!({ "tools": tools::list(), "ttlMs": KEEP_MS, "cacheScope": "public" }))
        }
        ("tools/call", _) => call(params, app),
        _ => Err(Failure::new(UNKNOWN_METHOD, format!("Unknown method: {method}"))),
    }
}

fn call(params: Option<&RawValue>, app: &impl Fn(&Request) -> Reply) -> Result<Value, Failure> {
    let params = params.map_or("{}", RawValue::get);
    let call: Call<'_> = serde_json::from_str(params).map_err(|e| Failure::new(INVALID_PARAMS, e.to_string()))?;
    let reply = match tools::read(&call.name, call.arguments) {
        Ok(request) => app(&request),
        // As a result, because clients may keep errors of the protocol from the agent.
        Err(Refused::Arguments(message)) => Err(message),
        Err(Refused::UnknownTool(name)) => {
            return Err(Failure::new(INVALID_PARAMS, format!("Unknown tool: {name}")));
        }
    };
    let failed = reply.is_err();
    let Answer { text, pictures } = reply.unwrap_or_else(Answer::from);
    let mut content = vec![json!({ "type": "text", "text": text })];
    let pictures = pictures.into_iter();
    content.extend(pictures.map(|data| json!({ "type": "image", "data": data, "mimeType": "image/png" })));
    Ok(json!({ "content": content, "isError": failed }))
}
