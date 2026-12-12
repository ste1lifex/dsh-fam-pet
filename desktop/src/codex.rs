use serde::{Deserialize, Serialize};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};
#[cfg(test)]
mod tests;
use std::{
    collections::HashMap,
    env,
    fs::{self, File},
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    time::{Duration, Instant, SystemTime},
};

// Ignore message bodies, commands, tool outputs, and all unknown fields.
#[derive(Deserialize)]
struct Record {
    timestamp: Option<String>,
    #[serde(rename = "type")]
    kind: String,
    payload: Option<Event>,
}
#[derive(Deserialize)]
struct Event {
    #[serde(rename = "type")]
    kind: Option<String>,
    info: Option<Info>,
    rate_limits: Option<Limits>,
}
#[derive(Deserialize)]
struct Limits {
    limit_id: Option<String>,
    primary: Option<UsageWindow>,
    secondary: Option<UsageWindow>,
}

#[derive(Deserialize, Serialize, Debug, Clone, PartialEq)]
struct UsageWindow {
    window_minutes: u32,
    used_percent: f64,
    resets_at: Option<i64>,
}

#[derive(Deserialize)]
struct IndexedThread {
    id: String,
    thread_name: String,
}

fn thread_title(index: &Path, rollout: &Path) -> Option<String> {
    let stem = rollout.file_stem()?.to_str()?;
    let id = stem.get(stem.len().checked_sub(36)?..)?;
    let mut file = File::open(index).ok()?;
    let len = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(len.saturating_sub(MAX_READ)))
        .ok()?;
    let mut data = Vec::new();
    file.read_to_end(&mut data).ok()?;
    data.rsplit(|b| *b == b'\n').find_map(|line| {
        let entry: IndexedThread = serde_json::from_slice(line).ok()?;
        (entry.id == id).then(|| entry.thread_name.trim().chars().take(120).collect())
    })
}
#[derive(Deserialize)]
struct Info {
    model_context_window: Option<u64>,
    last_token_usage: Option<Tokens>,
    total_token_usage: Option<Tokens>,
}
#[derive(Deserialize)]
struct Tokens {
    total_tokens: u64,
}
#[derive(Default, Clone, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    title: Option<String>,
    five_hour: Option<UsageWindow>,
    week: Option<UsageWindow>,
    #[serde(skip)]
    active_at: Option<SystemTime>,
    used: Option<u64>,
    capacity: Option<u64>,
    total: Option<u64>,
    running: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    action: Option<&'static str>,
}

impl Snapshot {
    fn apply(&mut self, line: &[u8]) {
        let Ok(record) = serde_json::from_slice::<Record>(line) else {
            return;
        };
        if let Some(stamp) = record
            .timestamp
            .and_then(|v| OffsetDateTime::parse(&v, &Rfc3339).ok())
        {
            self.active_at = Some(stamp.into());
        }
        if record.kind == "compacted" {
            self.action = Some("compaction");
            self.used = None;
            return;
        }
        if record.kind != "event_msg" {
            return;
        }
        let Some(event) = record.payload else { return };
        match event.kind.as_deref() {
            Some("task_started") => self.running = true,
            Some("task_complete") => {
                self.running = false;
                if self.action != Some("compaction") {
                    self.action = Some("cheer");
                }
            }
            Some("turn_aborted") => {
                self.running = false;
                if self.action != Some("compaction") {
                    self.action = Some("interrupt");
                }
            }
            Some("token_count") => {
                if let Some(limits) = event.rate_limits {
                    if matches!(limits.limit_id.as_deref(), None | Some("codex")) {
                        for window in [limits.primary, limits.secondary].into_iter().flatten() {
                            if !window.used_percent.is_finite() || window.used_percent < 0. {
                                continue;
                            }
                            match window.window_minutes {
                                300 => self.five_hour = Some(window),
                                10080 => self.week = Some(window),
                                _ => {}
                            }
                        }
                    }
                }
                let Some(info) = event.info else { return };
                if let Some(total) = info.total_token_usage {
                    if self.total.is_some_and(|prev| total.total_tokens > prev) {
                        self.action.get_or_insert("drink");
                    }
                    self.total = Some(total.total_tokens);
                }
                if let Some(last) = info.last_token_usage {
                    self.used = Some(last.total_tokens);
                    self.capacity = info.model_context_window.filter(|v| *v > 0);
                }
            }
            _ => {}
        }
    }
}

// Windows may leave last-write timestamps unchanged until Codex closes the file.
// Rank growing logs by observation time without parsing other chats.
type Activity = HashMap<PathBuf, (u64, SystemTime)>;
fn latest(
    root: &Path,
    depth: u8,
    suffix: &str,
    activity: &mut Activity,
    now: SystemTime,
) -> Option<(SystemTime, PathBuf)> {
    let entries = fs::read_dir(root).ok()?;
    entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let ty = entry.file_type().ok()?;
            if depth > 0 && ty.is_dir() && name.bytes().all(|b| b.is_ascii_digit()) {
                latest(&entry.path(), depth - 1, suffix, activity, now)
            } else if depth == 0
                && ty.is_file()
                && name.starts_with("rollout-")
                && name.ends_with(suffix)
            {
                let path = entry.path();
                let meta = fs::metadata(&path).ok()?;
                let modified = meta.modified().ok()?;
                let seen = match activity.get(&path) {
                    Some((size, _)) if *size != meta.len() => now,
                    Some((_, prev)) => modified.max(*prev),
                    None => modified,
                };
                activity.insert(path.clone(), (meta.len(), seen));
                Some((seen, path))
            } else {
                None
            }
        })
        .max()
}

const MAX_READ: u64 = 2 * 1024 * 1024;
#[derive(Default)]
struct Tail {
    offset: u64,
    snapshot: Snapshot,
    skip_partial: bool,
}

impl Tail {
    fn update(&mut self, file: &mut File, len: u64) -> io::Result<()> {
        let reset = self.offset == 0 || len < self.offset || len - self.offset > MAX_READ;
        if reset {
            *self = Self::default();
            self.offset = len.saturating_sub(MAX_READ);
            self.skip_partial = self.offset > 0;
        }
        self.snapshot.action = None;
        if len == self.offset {
            return Ok(());
        }
        file.seek(SeekFrom::Start(self.offset))?;
        let mut buf = Vec::new();
        file.take(len - self.offset).read_to_end(&mut buf)?;
        for line in buf.split_inclusive(|b| *b == b'\n') {
            if !line.ends_with(b"\n") {
                break;
            }
            self.offset += line.len() as u64;
            if !self.skip_partial {
                self.snapshot.apply(line);
            }
            self.skip_partial = false;
        }
        // Never replay actions from history on startup, switching or truncation.
        if reset {
            self.snapshot.action = None;
        }
        Ok(())
    }
}

// Codex holds its current rollout open for writing. A historical file alone
// must not keep the desktop connected. Never hold this probe handle.
fn has_writer(path: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::{
        Foundation::ERROR_SHARING_VIOLATION,
        Storage::FileSystem::{FILE_SHARE_DELETE, FILE_SHARE_READ},
    };
    File::options()
        .read(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_DELETE)
        .open(path)
        .is_err_and(|err| err.raw_os_error() == Some(ERROR_SHARING_VIOLATION as i32))
}

pub struct Monitor {
    title: Option<String>,
    activity: Activity,
    root: Option<PathBuf>,
    suffix: String,
    path: Option<PathBuf>,
    scanned: Option<Instant>,
    tail: Tail,
}
impl Monitor {
    pub fn new() -> Self {
        let home = env::var_os("CODEX_HOME")
            .map(PathBuf::from)
            .or_else(|| env::var_os("USERPROFILE").map(|p| PathBuf::from(p).join(".codex")));
        let thread = env::var("FAM_CODEX_THREAD").unwrap_or_default();
        Self {
            title: None,
            activity: Activity::new(),
            root: home.map(|p| p.join("sessions")),
            suffix: format!("{thread}.jsonl"),
            path: None,
            scanned: None,
            tail: Tail::default(),
        }
    }
    pub fn poll(&mut self) -> Option<Snapshot> {
        if self
            .scanned
            .is_none_or(|t| t.elapsed() >= Duration::from_secs(5))
        {
            self.scanned = Some(Instant::now());
            let path = latest(
                self.root.as_ref()?,
                3,
                &self.suffix,
                &mut self.activity,
                SystemTime::now(),
            )
            .map(|pair| pair.1)
            .filter(|path| has_writer(path))
            .or_else(|| self.path.clone().filter(|path| has_writer(path)));
            if self.path != path {
                self.path = path;
                self.tail = Tail::default();
            }
            self.title = self.path.as_ref().and_then(|p| {
                thread_title(
                    &self.root.as_ref()?.parent()?.join("session_index.jsonl"),
                    p,
                )
            });
        }
        let mut file = File::open(self.path.as_ref()?).ok()?;
        let metadata = file.metadata().ok()?;
        self.tail.update(&mut file, metadata.len()).ok()?;
        let mut result = self.tail.snapshot.clone();
        result.title.clone_from(&self.title);
        let active_at = result.active_at.or_else(|| metadata.modified().ok())?;
        if active_at.elapsed().unwrap_or_default() > Duration::from_secs(600) {
            result.running = false;
        }
        Some(result)
    }
}
