//! Started by a coding agent. Passes its tool calls to the Magenta that is open.

use magenta_agent::{ask, serve, socket_path};
use std::{io, process::ExitCode};

fn main() -> ExitCode {
    let served = serve(io::stdin().lock(), io::stdout().lock(), |request| {
        // Every time, because the designs folder may not be there before Magenta is first opened.
        let folder = magenta_store::designs_folder().map_err(|e| e.to_string())?;
        ask(&socket_path(&folder)?, &folder, request)
    });
    match served {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("magenta-mcp stopped: {error}");
            ExitCode::FAILURE
        }
    }
}
