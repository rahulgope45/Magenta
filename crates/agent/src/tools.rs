//! The tools an agent can use, and their strict arguments.

use crate::wire::Request;
use magenta_core::{OPS_SCHEMA, Part, parse_json};
use serde_json::{Map, Value, json, value::RawValue};

/// The most pictures in one answer. Each takes an agent up to about 3,100 tokens.
const MAX_PARTS: usize = 6;

/// Read by the agent before it uses any tool.
pub(crate) const INSTRUCTIONS: &str = "\
Magenta is a design app on this computer. The user watches while you draw in the design they have open.
- Call read_design before the first edit, and again after the user has changed something. With none open, use open_design.
- Before you draw a new screen, choose one idea that comes from its subject, name or picture and would fit no other one, \
such as a train line that runs through a timetable. Draw it large and with care, and keep the rest quiet.
- Draw with few calls: one create can hold a whole screen, with each layer in the children of its frame.
- Set colors, spacing and radius as tokens first; use them as $name.
- Set text styles such as heading and body next, and give texts a style instead of their own size and weight.
- Pages are separate canvases. Put related screens side by side on the open page.
- Build with row and column frames, gap and padding. Use x and y only at the top level or with \
free, like a photo behind a title.
- Give layers short, plain names, such as Heart rate card.
- \"This\" usually means the selected nodes, which read_design gives.
- Included fonts: Inter, Fraunces (soft serif), Instrument Serif (elegant, only weight 400), Bricolage Grotesque (bold, \
with character), Space Grotesk (technical) and JetBrains Mono. Others may look different.
- When the user gives you a design to follow, ask whether to copy it closely or redesign it.
- After drawing, call look, and once more with a list of the ids of each part if a screen is too long to judge as a whole. \
Fix what is wrong and look again; some findings are deliberate, so judge them by the picture.";

/// Why a call never reached the app.
#[derive(Debug)]
pub(crate) enum Refused {
    UnknownTool(String),
    /// A message for the agent, which can correct it.
    Arguments(String),
}

/// The tools as the protocol lists them.
pub(crate) fn list() -> Value {
    let design = json!({ "type": "string", "description": "The name of the open design, from read_design." });
    let mut ops: Value = serde_json::from_str(OPS_SCHEMA).expect("the schema is valid JSON");
    // References in it start at the top of the schema it is put into.
    let definitions = ops.as_object_mut().and_then(|ops| ops.remove("$defs"));
    json!([
        {
            "name": "read_design",
            "description": "Read the open design, or the names of all designs when none is open. It gives its name, the open page, the ids of the nodes the user selected there, \
                its tokens, text styles and pages, and the nodes of the open page as a tree. A property that is left out has its default value. In a \
                large design, nodes that do not fit are left out, the deepest first; notShown then counts them and gives the first ids. \
                Read one of them with id, or go on after the last one shown with after.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "Read only this node and what is in it, or all of the page with this id." },
                    "after": {
                        "type": "string",
                        "description": "Read the nodes that come after this one in the same frame, or at the top level.",
                    },
                },
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "open_design",
            "description": "Open a design, or create one, when none is open in Magenta. The user sees it at once. When \
                another design is open, this is refused, because the user may be working in it.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "design": { "type": "string", "description": "Its name: one that read_design lists, or a new one of at most 60 characters." },
                    "create": { "type": "boolean", "description": "True makes a new, empty design with this name." },
                },
                "required": ["design"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": false },
        },
        {
            "name": "edit_design",
            "description": "Change the open design. The operations are applied in order: all of them, or none when \
                one is wrong. Together they are one step for undo. The user sees the change at once, and it is saved.",
            "inputSchema": {
                "type": "object",
                "properties": { "design": design, "ops": ops },
                "required": ["design", "ops"],
                "additionalProperties": false,
                "$defs": definitions,
            },
            "annotations": { "readOnlyHint": false },
        },
        {
            "name": "look",
            "description": "See the open page as it is drawn: a picture, and a list of likely mistakes in it. They \
                are overflow, overlap, contrast that is too low, a last line of one word, and fixed values that a \
                token or text style already holds. Put the check of one that is on purpose in intended of its node, and it does \
                not come back. With id, the picture is cut to that node, with what is around and behind it. \
                Look at one part when the text in a picture is too small to read. \
                layers gives the x, y, w and h that each layer ended up with, in the frame it is in, as operations have them. \
                letters does so for the visible letters of a text, whose box is higher, with the baseline of its first line.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "design": design,
                    "id": {
                        "description": "Look only at this node and what is in it, or at the page with this id. A list gives a picture of each node, in that order.",
                        "anyOf": [{ "type": "string" }, { "type": "array", "items": { "type": "string" }, "minItems": 1, "maxItems": MAX_PARTS }],
                    },
                },
                "required": ["design"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "undo",
            "description": "Undo the latest step in the open design, whether you or the user made it.",
            "inputSchema": {
                "type": "object",
                "properties": { "design": design },
                "required": ["design"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": false },
        },
    ])
}

/// Reads a call from the text the agent wrote.
pub(crate) fn read(tool: &str, arguments: Option<&RawValue>) -> Result<Request, Refused> {
    let text = arguments.map_or("{}", RawValue::get);
    let request = match tool {
        "read_design" => Arguments::read(text, tool, &["id", "after"]).and_then(|mut given| {
            match (given.text("id")?, given.text("after")?) {
                (None, None) => Ok(Request::Read(Part::All)),
                (Some(id), None) => Ok(Request::Read(Part::Node(id))),
                (None, Some(id)) => Ok(Request::Read(Part::After(id))),
                (Some(_), Some(_)) => Err("Give read_design either \"id\" or \"after\", not both".to_owned()),
            }
        }),
        "open_design" => Arguments::read(text, tool, &["design", "create"]).and_then(|mut given| {
            let missing =
                "\"design\" is missing; give a name that read_design lists, or a new one with \"create\": true";
            let design = given.text("design")?.ok_or(missing)?;
            let create = given.flag("create")?;
            Ok(Request::Open { design, create })
        }),
        "edit_design" => Arguments::read(text, tool, &["design", "ops"]).and_then(|mut given| {
            let design = given.design()?;
            let ops = given.0.remove("ops");
            let ops = ops.ok_or("\"ops\" is missing; send a list of operations")?;
            Ok(Request::Edit { design, ops })
        }),
        "look" => Arguments::read(text, tool, &["design", "id"]).and_then(|mut given| {
            let (design, ids) = (given.design()?, given.parts()?);
            Ok(Request::Look { design, ids })
        }),
        "undo" => Arguments::read(text, tool, &["design"]).and_then(|mut given| {
            let design = given.design()?;
            Ok(Request::Undo { design })
        }),
        _ => return Err(Refused::UnknownTool(tool.to_owned())),
    };
    request.map_err(Refused::Arguments)
}

struct Arguments(Map<String, Value>);

impl Arguments {
    fn read(text: &str, tool: &str, allowed: &[&str]) -> Result<Self, String> {
        let Value::Object(given) = parse_json(text).map_err(|e| e.to_string())? else {
            return Err("The arguments must be an object with named properties".to_owned());
        };
        match given.keys().find(|key| !allowed.contains(&key.as_str())) {
            Some(key) => Err(format!(
                "{tool} has no argument \"{key}\"; it has {}",
                allowed.join(" and ")
            )),
            None => Ok(Self(given)),
        }
    }

    fn text(&mut self, key: &str) -> Result<Option<String>, String> {
        match self.0.remove(key) {
            None => Ok(None),
            Some(Value::String(text)) => Ok(Some(text)),
            Some(_) => Err(format!("\"{key}\" must be text in quotes")),
        }
    }

    /// The parts to look at: one, or a list of a few.
    fn parts(&mut self) -> Result<Vec<String>, String> {
        let wrong = || "\"id\" must be text in quotes, or a list of those".to_owned();
        let list = match self.0.remove("id") {
            None => return Ok(Vec::new()),
            Some(Value::String(id)) => return Ok(vec![id]),
            Some(Value::Array(list)) => list,
            Some(_) => return Err(wrong()),
        };
        if list.is_empty() {
            return Err("\"id\" is an empty list; leave it out to see the whole page".to_owned());
        }
        if list.len() > MAX_PARTS {
            return Err(format!(
                "Look at at most {MAX_PARTS} parts in one call; got {}",
                list.len()
            ));
        }
        let mut ids = Vec::with_capacity(list.len());
        for id in list {
            let Value::String(id) = id else { return Err(wrong()) };
            if ids.contains(&id) {
                return Err(format!("\"{id}\" is in the list of \"id\" twice"));
            }
            ids.push(id);
        }
        Ok(ids)
    }

    /// False when it is left out.
    fn flag(&mut self, key: &str) -> Result<bool, String> {
        match self.0.remove(key) {
            None => Ok(false),
            Some(Value::Bool(flag)) => Ok(flag),
            Some(_) => Err(format!("\"{key}\" must be true or false")),
        }
    }

    fn design(&mut self) -> Result<String, String> {
        let missing = "\"design\" is missing; give the name of the open design, from read_design";
        self.text("design")?.ok_or_else(|| missing.to_owned())
    }
}
