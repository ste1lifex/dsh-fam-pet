use super::*;
use std::io::Write;

const USAGE: &[u8] = br#"{"type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"total_tokens":123},"total_token_usage":{"total_tokens":9876},"model_context_window":1000}}}
"#;

#[test]
fn activity_follows_event_timestamp_even_with_extra_fields() {
    let mut state = Snapshot::default();
    state.apply(br#"{"timestamp":"2026-12-12T12:00:00.000Z","ordinal":12,"type":"event_msg","payload":{"type":"task_started"}}"#);
    assert!(state.running);
    assert_eq!(
        state.active_at,
        Some(SystemTime::UNIX_EPOCH + Duration::from_secs(1797076800))
    );
}

#[test]
fn windows_are_selected_by_duration_and_limit_id() {
    let mut snapshot = Snapshot::default();
    snapshot.apply(br#"{"type":"event_msg","payload":{"type":"token_count","rate_limits":{"limit_id":"codex","primary":{"window_minutes":10080,"used_percent":12},"secondary":{"window_minutes":300,"used_percent":42}}}}"#);
    snapshot.apply(br#"{"type":"event_msg","payload":{"type":"token_count","rate_limits":{"limit_id":"other","primary":{"window_minutes":300,"used_percent":99}}}}"#);
    snapshot.apply(USAGE);
    assert_eq!(snapshot.five_hour.unwrap().used_percent, 42.);
    assert_eq!(snapshot.week.unwrap().used_percent, 12.);
    assert_eq!(snapshot.used, Some(123));
}

#[test]
fn archived_rollout_is_not_a_live_codex() {
    let path = std::env::temp_dir().join(format!("fam-writer-{}.jsonl", std::process::id()));
    let mut file = File::options()
        .write(true)
        .create_new(true)
        .open(&path)
        .unwrap();
    file.write_all(USAGE).unwrap();
    assert!(has_writer(&path));
    drop(file);
    assert!(!has_writer(&path));
    fs::remove_file(path).unwrap();
}

#[test]
fn context_uses_last_request_not_lifetime_total() {
    let mut snapshot = Snapshot::default();
    snapshot.apply(USAGE);
    assert_eq!(snapshot.used, Some(123));
    assert_eq!(snapshot.capacity, Some(1000));
    assert_eq!(snapshot.total, Some(9876));
    snapshot.apply(br#"{"type":"event_msg","payload":{"type":"token_count","info":null}}"#);
    snapshot.apply(b"broken");
    snapshot.apply(br#"{"type":"response_item","payload":{"type":"task_started"}}"#);
    assert!(!snapshot.running);
    assert_eq!(snapshot.used, Some(123));
}

#[test]
fn completion_wins_over_drink_and_compaction_wins_over_both() {
    let mut s = Snapshot {
        total: Some(20),
        ..Default::default()
    };
    s.apply(br#"{"type":"event_msg","payload":{"type":"task_started"}}"#);
    assert!(s.running);
    s.apply(USAGE);
    assert_eq!(s.action, Some("drink"));
    s.apply(br#"{"type":"event_msg","payload":{"type":"task_complete"}}"#);
    assert!(!s.running);
    assert_eq!(s.action, Some("cheer"));
    s.apply(br#"{"type":"compacted","payload":{"message":"ignored"}}"#);
    s.apply(br#"{"type":"event_msg","payload":{"type":"turn_aborted"}}"#);
    assert_eq!(s.action, Some("compaction"));
    assert_eq!(s.used, None);
}

#[test]
fn incremental_reads_ignore_history_and_wait_for_newline() {
    let path = std::env::temp_dir().join(format!("fam-codex-{}.jsonl", std::process::id()));
    let mut file = File::options()
        .read(true)
        .write(true)
        .create_new(true)
        .open(&path)
        .unwrap();
    let mut tail = Tail::default();
    let mut append = |tail: &mut Tail, data: &[u8]| {
        file.seek(SeekFrom::End(0)).unwrap();
        file.write_all(data).unwrap();
        let length = file.metadata().unwrap().len();
        tail.update(&mut file, length).unwrap();
    };
    append(&mut tail, b"{\"type\":\"compacted\"}\n");
    assert_eq!(tail.snapshot.action, None);
    append(
        &mut tail,
        b"{\"type\":\"event_msg\",\"payload\":{\"type\":\"turn_",
    );
    assert_eq!(tail.snapshot.action, None);
    append(&mut tail, b"aborted\"}}\n");
    assert_eq!(tail.snapshot.action, Some("interrupt"));
    append(&mut tail, b"");
    assert_eq!(tail.snapshot.action, None);
    append(&mut tail, USAGE);
    assert_eq!(tail.snapshot.used, Some(123));
    file.set_len(0).unwrap();
    tail.update(&mut file, 0).unwrap();
    assert_eq!(tail.snapshot, Snapshot::default());
    drop(file);
    fs::remove_file(path).unwrap();
}
