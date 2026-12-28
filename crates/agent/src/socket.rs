//! The private socket between `magenta-mcp` and the app that is open.

use crate::wire::{Reply, Request};
use serde::de::DeserializeOwned;
use std::{
    env,
    ffi::OsString,
    fs,
    io::{self, BufRead, BufReader, ErrorKind, Read, Write},
    os::unix::{
        fs::{MetadataExt, PermissionsExt},
        net::{UnixListener, UnixStream},
    },
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};

/// Far more than 500 operations need, and too little to fill the memory.
const MAX_REQUEST: usize = 16 << 20;

/// How long a client may take over its request, which it has ready when it connects.
const SEND_TIME: Duration = Duration::from_secs(5);

/// How long an agent waits for the app. A change takes far less, even on a slow disk.
const ANSWER_TIME: Duration = Duration::from_secs(30);

const CLOSED: &str = "Magenta closed before it answered. The change may be saved: read the design before trying again.";
const SILENT: &str = "Magenta did not answer. Ask the user to look at its window. The change may still be made: \
    read the design before trying again.";
const NOT_UNDERSTOOD: &str =
    "Magenta and magenta-mcp do not understand each other. Ask the user to restart both; one may be older.";

/// Where the app that holds this designs folder listens. Each folder has a socket of its own.
///
/// # Errors
/// When the system has no private folder for this user's running programs.
pub fn socket_path(folder: &Path) -> Result<PathBuf, String> {
    let runtime = match env::var_os("XDG_RUNTIME_DIR") {
        Some(path) if !path.is_empty() => PathBuf::from(path),
        _ => {
            let user = fs::metadata("/proc/self").map_err(|e| format!("Could not find out who the user is: {e}"))?;
            PathBuf::from(format!("/run/user/{}", user.uid()))
        }
    };
    let runtime = shared_in(&runtime, env::var_os("FLATPAK_ID"));
    if runtime.is_dir() {
        Ok(path_in(&runtime, folder))
    } else {
        Err(format!(
            "Agents cannot reach Magenta, because {} is not a folder. Set XDG_RUNTIME_DIR.",
            runtime.display()
        ))
    }
}

/// In a Flatpak each program has a runtime folder of its own, except for this part of it.
fn shared_in(runtime: &Path, flatpak: Option<OsString>) -> PathBuf {
    match flatpak.filter(|id| !id.is_empty()) {
        Some(id) => runtime.join("app").join(id),
        None => runtime.to_owned(),
    }
}

fn path_in(runtime: &Path, folder: &Path) -> PathBuf {
    // The same folder can have several paths. One that is not there yet has no app either.
    let folder = fs::canonicalize(folder).unwrap_or_else(|_| folder.to_owned());
    // FNV-1a, because the hash in the standard library may differ between two programs.
    let hash = folder
        .as_os_str()
        .as_encoded_bytes()
        .iter()
        .fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
            (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3)
        });
    runtime.join(format!("magenta-{hash:016x}.sock"))
}

/// Answers agents until it is dropped.
#[derive(Debug)]
pub struct Listening {
    path: PathBuf,
    /// Tells this socket from a later one at the same path.
    file: Identity,
    stop: Arc<AtomicBool>,
}

/// Starts answering requests, each on a thread of its own.
///
/// Takes the place of a socket that is already there, so only the app that holds the designs folder may call this.
///
/// # Errors
/// When the socket cannot be made.
pub fn listen(path: &Path, answer: impl Fn(Request) -> Reply + Send + Sync + 'static) -> io::Result<Listening> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => return Err(error),
        _ => {}
    }
    let listener = UnixListener::bind(path)?;
    // The folder is private too, so nobody can come in before this.
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
    let listening = Listening {
        path: path.to_owned(),
        file: identity(path)?,
        stop: Arc::default(),
    };
    let stop = Arc::clone(&listening.stop);
    thread::Builder::new()
        .name("agents".to_owned())
        .spawn(move || accept(&listener, &stop, &Arc::new(answer)))?;
    Ok(listening)
}

/// With the time, because a new file can get the number of one that was just deleted.
type Identity = (u64, u64, i64, i64);

fn identity(path: &Path) -> io::Result<Identity> {
    fs::symlink_metadata(path).map(|file| (file.dev(), file.ino(), file.ctime(), file.ctime_nsec()))
}

impl Drop for Listening {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if identity(&self.path).is_ok_and(|file| file == self.file) {
            // Wakes the thread, which waits for the next client.
            let _ = UnixStream::connect(&self.path);
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn accept<F: Fn(Request) -> Reply + Send + Sync + 'static>(
    listener: &UnixListener,
    stop: &AtomicBool,
    answer: &Arc<F>,
) {
    for stream in listener.incoming() {
        if stop.load(Ordering::Acquire) {
            return;
        }
        let answer = Arc::clone(answer);
        let started = stream.and_then(|stream| {
            // A client that goes away is not a problem of the app.
            let serve = move || drop(serve(stream, &*answer));
            thread::Builder::new().name("agent".to_owned()).spawn(serve)
        });
        if started.is_err() {
            // Out of threads or files. Without a pause, this would try again without end.
            thread::sleep(Duration::from_millis(100));
        }
    }
}

fn serve(mut stream: UnixStream, answer: &dyn Fn(Request) -> Reply) -> io::Result<()> {
    stream.set_read_timeout(Some(SEND_TIME))?;
    stream.set_write_timeout(Some(SEND_TIME))?;
    let reply = match receive(&stream, MAX_REQUEST) {
        Ok(request) => answer(request),
        Err(error) if error.kind() == ErrorKind::InvalidData => Err(NOT_UNDERSTOOD.to_owned()),
        Err(error) => return Err(error),
    };
    stream.write_all(&line(&reply)?)
}

fn line(message: &impl serde::Serialize) -> io::Result<Vec<u8>> {
    // Line ends inside texts are written as \n, so there is only the one at the end.
    let mut line = serde_json::to_vec(message)?;
    line.push(b'\n');
    Ok(line)
}

/// Reads one line. `InvalidData` when it is complete but not understood, or too long.
fn receive<T: DeserializeOwned>(stream: &UnixStream, limit: usize) -> io::Result<T> {
    let mut line = Vec::new();
    let mut limited = BufReader::new(stream.take(limit as u64));
    limited.read_until(b'\n', &mut line)?;
    if line.last() != Some(&b'\n') && line.len() < limit {
        return Err(ErrorKind::UnexpectedEof.into());
    }
    serde_json::from_slice(&line).map_err(|e| io::Error::new(ErrorKind::InvalidData, e))
}

/// Sends a request to the app that holds `folder`, and waits for its answer.
///
/// # Errors
/// A message for the agent: from the app, or about why the app gave none.
pub fn ask(socket: &Path, folder: &Path, request: &Request) -> Reply {
    ask_within(socket, folder, request, ANSWER_TIME)
}

fn ask_within(socket: &Path, folder: &Path, request: &Request, time: Duration) -> Reply {
    let line = line(request).map_err(|e| e.to_string())?;
    if line.len() > MAX_REQUEST {
        return Err("This is too much for one call: more than 16 MB. Send it in parts.".to_owned());
    }
    let mut stream = UnixStream::connect(socket).map_err(|error| match error.kind() {
        ErrorKind::NotFound | ErrorKind::ConnectionRefused => not_open(folder),
        _ => format!("Could not reach Magenta: {error}."),
    })?;
    let answered = stream
        .set_read_timeout(Some(time))
        .and_then(|()| stream.set_write_timeout(Some(time)))
        .and_then(|()| stream.write_all(&line))
        .and_then(|()| receive::<Reply>(&stream, usize::MAX));
    answered.unwrap_or_else(|error| {
        let message = match error.kind() {
            ErrorKind::WouldBlock | ErrorKind::TimedOut => SILENT,
            ErrorKind::InvalidData => NOT_UNDERSTOOD,
            _ => CLOSED,
        };
        Err(message.to_owned())
    })
}

fn not_open(folder: &Path) -> String {
    format!(
        "Magenta is not open on {}. Ask the user to start it and open a design. If it is open, it uses another \
         folder: MAGENTA_DIR must be the same for Magenta and magenta-mcp.",
        folder.display()
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use magenta_core::Part;
    use std::process;

    #[test]
    fn every_folder_has_a_socket_of_its_own() {
        let runtime = Path::new("/run/user/1");
        let of = |folder: &Path| path_in(runtime, folder);
        assert_eq!(of(Path::new("/nowhere/a")), of(Path::new("/nowhere/a")));
        assert_ne!(of(Path::new("/nowhere/a")), of(Path::new("/nowhere/b")));
        assert!(of(Path::new("/nowhere/a")).starts_with(runtime));

        let link = env::temp_dir().join(format!("magenta-test-{}-link", process::id()));
        std::os::unix::fs::symlink("/usr", &link).expect("links");
        let same = of(&link) == of(Path::new("/usr"));
        fs::remove_file(link).expect("cleans up");
        assert!(same, "the same folder through a link");
    }

    #[test]
    fn a_flatpak_uses_the_folder_that_its_programs_share() {
        let runtime = Path::new("/run/user/1");
        let of = |id: Option<&str>| shared_in(runtime, id.map(OsString::from));
        assert_eq!(of(Some("io.example.App")), Path::new("/run/user/1/app/io.example.App"));
        assert_eq!(of(None), runtime);
        assert_eq!(of(Some("")), runtime);
    }

    #[test]
    fn does_not_wait_forever_for_an_app_that_hangs() {
        let path = env::temp_dir().join(format!("magenta-test-{}-hangs.sock", process::id()));
        // Connecting works without anybody accepting.
        let _app = UnixListener::bind(&path).expect("binds");
        let reply = ask_within(
            &path,
            Path::new("/x"),
            &Request::Read(Part::All),
            Duration::from_millis(50),
        );
        fs::remove_file(path).expect("cleans up");
        // An agent that only tries again could undo a second step.
        let error = reply.expect_err("no answer");
        assert!(
            error.contains("did not answer") && error.contains("read the design"),
            "{error}"
        );
    }
}
