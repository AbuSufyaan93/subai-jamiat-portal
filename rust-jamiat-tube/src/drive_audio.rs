//! Jamiat Tube — Native Rust Axum 0.7 On-Demand Google Drive Audio Streaming Engine
//! Streams all 1,583+ verified lesson MP3s directly from Google Drive on demand with:
//!  - O(1) in-memory catalog metadata lookup (`0` Drive metadata RPCs per play)
//!  - Tier-L1 RAM Head-Chunk LRU (`256 KiB` x 256 = `64 MiB` max) for ~1 ms HTTP 206 fast-start
//!  - Tier-L2 Bounded Ephemeral Temp-Disk LRU (`512 MiB` max) for <1 ms random byte-range seeking
//!  - Dual upstream driver: Direct Google Drive API v3 `Range` (`GDRIVE_ACCESS_TOKEN` / OAuth Refresh Token)
//!    AND sanctioned `gdrive readonly download <id> -o -` with transient `rateLimitExceeded` retry
//!  - Pointer-intent / Watch-open background head-chunk pre-warming (`?prewarm=1`).

use axum::{
    body::Body,
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::{HashMap, VecDeque},
    fs,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    process::Stdio,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::io::AsyncReadExt;

pub const HEAD_CHUNK_BYTES: usize = 256 * 1024; // 256 KiB (~21.8s at 96 kbps CBR)
pub const DIRECT_WINDOW_BYTES: u64 = 2 * 1024 * 1024; // 2 MiB slice window

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveAudioEntry {
    pub youtube_id: String,
    #[serde(default)]
    pub video_id: String,
    pub drive_file_id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub speaker: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub duration: String,
    #[serde(default)]
    pub duration_sec: u64,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub filename: String,
    #[serde(default = "default_audio_mime")]
    pub mime_type: String,
    pub size_bytes: u64,
}

fn default_audio_mime() -> String {
    "audio/mpeg".to_string()
}

#[derive(Deserialize)]
struct RawCatalogFile {
    #[serde(default)]
    items: Vec<DriveAudioEntry>,
}

struct L1RamHeadLru {
    max_entries: usize,
    order: VecDeque<String>,
    map: HashMap<String, Arc<Vec<u8>>>,
    hits: u64,
    misses: u64,
}

impl L1RamHeadLru {
    fn new(max_entries: usize) -> Self {
        Self {
            max_entries,
            order: VecDeque::with_capacity(max_entries),
            map: HashMap::with_capacity(max_entries),
            hits: 0,
            misses: 0,
        }
    }

    fn get(&mut self, drive_id: &str) -> Option<Arc<Vec<u8>>> {
        if let Some(buf) = self.map.get(drive_id).cloned() {
            self.hits += 1;
            self.order.retain(|k| k != drive_id);
            self.order.push_back(drive_id.to_string());
            Some(buf)
        } else {
            self.misses += 1;
            None
        }
    }

    fn insert(&mut self, drive_id: String, data: Vec<u8>) {
        if data.is_empty() {
            return;
        }
        if self.map.contains_key(&drive_id) {
            self.order.retain(|k| k != &drive_id);
        } else if self.map.len() >= self.max_entries {
            if let Some(oldest) = self.order.pop_front() {
                self.map.remove(&oldest);
            }
        }
        self.order.push_back(drive_id.clone());
        self.map.insert(drive_id, Arc::new(data));
    }
}

#[derive(Clone)]
struct DiskEntry {
    path: PathBuf,
    size: u64,
}

struct L2TempDiskLru {
    dir: PathBuf,
    max_bytes: u64,
    total_bytes: u64,
    order: VecDeque<String>,
    map: HashMap<String, DiskEntry>,
    hits: u64,
}

impl L2TempDiskLru {
    fn new(dir: PathBuf, max_bytes: u64) -> Self {
        let _ = fs::create_dir_all(&dir);
        Self {
            dir,
            max_bytes,
            total_bytes: 0,
            order: VecDeque::new(),
            map: HashMap::new(),
            hits: 0,
        }
    }

    fn get(&mut self, drive_id: &str) -> Option<DiskEntry> {
        let entry = self.map.get(drive_id)?.clone();
        if !entry.path.exists() {
            self.total_bytes = self.total_bytes.saturating_sub(entry.size);
            self.map.remove(drive_id);
            self.order.retain(|k| k != drive_id);
            return None;
        }
        self.hits += 1;
        self.order.retain(|k| k != drive_id);
        self.order.push_back(drive_id.to_string());
        Some(entry)
    }

    fn put_completed(&mut self, drive_id: &str, temp_path: &Path, size: u64) -> Option<PathBuf> {
        let final_path = self.dir.join(format!("{drive_id}.mp3"));
        fs::rename(temp_path, &final_path).ok()?;
        if let Some(old) = self.map.remove(drive_id) {
            self.total_bytes = self.total_bytes.saturating_sub(old.size);
            self.order.retain(|k| k != drive_id);
        }
        self.order.push_back(drive_id.to_string());
        self.map.insert(
            drive_id.to_string(),
            DiskEntry {
                path: final_path.clone(),
                size,
            },
        );
        self.total_bytes += size;

        while self.total_bytes > self.max_bytes && self.order.len() > 1 {
            if let Some(oldest) = self.order.pop_front() {
                if oldest == drive_id {
                    self.order.push_back(oldest);
                    break;
                }
                if let Some(ev) = self.map.remove(&oldest) {
                    let _ = fs::remove_file(&ev.path);
                    self.total_bytes = self.total_bytes.saturating_sub(ev.size);
                }
            }
        }
        Some(final_path)
    }
}

struct CachedOAuthToken {
    access_token: String,
    expires_at: Instant,
}

#[derive(Clone)]
pub struct DriveAudioManager {
    by_key: Arc<HashMap<String, DriveAudioEntry>>,
    ordered_list: Arc<Vec<DriveAudioEntry>>,
    l1_head: Arc<Mutex<L1RamHeadLru>>,
    l2_disk: Arc<Mutex<L2TempDiskLru>>,
    temp_dir: PathBuf,
    http_client: Client,
    oauth_cache: Arc<Mutex<Option<CachedOAuthToken>>>,
}

impl DriveAudioManager {
    pub fn from_catalog_path(catalog_json_path: &Path, temp_dir: PathBuf) -> Self {
        let raw_str = fs::read_to_string(catalog_json_path).unwrap_or_else(|_| "{}".to_string());
        let parsed: RawCatalogFile =
            serde_json::from_str(&raw_str).unwrap_or(RawCatalogFile { items: Vec::new() });

        let mut by_key = HashMap::with_capacity(parsed.items.len() * 2);
        for item in &parsed.items {
            if item.youtube_id.is_empty() || item.drive_file_id.is_empty() {
                continue;
            }
            by_key.insert(item.youtube_id.clone(), item.clone());
            if !item.video_id.is_empty() {
                by_key.insert(item.video_id.clone(), item.clone());
            }
        }

        let http_client = Client::builder()
            .connect_timeout(Duration::from_secs(8))
            .pool_idle_timeout(Duration::from_secs(90))
            .build()
            .expect("DriveAudio reqwest client");

        Self {
            by_key: Arc::new(by_key),
            ordered_list: Arc::new(parsed.items),
            l1_head: Arc::new(Mutex::new(L1RamHeadLru::new(256))),
            l2_disk: Arc::new(Mutex::new(L2TempDiskLru::new(
                temp_dir.clone(),
                512 * 1024 * 1024,
            ))),
            temp_dir,
            http_client,
            oauth_cache: Arc::new(Mutex::new(None)),
        }
    }

    pub fn count(&self) -> usize {
        self.ordered_list.len()
    }

    pub fn resolve(&self, id_or_yt: &str) -> Option<DriveAudioEntry> {
        let clean = id_or_yt.trim();
        if clean.is_empty() || clean.contains('/') || clean.contains('\\') || clean.contains("..") {
            return None;
        }
        if let Some(hit) = self.by_key.get(clean) {
            return Some(hit.clone());
        }
        let stripped = clean
            .strip_prefix("yt-auto-vid-")
            .or_else(|| clean.strip_prefix("yt-auto-reel-"))
            .unwrap_or(clean);
        self.by_key.get(stripped).cloned()
    }

    pub fn catalog_items_json(&self) -> Vec<serde_json::Value> {
        self.ordered_list
            .iter()
            .map(|it| {
                let url = format!("/api/jamiat-tube/public/lesson-audio/{}", it.youtube_id);
                json!({
                    "youtubeId": it.youtube_id,
                    "videoId": it.video_id,
                    "driveFileId": it.drive_file_id,
                    "title": it.title,
                    "speaker": it.speaker,
                    "category": it.category,
                    "duration": it.duration,
                    "durationSec": it.duration_sec,
                    "source": it.source,
                    "filename": it.filename,
                    "mimeType": it.mime_type,
                    "sizeBytes": it.size_bytes,
                    "playableStream": true,
                    "accessStatus": "verified_drive_live_stream",
                    "authorizedAudioUrl": url,
                    "audioStreamUrl": url
                })
            })
            .collect()
    }

    async fn resolve_bearer_token(&self) -> Option<String> {
        if let Ok(tok) = std::env::var("GDRIVE_ACCESS_TOKEN") {
            if !tok.trim().is_empty() {
                return Some(tok);
            }
        }
        if let Ok(guard) = self.oauth_cache.lock() {
            if let Some(cached) = guard.as_ref() {
                if Instant::now() + Duration::from_secs(60) < cached.expires_at {
                    return Some(cached.access_token.clone());
                }
            }
        }
        let cid = std::env::var("GDRIVE_CLIENT_ID").ok()?;
        let csec = std::env::var("GDRIVE_CLIENT_SECRET").ok()?;
        let rtok = std::env::var("GDRIVE_REFRESH_TOKEN").ok()?;
        let resp = self
            .http_client
            .post("https://oauth2.googleapis.com/token")
            .form(&[
                ("client_id", cid.as_str()),
                ("client_secret", csec.as_str()),
                ("refresh_token", rtok.as_str()),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let val: serde_json::Value = resp.json().await.ok()?;
        let access = val.get("access_token")?.as_str()?.to_string();
        let exp = val.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(3600);
        if let Ok(mut guard) = self.oauth_cache.lock() {
            *guard = Some(CachedOAuthToken {
                access_token: access.clone(),
                expires_at: Instant::now() + Duration::from_secs(exp),
            });
        }
        Some(access)
    }
}

pub fn build_audio_headers(
    mime: &str,
    content_len: u64,
    content_range: Option<String>,
    cache_tag: &str,
) -> HeaderMap {
    let mut h = HeaderMap::new();
    if let Ok(v) = HeaderValue::from_str(mime) {
        h.insert(header::CONTENT_TYPE, v);
    }
    h.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    if let Ok(v) = HeaderValue::from_str(&content_len.to_string()) {
        h.insert(header::CONTENT_LENGTH, v);
    }
    if let Some(cr) = content_range {
        if let Ok(v) = HeaderValue::from_str(&cr) {
            h.insert(header::CONTENT_RANGE, v);
        }
    }
    h.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400"),
    );
    h.insert(
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("*"),
    );
    h.insert(
        header::ACCESS_CONTROL_EXPOSE_HEADERS,
        HeaderValue::from_static(
            "Content-Range, Accept-Ranges, Content-Length, Content-Type, X-JT-Audio-Cache",
        ),
    );
    h.insert(
        header::HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("cross-origin"),
    );
    if let Ok(v) = HeaderValue::from_str(cache_tag) {
        h.insert(header::HeaderName::from_static("x-jt-audio-cache"), v);
    }
    h
}

pub fn parse_byte_range(
    headers: &HeaderMap,
    total: u64,
) -> Result<(bool, bool, u64, u64), StatusCode> {
    if total == 0 {
        return Err(StatusCode::RANGE_NOT_SATISFIABLE);
    }
    let Some(raw) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) else {
        return Ok((false, true, 0, total.saturating_sub(1)));
    };
    let Some(spec) = raw.trim().strip_prefix("bytes=") else {
        return Err(StatusCode::RANGE_NOT_SATISFIABLE);
    };
    let Some((s_str, e_str)) = spec.split_once('-') else {
        return Err(StatusCode::RANGE_NOT_SATISFIABLE);
    };
    if s_str.is_empty() && e_str.is_empty() {
        return Err(StatusCode::RANGE_NOT_SATISFIABLE);
    }
    if s_str.is_empty() {
        let suffix: u64 = e_str.parse().map_err(|_| StatusCode::RANGE_NOT_SATISFIABLE)?;
        if suffix == 0 {
            return Err(StatusCode::RANGE_NOT_SATISFIABLE);
        }
        return Ok((true, false, total.saturating_sub(suffix), total - 1));
    }
    let start: u64 = s_str.parse().map_err(|_| StatusCode::RANGE_NOT_SATISFIABLE)?;
    let is_open_zero = start == 0 && e_str.is_empty();
    let end: u64 = if e_str.is_empty() {
        total - 1
    } else {
        e_str
            .parse::<u64>()
            .map_err(|_| StatusCode::RANGE_NOT_SATISFIABLE)?
            .min(total - 1)
    };
    if start > end || start >= total {
        return Err(StatusCode::RANGE_NOT_SATISFIABLE);
    }
    Ok((true, is_open_zero, start, end))
}

#[derive(Deserialize, Default)]
pub struct AudioStreamQuery {
    #[serde(default)]
    pub prewarm: Option<String>,
}

pub async fn stream_drive_lesson_audio(
    mgr: &DriveAudioManager,
    method: Method,
    headers: &HeaderMap,
    video_id: &str,
    q: &AudioStreamQuery,
) -> Response {
    let Some(item) = mgr.resolve(video_id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "code": "LESSON_AUDIO_NOT_IN_CATALOG" })),
        )
            .into_response();
    };

    if q.prewarm.as_deref() == Some("1") {
        let mgr_bg = mgr.clone();
        let item_bg = item.clone();
        tokio::spawn(async move {
            let already = mgr_bg
                .l1_head
                .lock()
                .map(|mut g| g.get(&item_bg.drive_file_id).is_some())
                .unwrap_or(false);
            if !already {
                let end = (HEAD_CHUNK_BYTES as u64).min(item_bg.size_bytes).saturating_sub(1);
                let _ = populate_via_gdrive_cli(&mgr_bg, &item_bg, 0, end).await;
            }
        });
        return Json(json!({ "ok": true, "prewarm": "scheduled", "youtubeId": item.youtube_id }))
            .into_response();
    }

    let disk_hit = mgr
        .l2_disk
        .lock()
        .ok()
        .and_then(|mut g| g.get(&item.drive_file_id));
    let total = disk_hit.as_ref().map(|d| d.size).unwrap_or(item.size_bytes);

    let (has_range, is_open_zero, start, end) = match parse_byte_range(headers, total) {
        Ok(t) => t,
        Err(st) => {
            let mut h = HeaderMap::new();
            if let Ok(v) = HeaderValue::from_str(&format!("bytes */{total}")) {
                h.insert(header::CONTENT_RANGE, v);
            }
            h.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
            return (st, h, Body::empty()).into_response();
        }
    };

    if method == Method::HEAD {
        let status = if has_range {
            StatusCode::PARTIAL_CONTENT
        } else {
            StatusCode::OK
        };
        let cr = has_range.then(|| format!("bytes {start}-{end}/{total}"));
        let h = build_audio_headers(&item.mime_type, end - start + 1, cr, "CATALOG_METADATA_O1");
        return (status, h, Body::empty()).into_response();
    }

    // FAST PATH 1: L2 Bounded Temp-Disk LRU
    if let Some(disk) = disk_hit {
        if let Ok(mut f) = fs::File::open(&disk.path) {
            let len = (end - start + 1) as usize;
            let mut buf = vec![0u8; len];
            if f.seek(SeekFrom::Start(start)).is_ok() && f.read_exact(&mut buf).is_ok() {
                let status = if has_range {
                    StatusCode::PARTIAL_CONTENT
                } else {
                    StatusCode::OK
                };
                let cr = has_range.then(|| format!("bytes {start}-{end}/{total}"));
                let h = build_audio_headers(&item.mime_type, len as u64, cr, "L2_TEMP_LRU_HIT");
                return (status, h, Body::from(buf)).into_response();
            }
        }
    }

    // FAST PATH 2: L1 RAM Head-Chunk Fast-Start
    let head_hit = mgr
        .l1_head
        .lock()
        .ok()
        .and_then(|mut g| g.get(&item.drive_file_id));
    if let Some(head_buf) = head_hit {
        let head_len = head_buf.len() as u64;
        if start < head_len && (end < head_len || (has_range && is_open_zero)) {
            let slice_end = end.min(head_len - 1);
            let slice = head_buf[start as usize..=slice_end as usize].to_vec();
            let h = build_audio_headers(
                &item.mime_type,
                slice.len() as u64,
                Some(format!("bytes {start}-{slice_end}/{total}")),
                "L1_RAM_HEAD_HIT",
            );
            return (StatusCode::PARTIAL_CONTENT, h, Body::from(slice)).into_response();
        }
    }

    // FAST PATH 3: Direct Google Drive API v3 `Range` over HTTP Keep-Alive
    if let Some(bearer) = mgr.resolve_bearer_token().await {
        let eff_end = if has_range && is_open_zero {
            end.min(DIRECT_WINDOW_BYTES - 1)
        } else {
            end
        };
        let url = format!(
            "https://www.googleapis.com/drive/v3/files/{}?alt=media&supportsAllDrives=true",
            item.drive_file_id
        );
        if let Ok(resp) = mgr
            .http_client
            .get(&url)
            .bearer_auth(bearer)
            .header(header::RANGE, format!("bytes={start}-{eff_end}"))
            .send()
            .await
        {
            if resp.status().is_success() || resp.status() == StatusCode::PARTIAL_CONTENT {
                if let Ok(bytes) = resp.bytes().await {
                    if start == 0 {
                        let cap = bytes.len().min(HEAD_CHUNK_BYTES);
                        if let Ok(mut g) = mgr.l1_head.lock() {
                            g.insert(item.drive_file_id.clone(), bytes[..cap].to_vec());
                        }
                    }
                    let actual_end = start + (bytes.len() as u64).saturating_sub(1);
                    let h = build_audio_headers(
                        &item.mime_type,
                        bytes.len() as u64,
                        Some(format!("bytes {start}-{actual_end}/{total}")),
                        "DIRECT_DRIVE_API_RANGE",
                    );
                    return (StatusCode::PARTIAL_CONTENT, h, Body::from(bytes)).into_response();
                }
            }
        }
    }

    // FAST PATH 4: Sanctioned `gdrive readonly download -o -` with transient quota retry
    match populate_via_gdrive_cli(mgr, &item, start, end).await {
        Ok(slice) => {
            let actual_end = start + (slice.len() as u64).saturating_sub(1);
            let h = build_audio_headers(
                &item.mime_type,
                slice.len() as u64,
                Some(format!("bytes {start}-{actual_end}/{total}")),
                "GDRIVE_CLI_POPULATED",
            );
            (StatusCode::PARTIAL_CONTENT, h, Body::from(slice)).into_response()
        }
        Err(err_msg) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "ok": false, "code": "DRIVE_STREAM_FAILED", "message": err_msg })),
        )
            .into_response(),
    }
}

async fn populate_via_gdrive_cli(
    mgr: &DriveAudioManager,
    item: &DriveAudioEntry,
    start: u64,
    end: u64,
) -> Result<Vec<u8>, String> {
    let mut last_err = String::new();
    for attempt in 1..=8 {
        let mut child = tokio::process::Command::new("gdrive")
            .args(["readonly", "download", &item.drive_file_id, "-o", "-"])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("spawn gdrive: {e}"))?;

        let mut stdout = child.stdout.take().ok_or("missing stdout")?;
        let mut stderr = child.stderr.take().ok_or("missing stderr")?;
        let temp_path = mgr.temp_dir.join(format!(
            ".rust_inflight_{}_{}_{}.part",
            item.drive_file_id,
            std::process::id(),
            attempt
        ));
        let mut temp_file = fs::File::create(&temp_path).map_err(|e| e.to_string())?;

        let mut head_vec = Vec::with_capacity(HEAD_CHUNK_BYTES);
        let mut target_slice = Vec::new();
        let mut offset: u64 = 0;
        let mut buf = [0u8; 32 * 1024];

        loop {
            let n = stdout.read(&mut buf).await.map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            let chunk = &buf[..n];
            let _ = temp_file.write_all(chunk);

            if head_vec.len() < HEAD_CHUNK_BYTES {
                let rem = HEAD_CHUNK_BYTES - head_vec.len();
                head_vec.extend_from_slice(&chunk[..rem.min(n)]);
            }

            let chunk_start = offset;
            let chunk_end = offset + (n as u64) - 1;
            if chunk_end >= start && chunk_start <= end {
                let s_idx = start.saturating_sub(chunk_start) as usize;
                let e_idx = (end.min(chunk_end) - chunk_start) as usize;
                target_slice.extend_from_slice(&chunk[s_idx..=e_idx]);
            }
            offset += n as u64;
        }

        let mut err_bytes = Vec::new();
        let _ = stderr.read_to_end(&mut err_bytes).await;
        let err_txt = String::from_utf8_lossy(&err_bytes).trim().to_string();

        let status = child.wait().await.map_err(|e| e.to_string())?;
        if status.success() && offset > 0 {
            if !head_vec.is_empty() {
                if let Ok(mut g) = mgr.l1_head.lock() {
                    g.insert(item.drive_file_id.clone(), head_vec);
                }
            }
            if let Ok(mut g) = mgr.l2_disk.lock() {
                let _ = g.put_completed(&item.drive_file_id, &temp_path, offset);
            }
            return Ok(target_slice);
        }

        let _ = fs::remove_file(&temp_path);
        last_err = format!("gdrive {status}: {err_txt}");
        if offset == 0
            && attempt < 8
            && (err_txt.contains("rateLimitExceeded")
                || err_txt.contains("Quota exceeded")
                || err_txt.contains("503")
                || err_txt.contains("429"))
        {
            tokio::time::sleep(Duration::from_millis(900)).await;
            continue;
        }
        break;
    }
    Err(last_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_byte_range_parsing_and_416() {
        let mut h = HeaderMap::new();
        assert_eq!(parse_byte_range(&h, 10000), Ok((false, true, 0, 9999)));

        h.insert(header::RANGE, HeaderValue::from_static("bytes=0-1"));
        assert_eq!(parse_byte_range(&h, 10000), Ok((true, false, 0, 1)));

        h.insert(header::RANGE, HeaderValue::from_static("bytes=0-"));
        assert_eq!(parse_byte_range(&h, 10000), Ok((true, true, 0, 9999)));

        h.insert(header::RANGE, HeaderValue::from_static("bytes=-500"));
        assert_eq!(parse_byte_range(&h, 10000), Ok((true, false, 9500, 9999)));

        h.insert(header::RANGE, HeaderValue::from_static("bytes=10000-10050"));
        assert_eq!(
            parse_byte_range(&h, 10000),
            Err(StatusCode::RANGE_NOT_SATISFIABLE)
        );
    }

    #[test]
    fn test_catalog_index_and_path_traversal_guard() {
        let crate_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let portal_root = crate_dir.parent().unwrap();
        let catalog_path = portal_root.join("api/jamiat-tube/authorized-audio-catalog.json");
        let tmp = std::env::temp_dir().join("jt_rust_drive_audio_unit_test");
        let mgr = DriveAudioManager::from_catalog_path(&catalog_path, tmp.clone());

        assert!(mgr.count() >= 1580, "Expected >= 1580 catalog items");
        let huj = mgr
            .resolve("v_3EIjyLbHw")
            .expect("Hujurat Lesson 1 must resolve");
        assert_eq!(huj.drive_file_id, "1j2jZ6HoDamqhIpH8UJmiUE7ZZ5MoBjfI");
        assert_eq!(huj.size_bytes, 11_487_756);

        let via_vid = mgr
            .resolve("yt-auto-vid-v_3EIjyLbHw")
            .expect("Video ID prefix must resolve");
        assert_eq!(via_vid.youtube_id, "v_3EIjyLbHw");

        assert!(mgr.resolve("../../package.json").is_none());
        let _ = fs::remove_dir_all(&tmp);
    }
}
