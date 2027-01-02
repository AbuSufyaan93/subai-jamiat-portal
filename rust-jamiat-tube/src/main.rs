mod db;
mod drive_audio;
mod normalize;
mod scholar_onboarding;
mod study_social;
mod tunnel;
mod youtube;

use axum::{
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, Path as AxumPath, Query, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, patch, post, put},
    Json, Router,
};
use chrono::Utc;
use db::{
    authenticate_user, check_duplicate_youtube_id, compute_search_norm, get_submission_audit_logs,
    get_submission_by_id, get_submission_by_idempotency, get_submission_versions,
    index_transcripts_fts_if_needed, init_schema_and_bootstrap, open_db, push_notification,
    query_submissions_for_actor, random_hex, record_audit_log, resolve_session_token,
    revoke_session_token, sha256_hex, upsert_published_gallery_item, AuthUser, NotificationRecord,
    SubmissionFilterQuery,
};
use normalize::{
    extract_youtube_id, is_excluded_speaker_content, OFFICIAL_CHANNEL_HANDLE, OFFICIAL_CHANNEL_ID,
    OFFICIAL_CHANNEL_NAME_UR,
};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs::{self, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    net::SocketAddr,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tower_http::{
    cors::{AllowOrigin, CorsLayer},
    services::ServeDir,
};
use youtube::{
    direct_youtube_oauth_configured, finalize_and_publish_approved_version,
    try_upload_private_to_official_youtube, verify_youtube_video_ownership,
};

#[derive(Clone)]
pub struct AppState {
    pub db_path: PathBuf,
    pub vault_dir: PathBuf,
    pub portal_root: PathBuf,
    pub http_client: reqwest::Client,
    pub drive_audio: drive_audio::DriveAudioManager,
    pub catalog_youtube_ids: Arc<Mutex<HashSet<String>>>,
    pub verify_known_ids: Arc<Mutex<HashSet<String>>>,
    pub write_lock: Arc<Mutex<()>>,
}

pub(crate) fn json_err(code: StatusCode, err_code: &str, msg_ur: impl Into<String>) -> Response {
    (
        code,
        Json(json!({
            "ok": false,
            "status": "error",
            "code": err_code,
            "message": msg_ur.into()
        })),
    )
        .into_response()
}

fn extract_token_from_headers(headers: &HeaderMap) -> Option<String> {
    if let Some(auth) = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) {
        if let Some(rest) = auth.strip_prefix("Bearer ").or_else(|| auth.strip_prefix("bearer ")) {
            let t = rest.trim();
            if !t.is_empty() {
                return Some(t.to_string());
            }
        }
    }
    if let Some(cookie_hdr) = headers.get(header::COOKIE).and_then(|v| v.to_str().ok()) {
        for part in cookie_hdr.split(';') {
            let kv = part.trim();
            if let Some(val) = kv.strip_prefix("jt_session=") {
                let t = val.trim();
                if !t.is_empty() {
                    return Some(t.to_string());
                }
            }
        }
    }
    None
}

pub(crate) fn require_user(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<(AuthUser, String), Response> {
    let Some(tok) = extract_token_from_headers(headers) else {
        return Err(json_err(
            StatusCode::UNAUTHORIZED,
            "AUTH_REQUIRED",
            "اس کارروائی کے لیے مجاز عالم یا میڈیا ایڈمن اکاؤنٹ سے لاگ اِن ہونا ضروری ہے۔",
        ));
    };
    let conn = open_db(&state.db_path).map_err(|e| {
        json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "DB_ERROR",
            format!("ڈیٹابیس رابطے میں خرابی: {e}"),
        )
    })?;
    match resolve_session_token(&conn, &tok) {
        Ok(Some(u)) => Ok((u, tok)),
        _ => Err(json_err(
            StatusCode::UNAUTHORIZED,
            "SESSION_EXPIRED",
            "آپ کا سیشن ختم ہو چکا ہے یا غیر معتبر ہے؛ براہِ کرم دوبارہ لاگ اِن کریں۔",
        )),
    }
}

pub(crate) fn require_verified_scholar_or_admin(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<(AuthUser, String), Response> {
    let (u, tok) = require_user(state, headers)?;
    if u.role == "scholar" && u.verification_status != "verified" {
        return Err(json_err(
            StatusCode::FORBIDDEN,
            "SCHOLAR_NOT_VERIFIED",
            "اپلوڈ اسٹوڈیو تک رسائی صرف رجسٹریشن اور مجاز میڈیا ایڈمن کی تصدیق و منظوری مکمل ہونے کے بعد حاصل ہوتی ہے۔ آپ اپنے ذاتی پینل میں درخواست کی حیثیت دیکھ سکتے ہیں۔",
        ));
    }
    Ok((u, tok))
}

pub(crate) fn require_media_admin(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<AuthUser, Response> {
    let (u, _) = require_user(state, headers)?;
    if u.role != "media_admin" {
        return Err(json_err(
            StatusCode::FORBIDDEN,
            "ADMIN_ONLY",
            "یہ اختیار صرف مجاز میڈیا ایڈمن کے لیے مخصوص ہے۔",
        ));
    }
    Ok(u)
}

fn load_portal_catalog_youtube_ids(portal_root: &Path) -> HashSet<String> {
    let mut set = HashSet::new();
    let html_path = portal_root.join("video-gallery/index.html");
    if let Ok(html) = fs::read_to_string(&html_path) {
        if let Some(start) = html.find(r#"<script id="ytInitialDataJson" type="application/json">"#) {
            let after = &html[start + r#"<script id="ytInitialDataJson" type="application/json">"#.len()..];
            if let Some(end) = after.find("</script>") {
                if let Ok(arr) = serde_json::from_str::<Vec<Value>>(&after[..end]) {
                    for v in arr {
                        if let Some(yid) = v.get("youtubeId").and_then(|x| x.as_str()) {
                            if !yid.trim().is_empty() {
                                set.insert(yid.trim().to_string());
                            }
                        }
                    }
                }
            }
        }
    }
    set
}

// ============================================================================
// 1. HEALTH & AUTH ENDPOINTS
// ============================================================================

async fn api_health(State(state): State<AppState>) -> impl IntoResponse {
    let direct_oauth = direct_youtube_oauth_configured();
    let catalog_count = state
        .catalog_youtube_ids
        .lock()
        .map(|g| g.len())
        .unwrap_or(0);
    let (fts_count, auth_audio_count) = if let Ok(conn) = open_db(&state.db_path) {
        let fts: i64 = conn
            .query_row("SELECT COUNT(*) FROM transcript_segments_fts", [], |r| r.get(0))
            .unwrap_or(0);
        let aud: i64 = conn
            .query_row("SELECT COUNT(*) FROM catalog_authorized_audio", [], |r| r.get(0))
            .unwrap_or(0);
        (fts, aud)
    } else {
        (0, 0)
    };
    Json(json!({
        "ok": true,
        "service": "jamiat-tube-rust-server",
        "version": "2.5.0",
        "engine": "Rust Axum 0.7 + SQLite WAL + FTS5",
        "officialChannelId": OFFICIAL_CHANNEL_ID,
        "officialChannelHandle": OFFICIAL_CHANNEL_HANDLE,
        "officialChannelName": OFFICIAL_CHANNEL_NAME_UR,
        "officialCatalogVideoCount": catalog_count,
        "ftsIndexedTranscriptSegments": fts_count,
        "authorizedAudioLessonsCount": auth_audio_count + (state.drive_audio.count() as i64),
        "driveAudioReady": true,
        "driveAudioCatalogCount": state.drive_audio.count(),
        "directYoutubeOauthConfigured": direct_oauth,
        "uploadPipelineMode": if direct_oauth {
            "direct_official_channel_private_upload"
        } else {
            "institutional_private_vault_then_admin_official_channel_upload"
        },
        "uploadModeNoticeUr": if direct_oauth {
            "سرکاری یوٹیوب چینل OAuth منسلک ہے: فائل براہِ راست سرکاری چینل پر نجی (Private) اپ لوڈ ہوتی ہے۔"
        } else {
            "فائل ادارے کے محفوظ پرائیویٹ والٹ میں نجی طور پر وصول کی جاتی ہے، اور مجاز میڈیا ایڈمن کی جانچ و سرکاری چینل (@SubaiJamiatAhleHadeesMumbai) پر اپ لوڈ و منظوری کے بعد ہی عام (Public) کی جاتی ہے۔"
        }
    }))
}

#[derive(Deserialize)]
struct LoginReq {
    username: String,
    password: String,
}

async fn api_login(
    State(state): State<AppState>,
    Json(req): Json<LoginReq>,
) -> Response {
    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => {
            return json_err(
                StatusCode::INTERNAL_SERVER_ERROR,
                "DB_ERROR",
                format!("ڈیٹابیس خرابی: {e}"),
            )
        }
    };
    match authenticate_user(&conn, &req.username, &req.password) {
        Ok(Some((user, raw_token))) => {
            let cookie = format!(
                "jt_session={raw_token}; HttpOnly; Path=/; Max-Age=604800; SameSite=Lax"
            );
            let mut resp = Json(json!({
                "ok": true,
                "status": "authenticated",
                "user": user,
                "token": raw_token
            }))
            .into_response();
            if let Ok(hv) = header::HeaderValue::from_str(&cookie) {
                resp.headers_mut().insert(header::SET_COOKIE, hv);
            }
            resp
        }
        Ok(None) => json_err(
            StatusCode::UNAUTHORIZED,
            "INVALID_CREDENTIALS",
            "صارف نام یا پاس ورڈ درست نہیں ہے۔",
        ),
        Err(e) => json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "AUTH_ERROR",
            format!("تصدیق میں تکنیکی خرابی: {e}"),
        ),
    }
}

async fn api_logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Some(tok) = extract_token_from_headers(&headers) {
        let _guard = state.write_lock.lock().unwrap();
        if let Ok(conn) = open_db(&state.db_path) {
            let _ = revoke_session_token(&conn, &tok);
        }
    }
    let mut resp = Json(json!({ "ok": true, "message": "کامیابی سے لاگ آؤٹ ہو گیا۔" })).into_response();
    if let Ok(hv) = header::HeaderValue::from_str("jt_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax") {
        resp.headers_mut().insert(header::SET_COOKIE, hv);
    }
    resp
}

async fn api_me(State(state): State<AppState>, headers: HeaderMap) -> Response {
    match require_user(&state, &headers) {
        Ok((user, _)) => {
            let unread = if let Ok(conn) = open_db(&state.db_path) {
                count_unread_notifications(&conn, &user).unwrap_or(0)
            } else {
                0
            };
            Json(json!({
                "ok": true,
                "authenticated": true,
                "user": user,
                "unreadNotifications": unread
            }))
            .into_response()
        }
        Err(_) => Json(json!({
            "ok": true,
            "authenticated": false,
            "user": null,
            "unreadNotifications": 0
        }))
        .into_response(),
    }
}

// ============================================================================
// 2. RESUMABLE CHUNKED UPLOAD ENGINE
// ============================================================================

#[derive(Deserialize)]
struct UploadInitReq {
    #[serde(default = "default_video_kind")]
    file_kind: String, // "video" | "thumbnail" | "audio"
    filename: String,
    #[serde(default)]
    mime_type: String,
    total_size: i64,
}

fn default_video_kind() -> String {
    "video".to_string()
}

async fn api_upload_init(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<UploadInitReq>,
) -> Response {
    let (user, _) = match require_verified_scholar_or_admin(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    if req.total_size <= 0 || req.total_size > 500 * 1024 * 1024 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INVALID_FILE_SIZE",
            "فائل کا حجم درست نہیں ہے (زیادہ سے زیادہ 500MB کی اجازت ہے)۔",
        );
    }
    let kind = match req.file_kind.as_str() {
        "thumbnail" => "thumbnail",
        "audio" => "audio",
        _ => "video",
    };
    let upload_id = format!("upl_{}_{}", Utc::now().timestamp_millis(), random_hex(8));
    let safe_ext = Path::new(&req.filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>())
        .filter(|e| !e.is_empty())
        .unwrap_or_else(|| match kind {
            "thumbnail" => "jpg".to_string(),
            "audio" => "mp3".to_string(),
            _ => "mp4".to_string(),
        });

    let uploads_dir = state.vault_dir.join("chunks");
    let _ = fs::create_dir_all(&uploads_dir);
    let temp_path = uploads_dir.join(format!("{upload_id}.{safe_ext}.part"));
    if let Err(e) = fs::File::create(&temp_path) {
        return json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "IO_ERROR",
            format!("اپ لوڈ فائل بنانے میں خرابی: {e}"),
        );
    }

    let now = Utc::now().to_rfc3339();
    let mime = if req.mime_type.trim().is_empty() {
        match kind {
            "thumbnail" => "image/jpeg".to_string(),
            "audio" => "audio/mpeg".to_string(),
            _ => "video/mp4".to_string(),
        }
    } else {
        req.mime_type.trim().to_string()
    };

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    if let Err(e) = conn.execute(
        "INSERT INTO upload_sessions
         (upload_id, owner_user_id, file_kind, original_filename, mime_type, total_size, received_bytes, temp_path, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?9)",
        params![
            upload_id,
            user.id,
            kind,
            req.filename,
            mime,
            req.total_size,
            temp_path.to_string_lossy().to_string(),
            now,
            now
        ],
    ) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string());
    }

    Json(json!({
        "ok": true,
        "uploadId": upload_id,
        "receivedBytes": 0,
        "totalSize": req.total_size,
        "chunkSizeRecommended": 524288
    }))
    .into_response()
}

async fn api_upload_status(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(upload_id): AxumPath<String>,
) -> Response {
    let (user, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let row = conn
        .query_row(
            "SELECT owner_user_id, total_size, received_bytes, completed, sha256_hex
             FROM upload_sessions WHERE upload_id = ?1",
            params![upload_id],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                ))
            },
        )
        .optional();
    match row {
        Ok(Some((owner_id, total, received, completed, sha))) => {
            if owner_id != user.id && user.role != "media_admin" {
                return json_err(
                    StatusCode::FORBIDDEN,
                    "FORBIDDEN",
                    "آپ کسی دوسرے صارف کے اپ لوڈ سیشن تک رسائی نہیں رکھتے۔",
                );
            }
            Json(json!({
                "ok": true,
                "uploadId": upload_id,
                "receivedBytes": received,
                "totalSize": total,
                "completed": completed == 1,
                "sha256": sha
            }))
            .into_response()
        }
        Ok(None) => json_err(StatusCode::NOT_FOUND, "UPLOAD_NOT_FOUND", "اپ لوڈ سیشن موجود نہیں۔"),
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    }
}

async fn api_upload_chunk(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(upload_id): AxumPath<String>,
    chunk: Bytes,
) -> Response {
    let (user, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    let offset_hdr = headers
        .get("x-chunk-offset")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<i64>().ok());

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let row = conn
        .query_row(
            "SELECT owner_user_id, file_kind, total_size, received_bytes, temp_path, completed
             FROM upload_sessions WHERE upload_id = ?1",
            params![upload_id],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, i64>(5)?,
                ))
            },
        )
        .optional();

    let (owner_id, kind, total_size, received_bytes, temp_path_str, completed) = match row {
        Ok(Some(v)) => v,
        Ok(None) => {
            return json_err(StatusCode::NOT_FOUND, "UPLOAD_NOT_FOUND", "اپ لوڈ سیشن نہیں ملا۔")
        }
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    if owner_id != user.id && user.role != "media_admin" {
        return json_err(StatusCode::FORBIDDEN, "FORBIDDEN", "غیر مجاز اپ لوڈ سیشن۔");
    }
    if completed == 1 {
        return Json(json!({
            "ok": true,
            "uploadId": upload_id,
            "receivedBytes": total_size,
            "totalSize": total_size,
            "completed": true
        }))
        .into_response();
    }

    if let Some(off) = offset_hdr {
        if off != received_bytes {
            return (
                StatusCode::CONFLICT,
                Json(json!({
                    "ok": false,
                    "code": "OFFSET_MISMATCH",
                    "expectedOffset": received_bytes,
                    "receivedBytes": received_bytes,
                    "totalSize": total_size,
                    "message": "کنکشن دوبارہ جڑنے پر سرور کے محفوظ بائٹ مقام سے اپ لوڈ جاری رکھا جا رہا ہے۔"
                })),
            )
                .into_response();
        }
    }

    let next_received = received_bytes + (chunk.len() as i64);
    if next_received > total_size {
        return json_err(
            StatusCode::BAD_REQUEST,
            "CHUNK_OVERFLOW",
            "موصولہ ڈیٹا فائل کے کل حجم سے متجاوز ہے۔",
        );
    }

    let temp_path = PathBuf::from(&temp_path_str);
    let mut file = match OpenOptions::new().create(true).write(true).open(&temp_path) {
        Ok(f) => f,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "IO_ERROR", e.to_string()),
    };
    if let Err(e) = file.seek(SeekFrom::Start(received_bytes as u64)) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "IO_ERROR", e.to_string());
    }
    if let Err(e) = file.write_all(&chunk) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "IO_ERROR", e.to_string());
    }
    let _ = file.flush();

    let now = Utc::now().to_rfc3339();
    let mut is_done = false;
    let mut sha_hex = String::new();
    let mut final_path_str = String::new();

    if next_received == total_size {
        is_done = true;
        if let Ok(all_bytes) = fs::read(&temp_path) {
            sha_hex = sha256_hex(&all_bytes);
        }
        let target_dir = state.vault_dir.join(&kind);
        let _ = fs::create_dir_all(&target_dir);
        let final_name = temp_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("upload.bin")
            .trim_end_matches(".part");
        let final_path = target_dir.join(final_name);
        if fs::rename(&temp_path, &final_path).is_ok() {
            final_path_str = final_path.to_string_lossy().to_string();
        } else {
            final_path_str = temp_path_str.clone();
        }
    }

    if let Err(e) = conn.execute(
        "UPDATE upload_sessions
         SET received_bytes = ?1, completed = ?2, final_path = ?3, sha256_hex = ?4, updated_at = ?5
         WHERE upload_id = ?6",
        params![
            next_received,
            if is_done { 1 } else { 0 },
            final_path_str,
            sha_hex,
            now,
            upload_id
        ],
    ) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string());
    }

    Json(json!({
        "ok": true,
        "uploadId": upload_id,
        "receivedBytes": next_received,
        "totalSize": total_size,
        "completed": is_done,
        "sha256": sha_hex
    }))
    .into_response()
}

// ============================================================================
// 3. SCHOLAR SUBMISSION, LISTING, PRIVATE STREAMING & REVISION
// ============================================================================

#[derive(Debug, Deserialize)]
struct CreateSubmissionReq {
    #[serde(default)]
    video_format: String, // "video" | "reel"
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    speaker: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    location: String,
    #[serde(default)]
    duration: String,
    #[serde(default)]
    target_playlist_id: String,
    #[serde(default)]
    target_playlist_title: String,
    #[serde(default)]
    tags: String,
    #[serde(default)]
    video_upload_id: String,
    #[serde(default)]
    thumbnail_upload_id: String,
    #[serde(default)]
    audio_upload_id: String,
    #[serde(default)]
    video_url: String,
    #[serde(default = "default_true")]
    consent_youtube_tos: bool,
    #[serde(default = "default_true")]
    consent_rights_manhaj: bool,
    #[serde(default)]
    idempotency_key: String,
}

fn default_true() -> bool {
    true
}

fn resolve_completed_upload(
    conn: &rusqlite::Connection,
    upload_id: &str,
    actor: &AuthUser,
    expected_kind: &str,
) -> Result<(String, String, i64, String), Response> {
    let row = conn
        .query_row(
            "SELECT owner_user_id, file_kind, mime_type, total_size, final_path, sha256_hex, completed
             FROM upload_sessions WHERE upload_id = ?1",
            params![upload_id.trim()],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, i64>(6)?,
                ))
            },
        )
        .optional()
        .map_err(|e| json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()))?;

    let Some((owner_id, kind, mime, size, final_path, sha, completed)) = row else {
        return Err(json_err(
            StatusCode::BAD_REQUEST,
            "UPLOAD_NOT_FOUND",
            "منتخب کردہ اپ لوڈ فائل سرور پر موجود نہیں؛ براہِ کرم دوبارہ اپ لوڈ مکمل کریں۔",
        ));
    };
    if owner_id != actor.id && actor.role != "media_admin" {
        return Err(json_err(
            StatusCode::FORBIDDEN,
            "UPLOAD_OWNERSHIP_MISMATCH",
            "یہ اپ لوڈ فائل آپ کے اکاؤنٹ کی ملکیت نہیں ہے۔",
        ));
    }
    if kind != expected_kind {
        return Err(json_err(
            StatusCode::BAD_REQUEST,
            "UPLOAD_KIND_MISMATCH",
            "فائل کی قسم درست نہیں ہے۔",
        ));
    }
    if completed != 1 || final_path.is_empty() || !Path::new(&final_path).exists() {
        return Err(json_err(
            StatusCode::BAD_REQUEST,
            "UPLOAD_INCOMPLETE",
            "فائل کا اپ لوڈ ابھی نامکمل ہے؛ مکمل ہونے کے بعد جمع کریں۔",
        ));
    }
    Ok((final_path, mime, size, sha))
}

async fn api_create_submission(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateSubmissionReq>,
) -> Response {
    let (actor, _) = match require_verified_scholar_or_admin(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    if actor.role == "scholar" {
        let is_reel_req = req.video_format.trim() == "reel";
        if is_reel_req && !actor.can_upload_reel {
            return json_err(
                StatusCode::FORBIDDEN,
                "REEL_PERMISSION_DISABLED",
                "آپ کے اکاؤنٹ پر فی الحال ریل اپلوڈ کرنے کا اختیار فعال نہیں ہے۔",
            );
        }
        if !is_reel_req && !actor.can_upload_video {
            return json_err(
                StatusCode::FORBIDDEN,
                "VIDEO_PERMISSION_DISABLED",
                "آپ کے اکاؤنٹ پر فی الحال ویڈیو اپلوڈ کرنے کا اختیار فعال نہیں ہے۔",
            );
        }
    }

    let idem_key = headers
        .get("x-idempotency-key")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| req.idempotency_key.trim().to_string());

    // Fast idempotency check before network/IO work
    if !idem_key.is_empty() {
        if let Ok(conn) = open_db(&state.db_path) {
            if let Ok(Some(existing)) = get_submission_by_idempotency(&conn, &idem_key) {
                if existing.scholar_user_id == actor.id || actor.role == "media_admin" {
                    return Json(json!({
                        "ok": true,
                        "idempotentDuplicate": true,
                        "status": "under_review",
                        "message": "یہ درخواست پہلے ہی محفوظ ہو چکی ہے (دہری درخواست روک دی گئی)۔",
                        "submission": existing
                    }))
                    .into_response();
                }
            }
        }
    }

    let title = req.title.trim().to_string();
    if title.chars().count() < 3 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INVALID_TITLE",
            "براہِ کرم ویڈیو یا ریل کا واضح اور درست عنوان درج کریں (کم از کم ۳ حروف)۔",
        );
    }

    if !req.consent_youtube_tos || !req.consent_rights_manhaj {
        return json_err(
            StatusCode::BAD_REQUEST,
            "CONSENT_REQUIRED",
            "یوٹیوب کے لازمی ضوابط، حقوقِ ملکیت اور منہجی شرائط سے رضامندی لازمی ہے۔",
        );
    }

    let speaker = if req.speaker.trim().is_empty() {
        if !actor.scholar_canonical_name.is_empty() {
            actor.scholar_canonical_name.clone()
        } else {
            actor.display_name_ur.clone()
        }
    } else {
        req.speaker.trim().to_string()
    };

    if is_excluded_speaker_content(&format!("{title} {speaker} {}", req.description)) {
        return json_err(
            StatusCode::BAD_REQUEST,
            "EXCLUDED_SPEAKER",
            "ادارتی و منہجی ضابطے کے تحت اس مقرر کا مواد جمع کرنے کی اجازت نہیں ہے۔",
        );
    }

    let has_upload = !req.video_upload_id.trim().is_empty();
    let has_url = !req.video_url.trim().is_empty();
    if !has_upload && !has_url {
        return json_err(
            StatusCode::BAD_REQUEST,
            "MEDIA_REQUIRED",
            "براہِ کرم ویڈیو/ریل فائل اپ لوڈ کریں یا سرکاری یوٹیوب چینل کا لنک درج کریں۔",
        );
    }

    let video_format = if req.video_format.trim() == "video" {
        "video".to_string()
    } else {
        "reel".to_string()
    };

    let mut verified_yt_id = String::new();
    let mut verified_yt_url = String::new();
    let mut yt_privacy = "private".to_string();
    let mut upload_mode = "institutional_private_vault".to_string();

    if has_url {
        let Some(extracted_id) = extract_youtube_id(&req.video_url) else {
            return json_err(
                StatusCode::BAD_REQUEST,
                "INVALID_YOUTUBE_URL",
                "درج کردہ یوٹیوب لنک درست نہیں ہے۔",
            );
        };

        // 1. Check duplicate against portal's existing public catalog AND database submissions
        {
            let cat_ids = state.catalog_youtube_ids.lock().unwrap();
            if cat_ids.contains(&extracted_id) {
                return json_err(
                    StatusCode::CONFLICT,
                    "DUPLICATE_YOUTUBE_VIDEO",
                    format!(
                        "یہ یوٹیوب ویڈیو ({extracted_id}) پہلے ہی جمعیت ٹیوب کی عوامی فہرست میں موجود ہے؛ نقل (Duplicate) بننے سے روک دیا گیا۔"
                    ),
                );
            }
        }
        if let Ok(conn) = open_db(&state.db_path) {
            if let Ok(Some(dup_code)) = check_duplicate_youtube_id(&conn, &extracted_id, None) {
                return json_err(
                    StatusCode::CONFLICT,
                    "DUPLICATE_SUBMISSION",
                    format!(
                        "یہ یوٹیوب ویڈیو پہلے ہی درخواست ({dup_code}) میں درج ہے؛ دہری درخواست روک دی گئی۔"
                    ),
                );
            }
        }

        // 2. Verify that the YouTube video belongs STRICTLY to @SubaiJamiatAhleHadeesMumbai (UCa1cAEfNGnpPnaIqNa_-BJw)
        let verify_ids = state.verify_known_ids.lock().unwrap().clone();
        let chk = verify_youtube_video_ownership(&state.http_client, &extracted_id, &verify_ids).await;
        if !chk.is_official_channel {
            return json_err(
                StatusCode::FORBIDDEN,
                "FOREIGN_YOUTUBE_CHANNEL",
                chk.reason_ur,
            );
        }

        verified_yt_id = extracted_id.clone();
        verified_yt_url = if video_format == "reel" {
            format!("https://www.youtube.com/shorts/{extracted_id}")
        } else {
            format!("https://www.youtube.com/watch?v={extracted_id}")
        };
        upload_mode = "official_channel_verified_link".to_string();
    }

    // Resolve uploaded files inside DB lock, then optionally push direct private upload if OAuth configured
    let (mut priv_video_path, mut video_mime, mut video_size, mut video_sha) =
        (String::new(), "video/mp4".to_string(), 0i64, String::new());
    let mut thumb_path = String::new();
    let mut audio_path = String::new();

    {
        let conn = match open_db(&state.db_path) {
            Ok(c) => c,
            Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
        };
        if has_upload {
            match resolve_completed_upload(&conn, &req.video_upload_id, &actor, "video") {
                Ok((p, m, sz, sha)) => {
                    priv_video_path = p;
                    video_mime = m;
                    video_size = sz;
                    video_sha = sha;
                }
                Err(r) => return r,
            }
        }
        if !req.thumbnail_upload_id.trim().is_empty() {
            match resolve_completed_upload(&conn, &req.thumbnail_upload_id, &actor, "thumbnail") {
                Ok((p, _, _, _)) => thumb_path = p,
                Err(r) => return r,
            }
        }
        if !req.audio_upload_id.trim().is_empty() {
            match resolve_completed_upload(&conn, &req.audio_upload_id, &actor, "audio") {
                Ok((p, _, _, _)) => audio_path = p,
                Err(r) => return r,
            }
        }
    }

    // If video file uploaded and direct YouTube OAuth2 for UCa1cAEfNGnpPnaIqNa_-BJw is configured, upload privately immediately
    if !priv_video_path.is_empty() && verified_yt_id.is_empty() && direct_youtube_oauth_configured()
    {
        if let Ok((yt_id, yt_url)) = try_upload_private_to_official_youtube(
            &state.http_client,
            Path::new(&priv_video_path),
            &title,
            &req.description,
            &req.tags,
        )
        .await
        {
            verified_yt_id = yt_id;
            verified_yt_url = yt_url;
            yt_privacy = "private".to_string();
            upload_mode = "direct_official_channel_private_oauth".to_string();
        }
    }

    let sub_id = format!("jt_sub_{}_{}", Utc::now().timestamp_millis(), random_hex(5));
    let tracking_code = format!(
        "JT-{}-{}",
        Utc::now().format("%Y"),
        100000 + (rand::random::<u32>() % 900000)
    );
    let now = Utc::now().to_rfc3339();
    let category = if req.category.trim().is_empty() {
        "عقیدہ و منہجِ سلف".to_string()
    } else {
        req.category.trim().to_string()
    };
    let duration = if req.duration.trim().is_empty() {
        if video_format == "reel" {
            "0:55".to_string()
        } else {
            "42:15".to_string()
        }
    } else {
        req.duration.trim().to_string()
    };
    let search_norm = compute_search_norm(&title, &actor.display_name_ur, &speaker, &req.description);

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    if !idem_key.is_empty() {
        if let Ok(Some(existing)) = get_submission_by_idempotency(&conn, &idem_key) {
            return Json(json!({
                "ok": true,
                "idempotentDuplicate": true,
                "submission": existing
            }))
            .into_response();
        }
    }

    let idem_opt: Option<&str> = if idem_key.is_empty() {
        None
    } else {
        Some(idem_key.as_str())
    };

    if let Err(e) = conn.execute(
        "INSERT INTO submissions (
            id, tracking_code, scholar_user_id, scholar_name, video_format, title, description,
            speaker, category, location, duration, target_playlist_id, target_playlist_title,
            tags, status, current_version_number, youtube_id, youtube_url, youtube_privacy_status,
            youtube_channel_id, youtube_upload_mode, consent_youtube_tos, consent_rights_manhaj,
            thumbnail_path, authorized_audio_path, idempotency_key, search_norm, created_at, updated_at
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7,
            ?8, ?9, ?10, ?11, ?12, ?13,
            ?14, 'under_review', 1, ?15, ?16, ?17,
            ?18, ?19, 1, 1,
            ?20, ?21, ?22, ?23, ?24, ?25
         )",
        params![
            sub_id,
            tracking_code,
            actor.id,
            actor.display_name_ur,
            video_format,
            title,
            req.description.trim(),
            speaker,
            category,
            req.location.trim(),
            duration,
            if req.target_playlist_id == "none" {
                ""
            } else {
                req.target_playlist_id.trim()
            },
            req.target_playlist_title.trim(),
            req.tags.trim(),
            verified_yt_id,
            verified_yt_url,
            yt_privacy,
            OFFICIAL_CHANNEL_ID,
            upload_mode,
            thumb_path,
            audio_path,
            idem_opt,
            search_norm,
            now,
            now
        ],
    ) {
        return json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "DB_INSERT_ERROR",
            format!("درخواست محفوظ کرنے میں خرابی: {e}"),
        );
    }

    let _ = conn.execute(
        "INSERT INTO submission_versions (
            submission_id, version_number, private_video_path, video_mime_type, video_size_bytes,
            video_sha256, youtube_id, youtube_url, youtube_privacy_status, is_public, notes,
            created_by_user_id, created_at
         ) VALUES (?1, 1, ?2, ?3, ?4, ?5, ?6, ?7, 'private', 0, 'ابتدائی جمع شدہ نجی نسخہ', ?8, ?9)",
        params![
            sub_id,
            priv_video_path,
            video_mime,
            video_size,
            video_sha,
            verified_yt_id,
            verified_yt_url,
            actor.id,
            now
        ],
    );

    let _ = record_audit_log(
        &conn,
        &sub_id,
        1,
        &actor,
        "submit_new",
        "",
        "under_review",
        "",
        &json!({
            "title": title,
            "video_format": video_format,
            "upload_mode": upload_mode,
            "has_private_file": !priv_video_path.is_empty(),
            "youtube_id": verified_yt_id
        }),
    );

    // Notify Media Admin immediately
    let dedup_notif = format!("new_sub_{sub_id}_v1");
    let _ = push_notification(
        &conn,
        None,
        "media_admin",
        &sub_id,
        "new_submission",
        &title,
        "زیرِ جائزہ",
        &format!(
            "نئی {} درخواست از {}: «{}» ({}) مراجعے اور منظوری کی منتظر ہے۔",
            if video_format == "reel" { "ریل" } else { "ویڈیو" },
            actor.display_name_ur,
            title,
            tracking_code
        ),
        &verified_yt_url,
        Some(&dedup_notif),
    );

    let created = get_submission_by_id(&conn, &sub_id).ok().flatten();
    (
        StatusCode::CREATED,
        Json(json!({
            "ok": true,
            "status": "under_review",
            "requiresAdminApproval": true,
            "message": "الحمد للہ! آپ کی درخواست نجی (Private) حیثیت میں «زیرِ جائزہ» کے طور پر محفوظ کر لی گئی ہے اور میڈیا ایڈمن کو فوری اطلاع بھیج دی گئی ہے۔",
            "submission": created
        })),
    )
        .into_response()
}

async fn api_list_submissions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(flt): Query<SubmissionFilterQuery>,
) -> Response {
    let (actor, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    match query_submissions_for_actor(&conn, &actor, &flt) {
        Ok((items, tab_counts, page, per_page, total_filtered)) => {
            let total_pages = ((total_filtered + per_page - 1) / per_page).max(1);
            Json(json!({
                "ok": true,
                "panelRole": actor.role,
                "panelHeadingUr": if actor.role == "media_admin" {
                    "تمام علما کی ویڈیوز اور ریلز"
                } else {
                    "میری ویڈیوز"
                },
                "tabCounts": tab_counts,
                "pagination": {
                    "page": page,
                    "perPage": per_page,
                    "totalItems": total_filtered,
                    "totalPages": total_pages
                },
                "submissions": items
            }))
            .into_response()
        }
        Err(e) => json_err(StatusCode::INTERNAL_SERVER_ERROR, "QUERY_ERROR", e.to_string()),
    }
}

async fn api_get_submission_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
) -> Response {
    let (actor, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let Some(sub) = get_submission_by_id(&conn, &sub_id).ok().flatten() else {
        return json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "مطلوبہ درخواست موجود نہیں۔");
    };

    // Strict ownership enforcement: A scholar CANNOT open another scholar's submission!
    if actor.role != "media_admin" && sub.scholar_user_id != actor.id {
        return json_err(
            StatusCode::FORBIDDEN,
            "CROSS_SCHOLAR_FORBIDDEN",
            "آپ کو کسی دوسرے عالم کی نجی درخواست کھولنے یا دیکھنے کی اجازت نہیں ہے۔",
        );
    }

    let versions = get_submission_versions(&conn, &sub_id).unwrap_or_default();
    let audit_logs = get_submission_audit_logs(&conn, &sub_id).unwrap_or_default();

    Json(json!({
        "ok": true,
        "submission": sub,
        "versions": versions,
        "auditLogs": audit_logs
    }))
    .into_response()
}

#[derive(Deserialize, Default)]
struct StreamQuery {
    #[serde(default)]
    version: Option<i64>,
}

fn stream_file_with_range(path: &Path, mime_type: &str, headers: &HeaderMap) -> Response {
    let Ok(meta) = fs::metadata(path) else {
        return json_err(StatusCode::NOT_FOUND, "FILE_MISSING", "میڈیا فائل دستیاب نہیں۔");
    };
    let file_len = meta.len();
    if file_len == 0 {
        return (StatusCode::OK, [(header::CONTENT_TYPE, mime_type)], Vec::<u8>::new())
            .into_response();
    }

    let range_hdr = headers.get(header::RANGE).and_then(|v| v.to_str().ok());
    let mut start: u64 = 0;
    let mut end: u64 = file_len - 1;
    let mut is_partial = false;

    if let Some(r_str) = range_hdr {
        if let Some(spec) = r_str.strip_prefix("bytes=") {
            let parts: Vec<&str> = spec.split('-').collect();
            if parts.len() == 2 {
                if let Ok(s) = parts[0].trim().parse::<u64>() {
                    if s < file_len {
                        start = s;
                        is_partial = true;
                    }
                }
                if let Ok(e) = parts[1].trim().parse::<u64>() {
                    if e < file_len && e >= start {
                        end = e;
                    }
                } else if is_partial {
                    end = (start + 2 * 1024 * 1024 - 1).min(file_len - 1);
                }
            }
        }
    }

    let read_len = (end - start + 1) as usize;
    let Ok(mut f) = fs::File::open(path) else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "IO_ERROR", "فائل کھولنے میں خرابی۔");
    };
    if f.seek(SeekFrom::Start(start)).is_err() {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "IO_ERROR", "فائل سیک خرابی۔");
    }
    let mut buf = vec![0u8; read_len];
    if f.read_exact(&mut buf).is_err() {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "IO_ERROR", "فائل پڑھنے میں خرابی۔");
    }

    let status = if is_partial {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, read_len.to_string())
        .header(header::CACHE_CONTROL, "private, no-store");

    if is_partial {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{file_len}"),
        );
    }

    builder.body(Body::from(buf)).unwrap_or_else(|_| {
        json_err(StatusCode::INTERNAL_SERVER_ERROR, "STREAM_ERROR", "اسٹریم خرابی۔")
    })
}

async fn api_private_stream(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
    Query(q): Query<StreamQuery>,
) -> Response {
    let (actor, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let Some(sub) = get_submission_by_id(&conn, &sub_id).ok().flatten() else {
        return json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "درخواست موجود نہیں۔");
    };
    if actor.role != "media_admin" && sub.scholar_user_id != actor.id {
        return json_err(
            StatusCode::FORBIDDEN,
            "CROSS_SCHOLAR_FORBIDDEN",
            "آپ کو کسی دوسرے عالم کی نجی ویڈیو چلانے کی اجازت نہیں ہے۔",
        );
    }

    let target_ver = q.version.unwrap_or(sub.current_version_number);
    let ver_row = conn
        .query_row(
            "SELECT private_video_path, video_mime_type FROM submission_versions
             WHERE submission_id = ?1 AND version_number = ?2",
            params![sub_id, target_ver],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .optional();

    match ver_row {
        Ok(Some((p, mime))) if !p.is_empty() && Path::new(&p).exists() => {
            stream_file_with_range(Path::new(&p), &mime, &headers)
        }
        _ => json_err(
            StatusCode::NOT_FOUND,
            "NO_PRIVATE_FILE",
            "اس نسخے کے ساتھ مقامی نجی ویڈیو فائل منسلک نہیں ہے۔",
        ),
    }
}

async fn api_submission_thumbnail(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
) -> Response {
    let (actor, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let row = conn
        .query_row(
            "SELECT scholar_user_id, thumbnail_path FROM submissions WHERE id = ?1",
            params![sub_id],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)),
        )
        .optional();
    match row {
        Ok(Some((owner_id, tp))) => {
            if actor.role != "media_admin" && owner_id != actor.id {
                return json_err(StatusCode::FORBIDDEN, "FORBIDDEN", "غیر مجاز رسائی۔");
            }
            if !tp.is_empty() && Path::new(&tp).exists() {
                stream_file_with_range(Path::new(&tp), "image/jpeg", &headers)
            } else {
                json_err(StatusCode::NOT_FOUND, "NO_THUMB", "تھمب نیل موجود نہیں۔")
            }
        }
        _ => json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "درخواست موجود نہیں۔"),
    }
}

#[derive(Debug, Deserialize)]
struct ReviseSubmissionReq {
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    speaker: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    location: String,
    #[serde(default)]
    duration: String,
    #[serde(default)]
    target_playlist_id: String,
    #[serde(default)]
    target_playlist_title: String,
    #[serde(default)]
    tags: String,
    #[serde(default)]
    video_upload_id: String,
    #[serde(default)]
    thumbnail_upload_id: String,
    #[serde(default)]
    audio_upload_id: String,
    #[serde(default)]
    video_url: String,
    #[serde(default)]
    revision_notes: String,
}

async fn api_revise_submission(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
    Json(req): Json<ReviseSubmissionReq>,
) -> Response {
    let (actor, _) = match require_verified_scholar_or_admin(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };

    let existing = {
        let conn = match open_db(&state.db_path) {
            Ok(c) => c,
            Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
        };
        match get_submission_by_id(&conn, &sub_id) {
            Ok(Some(s)) => s,
            _ => return json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "درخواست موجود نہیں۔"),
        }
    };

    if existing.scholar_user_id != actor.id {
        return json_err(
            StatusCode::FORBIDDEN,
            "OWNER_ONLY",
            "صرف متعلقہ عالم ہی اپنی درخواست میں اصلاح کر کے دوبارہ ارسال کر سکتا ہے۔",
        );
    }

    if existing.status != "rejected" {
        return json_err(
            StatusCode::BAD_REQUEST,
            "NOT_REJECTED_STATE",
            "صرف «مسترد شدہ» درخواست میں اصلاح کر کے دوبارہ منظوری کے لیے بھیجا جا سکتا ہے۔",
        );
    }

    let title = req.title.trim().to_string();
    if title.chars().count() < 3 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INVALID_TITLE",
            "براہِ کرم درست عنوان درج کریں۔",
        );
    }

    let speaker = if req.speaker.trim().is_empty() {
        existing.speaker.clone()
    } else {
        req.speaker.trim().to_string()
    };

    if is_excluded_speaker_content(&format!("{title} {speaker} {}", req.description)) {
        return json_err(
            StatusCode::BAD_REQUEST,
            "EXCLUDED_SPEAKER",
            "ممنوعہ مقرر کا مواد شامل کرنے کی اجازت نہیں ہے۔",
        );
    }

    let has_new_file = !req.video_upload_id.trim().is_empty();
    let has_new_url =
        !req.video_url.trim().is_empty() && req.video_url.trim() != existing.youtube_url;

    let mut next_yt_id = existing.youtube_id.clone();
    let mut next_yt_url = existing.youtube_url.clone();
    let mut new_priv_video = (String::new(), "video/mp4".to_string(), 0i64, String::new());
    let mut new_thumb_path: Option<String> = None;
    let mut new_audio_path: Option<String> = None;

    if has_new_url {
        let Some(extracted_id) = extract_youtube_id(&req.video_url) else {
            return json_err(
                StatusCode::BAD_REQUEST,
                "INVALID_YOUTUBE_URL",
                "درج کردہ نیا یوٹیوب لنک درست نہیں ہے۔",
            );
        };
        {
            let cat_ids = state.catalog_youtube_ids.lock().unwrap();
            if cat_ids.contains(&extracted_id) {
                return json_err(
                    StatusCode::CONFLICT,
                    "DUPLICATE_YOUTUBE_VIDEO",
                    "یہ یوٹیوب ویڈیو پہلے سے عوامی فہرست میں موجود ہے۔",
                );
            }
        }
        if let Ok(conn) = open_db(&state.db_path) {
            if let Ok(Some(dup_code)) =
                check_duplicate_youtube_id(&conn, &extracted_id, Some(&sub_id))
            {
                return json_err(
                    StatusCode::CONFLICT,
                    "DUPLICATE_SUBMISSION",
                    format!("یہ یوٹیوب لنک پہلے سے درخواست ({dup_code}) میں مستعمل ہے۔"),
                );
            }
        }
        let verify_ids = state.verify_known_ids.lock().unwrap().clone();
        let chk =
            verify_youtube_video_ownership(&state.http_client, &extracted_id, &verify_ids).await;
        if !chk.is_official_channel {
            return json_err(StatusCode::FORBIDDEN, "FOREIGN_YOUTUBE_CHANNEL", chk.reason_ur);
        }
        next_yt_id = extracted_id.clone();
        next_yt_url = if existing.video_format == "reel" {
            format!("https://www.youtube.com/shorts/{extracted_id}")
        } else {
            format!("https://www.youtube.com/watch?v={extracted_id}")
        };
    }

    {
        let conn = match open_db(&state.db_path) {
            Ok(c) => c,
            Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
        };
        if has_new_file {
            match resolve_completed_upload(&conn, &req.video_upload_id, &actor, "video") {
                Ok(t) => {
                    new_priv_video = t;
                    // When replacing file without a new URL, clear old YouTube link on active record so old version stays private & unlinked from new version
                    if !has_new_url {
                        next_yt_id.clear();
                        next_yt_url.clear();
                    }
                }
                Err(r) => return r,
            }
        }
        if !req.thumbnail_upload_id.trim().is_empty() {
            match resolve_completed_upload(&conn, &req.thumbnail_upload_id, &actor, "thumbnail") {
                Ok((p, _, _, _)) => new_thumb_path = Some(p),
                Err(r) => return r,
            }
        }
        if !req.audio_upload_id.trim().is_empty() {
            match resolve_completed_upload(&conn, &req.audio_upload_id, &actor, "audio") {
                Ok((p, _, _, _)) => new_audio_path = Some(p),
                Err(r) => return r,
            }
        }
    }

    if has_new_file && next_yt_id.is_empty() && direct_youtube_oauth_configured() {
        if let Ok((yt_id, yt_url)) = try_upload_private_to_official_youtube(
            &state.http_client,
            Path::new(&new_priv_video.0),
            &title,
            &req.description,
            &req.tags,
        )
        .await
        {
            next_yt_id = yt_id;
            next_yt_url = yt_url;
        }
    }

    let media_replaced = has_new_file || has_new_url;
    let next_version = if media_replaced {
        existing.current_version_number + 1
    } else {
        existing.current_version_number
    };

    let now = Utc::now().to_rfc3339();
    let category = if req.category.trim().is_empty() {
        existing.category.clone()
    } else {
        req.category.trim().to_string()
    };
    let duration = if req.duration.trim().is_empty() {
        existing.duration.clone()
    } else {
        req.duration.trim().to_string()
    };
    let search_norm =
        compute_search_norm(&title, &existing.scholar_name, &speaker, &req.description);

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    if media_replaced {
        // Ensure all previous versions strictly remain private (is_public = 0, youtube_privacy_status = 'private')
        let _ = conn.execute(
            "UPDATE submission_versions SET is_public = 0, youtube_privacy_status = 'private'
             WHERE submission_id = ?1",
            params![sub_id],
        );
        let _ = conn.execute(
            "INSERT INTO submission_versions (
                submission_id, version_number, private_video_path, video_mime_type, video_size_bytes,
                video_sha256, youtube_id, youtube_url, youtube_privacy_status, is_public, notes,
                created_by_user_id, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'private', 0, ?9, ?10, ?11)",
            params![
                sub_id,
                next_version,
                new_priv_video.0,
                new_priv_video.1,
                new_priv_video.2,
                new_priv_video.3,
                next_yt_id,
                next_yt_url,
                if req.revision_notes.trim().is_empty() {
                    format!("اصلاح شدہ نیا نجی نسخہ v{next_version}")
                } else {
                    req.revision_notes.trim().to_string()
                },
                actor.id,
                now
            ],
        );
    }

    if let Err(e) = conn.execute(
        "UPDATE submissions SET
            title = ?1,
            description = ?2,
            speaker = ?3,
            category = ?4,
            location = ?5,
            duration = ?6,
            target_playlist_id = ?7,
            target_playlist_title = ?8,
            tags = ?9,
            status = 'under_review',
            current_version_number = ?10,
            youtube_id = ?11,
            youtube_url = ?12,
            youtube_privacy_status = 'private',
            publish_error = '',
            thumbnail_path = COALESCE(?13, thumbnail_path),
            authorized_audio_path = COALESCE(?14, authorized_audio_path),
            search_norm = ?15,
            updated_at = ?16
         WHERE id = ?17",
        params![
            title,
            req.description.trim(),
            speaker,
            category,
            req.location.trim(),
            duration,
            if req.target_playlist_id == "none" {
                ""
            } else {
                req.target_playlist_id.trim()
            },
            req.target_playlist_title.trim(),
            req.tags.trim(),
            next_version,
            next_yt_id,
            next_yt_url,
            new_thumb_path,
            new_audio_path,
            search_norm,
            now,
            sub_id
        ],
    ) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string());
    }

    let _ = record_audit_log(
        &conn,
        &sub_id,
        next_version,
        &actor,
        "scholar_revise_resubmit",
        "rejected",
        "under_review",
        req.revision_notes.trim(),
        &json!({
            "media_replaced": media_replaced,
            "new_version_number": next_version,
            "title": title,
            "youtube_id": next_yt_id
        }),
    );

    let dedup = format!("resub_{sub_id}_v{next_version}_{}", Utc::now().timestamp_millis());
    let _ = push_notification(
        &conn,
        None,
        "media_admin",
        &sub_id,
        "scholar_resubmitted",
        &title,
        "زیرِ جائزہ (دوبارہ ارسال)",
        &format!(
            "{} نے درخواست «{}» (نسخہ v{}) میں اصلاح کر کے دوبارہ منظوری کے لیے ارسال کر دیا ہے۔",
            actor.display_name_ur, title, next_version
        ),
        &next_yt_url,
        Some(&dedup),
    );

    let updated = get_submission_by_id(&conn, &sub_id).ok().flatten();
    Json(json!({
        "ok": true,
        "status": "under_review",
        "mediaReplaced": media_replaced,
        "currentVersionNumber": next_version,
        "message": "الحمد للہ! آپ کی اصلاح محفوظ ہو گئی اور درخواست دوبارہ «زیرِ جائزہ» حیثیت میں میڈیا ایڈمن کو بھیج دی گئی ہے۔",
        "submission": updated
    }))
    .into_response()
}

// ============================================================================
// 4. MEDIA ADMIN PRE-APPROVAL EDIT, DECISION, PUBLISH RETRY & SWEEP
// ============================================================================

#[derive(Debug, Deserialize)]
struct AdminEditMetadataReq {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    speaker: Option<String>,
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    location: Option<String>,
    #[serde(default)]
    duration: Option<String>,
    #[serde(default)]
    target_playlist_id: Option<String>,
    #[serde(default)]
    target_playlist_title: Option<String>,
    #[serde(default)]
    tags: Option<String>,
    #[serde(default)]
    thumbnail_upload_id: Option<String>,
    #[serde(default)]
    official_youtube_url: Option<String>,
}

async fn api_admin_edit_metadata(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
    Json(req): Json<AdminEditMetadataReq>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };

    let existing = {
        let conn = match open_db(&state.db_path) {
            Ok(c) => c,
            Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
        };
        match get_submission_by_id(&conn, &sub_id) {
            Ok(Some(s)) => s,
            _ => return json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "درخواست موجود نہیں۔"),
        }
    };

    let next_title = req
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&existing.title)
        .to_string();
    let next_desc = req
        .description
        .as_deref()
        .map(str::trim)
        .unwrap_or(&existing.description)
        .to_string();
    let next_speaker = req
        .speaker
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&existing.speaker)
        .to_string();
    let next_cat = req
        .category
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&existing.category)
        .to_string();
    let next_loc = req
        .location
        .as_deref()
        .map(str::trim)
        .unwrap_or(&existing.location)
        .to_string();
    let next_dur = req
        .duration
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&existing.duration)
        .to_string();
    let next_pl_id = req
        .target_playlist_id
        .as_deref()
        .map(|s| if s.trim() == "none" { "" } else { s.trim() })
        .unwrap_or(&existing.target_playlist_id)
        .to_string();
    let next_pl_title = req
        .target_playlist_title
        .as_deref()
        .map(str::trim)
        .unwrap_or(&existing.target_playlist_title)
        .to_string();
    let next_tags = req
        .tags
        .as_deref()
        .map(str::trim)
        .unwrap_or(&existing.tags)
        .to_string();

    if is_excluded_speaker_content(&format!("{next_title} {next_speaker} {next_desc}")) {
        return json_err(
            StatusCode::BAD_REQUEST,
            "EXCLUDED_SPEAKER",
            "ممنوعہ مقرر کا نام یا مواد محفوظ کرنے کی اجازت نہیں ہے۔",
        );
    }

    let mut next_yt_id = existing.youtube_id.clone();
    let mut next_yt_url = existing.youtube_url.clone();

    if let Some(raw_yt) = req.official_youtube_url.as_deref().map(str::trim) {
        if !raw_yt.is_empty() && raw_yt != existing.youtube_url {
            let Some(yid) = extract_youtube_id(raw_yt) else {
                return json_err(
                    StatusCode::BAD_REQUEST,
                    "INVALID_YOUTUBE_URL",
                    "درج کردہ یوٹیوب لنک درست نہیں ہے۔",
                );
            };
            let verify_ids = state.verify_known_ids.lock().unwrap().clone();
            let chk = verify_youtube_video_ownership(&state.http_client, &yid, &verify_ids).await;
            if !chk.is_official_channel {
                return json_err(StatusCode::FORBIDDEN, "FOREIGN_YOUTUBE_CHANNEL", chk.reason_ur);
            }
            next_yt_id = yid.clone();
            next_yt_url = if existing.video_format == "reel" {
                format!("https://www.youtube.com/shorts/{yid}")
            } else {
                format!("https://www.youtube.com/watch?v={yid}")
            };
        }
    }

    let mut new_thumb_path: Option<String> = None;
    if let Some(t_uid) = req.thumbnail_upload_id.as_deref().map(str::trim) {
        if !t_uid.is_empty() {
            let conn = match open_db(&state.db_path) {
                Ok(c) => c,
                Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
            };
            match resolve_completed_upload(&conn, t_uid, &admin, "thumbnail") {
                Ok((p, _, _, _)) => new_thumb_path = Some(p),
                Err(r) => return r,
            }
        }
    }

    let now = Utc::now().to_rfc3339();
    let search_norm =
        compute_search_norm(&next_title, &existing.scholar_name, &next_speaker, &next_desc);

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    // CRITICAL INVARIANT: Editing metadata NEVER changes status or publishes!
    if let Err(e) = conn.execute(
        "UPDATE submissions SET
            title = ?1,
            description = ?2,
            speaker = ?3,
            category = ?4,
            location = ?5,
            duration = ?6,
            target_playlist_id = ?7,
            target_playlist_title = ?8,
            tags = ?9,
            youtube_id = ?10,
            youtube_url = ?11,
            thumbnail_path = COALESCE(?12, thumbnail_path),
            search_norm = ?13,
            updated_at = ?14
         WHERE id = ?15",
        params![
            next_title,
            next_desc,
            next_speaker,
            next_cat,
            next_loc,
            next_dur,
            next_pl_id,
            next_pl_title,
            next_tags,
            next_yt_id,
            next_yt_url,
            new_thumb_path,
            search_norm,
            now,
            sub_id
        ],
    ) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string());
    }

    let _ = conn.execute(
        "UPDATE submission_versions SET youtube_id = ?1, youtube_url = ?2
         WHERE submission_id = ?3 AND version_number = ?4",
        params![next_yt_id, next_yt_url, sub_id, existing.current_version_number],
    );

    if existing.status == "published" {
        if let Ok(Some(fresh_pub)) = get_submission_by_id(&conn, &sub_id) {
            let _ = upsert_published_gallery_item(&conn, &fresh_pub);
        }
    }

    let _ = record_audit_log(
        &conn,
        &sub_id,
        existing.current_version_number,
        &admin,
        "admin_edit_metadata_only",
        &existing.status,
        &existing.status,
        "",
        &json!({
            "before_title": existing.title,
            "after_title": next_title,
            "after_tags": next_tags,
            "after_playlist": next_pl_id,
            "youtube_id": next_yt_id,
            "status_preserved": existing.status
        }),
    );

    let updated = get_submission_by_id(&conn, &sub_id).ok().flatten();
    Json(json!({
        "ok": true,
        "publishedByEdit": false,
        "status": existing.status,
        "message": "تبدیلیاں محفوظ کر لی گئیں (صرف ترمیم سے اشاعت نہیں کی گئی، حیثیت بدستور برقرار ہے)۔",
        "submission": updated
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
struct AdminDecisionReq {
    action: String, // "approve" | "reject"
    #[serde(default)]
    reason: String,
    #[serde(default)]
    expected_version_number: Option<i64>,
    #[serde(default)]
    official_youtube_url: Option<String>,
    #[serde(default)]
    simulate_publish_failure: bool,
}

async fn api_admin_decision(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
    Json(req): Json<AdminDecisionReq>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };

    let existing = {
        let conn = match open_db(&state.db_path) {
            Ok(c) => c,
            Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
        };
        match get_submission_by_id(&conn, &sub_id) {
            Ok(Some(s)) => s,
            _ => return json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "درخواست موجود نہیں۔"),
        }
    };

    let act = req.action.trim().to_lowercase();
    if act == "reject" {
        let clean_reason = req.reason.trim();
        if clean_reason.is_empty() {
            return json_err(
                StatusCode::BAD_REQUEST,
                "REJECTION_REASON_REQUIRED",
                "مسترد کرنے کے لیے واضح وجہ درج کرنا لازمی ہے۔ خالی متن یا محض خالی جگہیں قبول نہیں کی جاتیں۔",
            );
        }
        if existing.status != "under_review" {
            return json_err(
                StatusCode::CONFLICT,
                "INVALID_STATE_FOR_REJECT",
                "صرف «زیرِ جائزہ» درخواست پر ہی استرداد کا فیصلہ صادر کیا جا سکتا ہے۔",
            );
        }

        let now = Utc::now().to_rfc3339();
        let _guard = state.write_lock.lock().unwrap();
        let conn = match open_db(&state.db_path) {
            Ok(c) => c,
            Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
        };

        let _ = conn.execute(
            "UPDATE submissions SET status = 'rejected', rejection_reason = ?1, youtube_privacy_status = 'private', updated_at = ?2
             WHERE id = ?3",
            params![clean_reason, now, sub_id],
        );
        let _ = conn.execute(
            "UPDATE submission_versions SET is_public = 0, youtube_privacy_status = 'private'
             WHERE submission_id = ?1",
            params![sub_id],
        );

        let _ = record_audit_log(
            &conn,
            &sub_id,
            existing.current_version_number,
            &admin,
            "admin_reject_for_revision",
            &existing.status,
            "rejected",
            clean_reason,
            &json!({ "permanent_delete": false, "revision_allowed": true }),
        );

        let dedup = format!("reject_{sub_id}_v{}", existing.current_version_number);
        let _ = push_notification(
            &conn,
            Some(existing.scholar_user_id),
            "scholar",
            &sub_id,
            "submission_rejected",
            &existing.title,
            "مسترد شدہ (اصلاح درکار)",
            &format!(
                "آپ کی درخواست «{}» پر مراجعے کے بعد اصلاح تجویز کی گئی ہے۔ وجہ: {} — براہِ کرم «اصلاح کریں» بٹن سے درستگی کر کے دوبارہ ارسال فرمائیں۔",
                existing.title, clean_reason
            ),
            "",
            Some(&dedup),
        );

        let updated = get_submission_by_id(&conn, &sub_id).ok().flatten();
        return Json(json!({
            "ok": true,
            "status": "rejected",
            "deleted": false,
            "message": "درخواست وجہ سمیت «مسترد شدہ» میں منتقل کر دی گئی ہے اور متعلقہ عالم کو اصلاح کے لیے فوری اطلاع بھیج دی گئی ہے۔",
            "submission": updated
        }))
        .into_response();
    }

    if act != "approve" {
        return json_err(StatusCode::BAD_REQUEST, "INVALID_ACTION", "نامعلوم کارروائی۔");
    }

    // STRICT INVARIANT: Media Admin approval applies ONLY to the `under_review` version!
    if existing.status != "under_review" {
        return json_err(
            StatusCode::CONFLICT,
            "ONLY_UNDER_REVIEW_APPROVABLE",
            format!(
                "میڈیا ایڈمن کی منظوری صرف «زیرِ جائزہ» نسخے پر لاگو ہوتی ہے (موجودہ حیثیت: {})۔",
                existing.status_label_ur
            ),
        );
    }
    if let Some(exp_ver) = req.expected_version_number {
        if exp_ver != existing.current_version_number {
            return json_err(
                StatusCode::CONFLICT,
                "VERSION_MISMATCH",
                format!(
                    "اس درخواست کا نیا نسخہ (v{}) آ چکا ہے؛ پرانے نسخے (v{exp_ver}) پر منظوری لاگو نہیں ہو سکتی۔",
                    existing.current_version_number
                ),
            );
        }
    }

    let mut candidate_yt_id = existing.youtube_id.clone();
    if let Some(raw_u) = req.official_youtube_url.as_deref().map(str::trim) {
        if !raw_u.is_empty() {
            let Some(yid) = extract_youtube_id(raw_u) else {
                return json_err(
                    StatusCode::BAD_REQUEST,
                    "INVALID_YOUTUBE_URL",
                    "درج کردہ یوٹیوب لنک درست نہیں ہے۔",
                );
            };
            let verify_ids = state.verify_known_ids.lock().unwrap().clone();
            let chk = verify_youtube_video_ownership(&state.http_client, &yid, &verify_ids).await;
            if !chk.is_official_channel {
                return json_err(StatusCode::FORBIDDEN, "FOREIGN_YOUTUBE_CHANNEL", chk.reason_ur);
            }
            candidate_yt_id = yid;
        }
    }

    execute_approval_and_publish_flow(
        &state,
        &admin,
        &existing,
        if candidate_yt_id.is_empty() {
            None
        } else {
            Some(candidate_yt_id.as_str())
        },
        req.simulate_publish_failure,
        false,
    )
    .await
}

async fn api_admin_retry_publish(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
    body: Option<Json<Value>>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let existing = {
        let conn = match open_db(&state.db_path) {
            Ok(c) => c,
            Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
        };
        match get_submission_by_id(&conn, &sub_id) {
            Ok(Some(s)) => s,
            _ => return json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "درخواست موجود نہیں۔"),
        }
    };
    if existing.status != "approved" {
        return json_err(
            StatusCode::CONFLICT,
            "RETRY_ONLY_FOR_APPROVED",
            "دوبارہ اشاعت کی کوشش صرف «منظور شدہ» (اشاعت کی منتظر) درخواست پر کی جا سکتی ہے۔",
        );
    }

    let mut cand_yt = existing.youtube_id.clone();
    let mut sim_fail = false;
    if let Some(Json(v)) = body {
        if let Some(u) = v.get("official_youtube_url").and_then(|x| x.as_str()) {
            if !u.trim().is_empty() {
                let Some(yid) = extract_youtube_id(u) else {
                    return json_err(
                        StatusCode::BAD_REQUEST,
                        "INVALID_YOUTUBE_URL",
                        "یوٹیوب لنک درست نہیں ہے۔",
                    );
                };
                let verify_ids = state.verify_known_ids.lock().unwrap().clone();
                let chk =
                    verify_youtube_video_ownership(&state.http_client, &yid, &verify_ids).await;
                if !chk.is_official_channel {
                    return json_err(
                        StatusCode::FORBIDDEN,
                        "FOREIGN_YOUTUBE_CHANNEL",
                        chk.reason_ur,
                    );
                }
                cand_yt = yid;
            }
        }
        sim_fail = v
            .get("simulate_publish_failure")
            .and_then(|x| x.as_bool())
            .unwrap_or(false);
    }

    execute_approval_and_publish_flow(
        &state,
        &admin,
        &existing,
        if cand_yt.is_empty() {
            None
        } else {
            Some(cand_yt.as_str())
        },
        sim_fail,
        true,
    )
    .await
}

async fn execute_approval_and_publish_flow(
    state: &AppState,
    admin: &AuthUser,
    existing: &db::SubmissionRecord,
    candidate_yt_id: Option<&str>,
    simulate_fail: bool,
    is_retry: bool,
) -> Response {
    let approved_ver = existing
        .approved_version_number
        .filter(|_| is_retry)
        .unwrap_or(existing.current_version_number);

    let verify_ids = state.verify_known_ids.lock().unwrap().clone();
    let outcome = finalize_and_publish_approved_version(
        &state.http_client,
        candidate_yt_id,
        &existing.video_format,
        &existing.title,
        &existing.description,
        &existing.tags,
        simulate_fail || existing.title.contains("[SIMULATE_YT_PUBLISH_FAIL]"),
        &verify_ids,
    )
    .await;

    let now = Utc::now().to_rfc3339();
    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    if outcome.published {
        // Mark ONLY the approved version public; keep all older versions strictly private!
        let _ = conn.execute(
            "UPDATE submission_versions
             SET is_public = CASE WHEN version_number = ?1 THEN 1 ELSE 0 END,
                 youtube_privacy_status = CASE WHEN version_number = ?1 THEN 'public' ELSE 'private' END,
                 youtube_id = CASE WHEN version_number = ?1 THEN ?2 ELSE youtube_id END,
                 youtube_url = CASE WHEN version_number = ?1 THEN ?3 ELSE youtube_url END
             WHERE submission_id = ?4",
            params![approved_ver, outcome.youtube_id, outcome.youtube_url, existing.id],
        );

        let _ = conn.execute(
            "UPDATE submissions SET
                status = 'published',
                approved_version_number = ?1,
                rejection_reason = '',
                publish_error = '',
                youtube_id = ?2,
                youtube_url = ?3,
                youtube_privacy_status = 'public',
                youtube_views = ?4,
                updated_at = ?5,
                published_at = COALESCE(published_at, ?5)
             WHERE id = ?6",
            params![
                approved_ver,
                outcome.youtube_id,
                outcome.youtube_url,
                outcome.youtube_views,
                now,
                existing.id
            ],
        );

        if let Ok(Some(fresh)) = get_submission_by_id(&conn, &existing.id) {
            let _ = upsert_published_gallery_item(&conn, &fresh);
            state
                .verify_known_ids
                .lock()
                .unwrap()
                .insert(outcome.youtube_id.clone());
        }

        let _ = record_audit_log(
            &conn,
            &existing.id,
            approved_ver,
            admin,
            if is_retry {
                "admin_retry_publish_succeeded"
            } else {
                "admin_approve_and_publish"
            },
            &existing.status,
            "published",
            "",
            &json!({
                "approved_version": approved_ver,
                "youtube_id": outcome.youtube_id,
                "youtube_url": outcome.youtube_url
            }),
        );

        let dedup = format!("published_{}_v{}", existing.id, approved_ver);
        let _ = push_notification(
            &conn,
            Some(existing.scholar_user_id),
            "scholar",
            &existing.id,
            "submission_published",
            &existing.title,
            "شائع شدہ",
            &format!(
                "الحمد للہ! آپ کا بیان/کلپ «{}» منظور ہو کر سرکاری یوٹیوب چینل اور جمعیت ٹیوب گیلری میں شائع ہو چکا ہے۔ اصل لنک: {}",
                existing.title, outcome.youtube_url
            ),
            &outcome.youtube_url,
            Some(&dedup),
        );

        let updated = get_submission_by_id(&conn, &existing.id).ok().flatten();
        Json(json!({
            "ok": true,
            "status": "published",
            "youtubeUrl": outcome.youtube_url,
            "message": "الحمد للہ! منظور شدہ نسخہ سرکاری یوٹیوب چینل پر عام (Public) ہو کر جمعیت ٹیوب گیلری اور متعلقہ پلے لسٹ میں شامل کر دیا گیا اور عالم کو اصل لنک بھیج دیا گیا۔",
            "submission": updated
        }))
        .into_response()
    } else {
        // Publication failed or awaiting OAuth/YouTube confirmation -> Stay in `approved` («منظور شدہ») with error & Retry option!
        let _ = conn.execute(
            "UPDATE submissions SET
                status = 'approved',
                approved_version_number = ?1,
                rejection_reason = '',
                publish_error = ?2,
                youtube_id = CASE WHEN ?3 != '' THEN ?3 ELSE youtube_id END,
                youtube_privacy_status = 'private',
                updated_at = ?4
             WHERE id = ?5",
            params![
                approved_ver,
                outcome.error_reason_ur,
                outcome.youtube_id,
                now,
                existing.id
            ],
        );

        let _ = record_audit_log(
            &conn,
            &existing.id,
            approved_ver,
            admin,
            if is_retry {
                "admin_retry_publish_failed"
            } else {
                "admin_approved_publish_pending"
            },
            &existing.status,
            "approved",
            &outcome.error_reason_ur,
            &json!({ "approved_version": approved_ver }),
        );

        if !is_retry {
            let dedup = format!("approved_{}_v{}", existing.id, approved_ver);
            let _ = push_notification(
                &conn,
                Some(existing.scholar_user_id),
                "scholar",
                &existing.id,
                "submission_approved",
                &existing.title,
                "منظور شدہ",
                &format!(
                    "آپ کی درخواست «{}» کو میڈیا ایڈمن کی منظوری مل چکی ہے؛ یوٹیوب پر حتمی اشاعت کی تصدیق مکمل ہوتے ہی اصل لنک ارسال کر دیا جائے گا۔",
                    existing.title
                ),
                "",
                Some(&dedup),
            );
        }

        let updated = get_submission_by_id(&conn, &existing.id).ok().flatten();
        Json(json!({
            "ok": true,
            "status": "approved",
            "publishConfirmed": false,
            "publishError": outcome.error_reason_ur,
            "message": format!("منظوری محفوظ کر لی گئی («منظور شدہ»)، لیکن ابھی اشاعت کی تصدیق نہیں ہو سکی: {}", outcome.error_reason_ur),
            "submission": updated
        }))
        .into_response()
    }
}

#[derive(Deserialize, Default)]
struct SweepReq {
    #[serde(default, alias = "simulate_unavailable_youtube_ids")]
    mark_unavailable_youtube_ids: Vec<String>, // Used in sandbox verification without mutating real YouTube
}

async fn api_admin_youtube_sweep(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Option<Json<SweepReq>>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };

    let forced_unavailable: HashSet<String> = body
        .map(|Json(b)| b.mark_unavailable_youtube_ids.into_iter().collect())
        .unwrap_or_default();

    let published_rows: Vec<(String, String, String)> = {
        let conn = match open_db(&state.db_path) {
            Ok(c) => c,
            Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
        };
        let mut stmt = conn
            .prepare(
                "SELECT submission_id, youtube_id, title FROM public_gallery_items WHERE is_active_on_youtube = 1",
            )
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .filter_map(Result::ok)
            .collect()
    };

    let empty_known = HashSet::new();
    let mut deactivated = Vec::new();
    for (sub_id, yt_id, title) in published_rows {
        let is_gone = if forced_unavailable.contains(&yt_id) {
            true
        } else {
            let chk = verify_youtube_video_ownership(&state.http_client, &yt_id, &empty_known).await;
            !chk.is_accessible_public || !chk.is_official_channel
        };
        if is_gone {
            deactivated.push((sub_id, yt_id, title));
        }
    }

    if !deactivated.is_empty() {
        let now = Utc::now().to_rfc3339();
        let _guard = state.write_lock.lock().unwrap();
        let conn = open_db(&state.db_path).unwrap();
        for (sub_id, yt_id, title) in &deactivated {
            let _ = conn.execute(
                "UPDATE public_gallery_items SET is_active_on_youtube = 0 WHERE youtube_id = ?1",
                params![yt_id],
            );
            let _ = conn.execute(
                "UPDATE submissions SET
                    status = 'approved',
                    youtube_privacy_status = 'private_or_deleted',
                    publish_error = 'یہ ویڈیو یوٹیوب پر نجی (Private) یا حذف ہو چکی ہے، اس لیے عوامی فہرست سے ہٹا دی گئی ہے۔',
                    updated_at = ?1
                 WHERE id = ?2",
                params![now, sub_id],
            );
            let _ = record_audit_log(
                &conn,
                sub_id,
                1,
                &admin,
                "youtube_unavailable_removed_from_public",
                "published",
                "approved",
                "یوٹیوب پر نجی یا حذف ہونے کے باعث عوامی فہرست سے ہٹایا گیا",
                &json!({ "youtube_id": yt_id }),
            );
            let dedup = format!("yt_removed_{yt_id}_{}", Utc::now().format("%Y%m%d%H%M"));
            let _ = push_notification(
                &conn,
                None,
                "media_admin",
                sub_id,
                "youtube_video_unavailable",
                title,
                "عوامی فہرست سے خارج",
                &format!(
                    "انتباہ: یوٹیوب پر ویڈیو «{}» ({}) نجی یا حذف پائی گئی؛ اسے عوامی گیلری سے ہٹا کر «منظور شدہ» میں منتقل کر دیا گیا ہے۔",
                    title, yt_id
                ),
                "",
                Some(&dedup),
            );
        }
    }

    Json(json!({
        "ok": true,
        "removedCount": deactivated.len(),
        "removedItems": deactivated.iter().map(|(s, y, t)| json!({
            "submissionId": s,
            "youtubeId": y,
            "title": t
        })).collect::<Vec<_>>()
    }))
    .into_response()
}

// ============================================================================
// 5. NOTIFICATIONS ENDPOINTS
// ============================================================================

fn count_unread_notifications(conn: &rusqlite::Connection, user: &AuthUser) -> rusqlite::Result<i64> {
    if user.role == "media_admin" {
        conn.query_row(
            "SELECT COUNT(*) FROM notifications WHERE (recipient_role = 'media_admin' OR recipient_user_id = ?1) AND is_read = 0",
            params![user.id],
            |r| r.get(0),
        )
    } else {
        conn.query_row(
            "SELECT COUNT(*) FROM notifications WHERE recipient_user_id = ?1 AND is_read = 0",
            params![user.id],
            |r| r.get(0),
        )
    }
}

async fn api_list_notifications(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let (user, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let sql = if user.role == "media_admin" {
        "SELECT id, submission_id, event_type, title, decision_label, message, youtube_url, is_read, created_at
         FROM notifications
         WHERE recipient_role = 'media_admin' OR recipient_user_id = ?1
         ORDER BY id DESC LIMIT 100"
    } else {
        "SELECT id, submission_id, event_type, title, decision_label, message, youtube_url, is_read, created_at
         FROM notifications
         WHERE recipient_user_id = ?1
         ORDER BY id DESC LIMIT 100"
    };

    let mut stmt = conn.prepare(sql).unwrap();
    let list: Vec<NotificationRecord> = stmt
        .query_map(params![user.id], |r| {
            let rd: i64 = r.get(7)?;
            Ok(NotificationRecord {
                id: r.get(0)?,
                submission_id: r.get(1)?,
                event_type: r.get(2)?,
                title: r.get(3)?,
                decision_label: r.get(4)?,
                message: r.get(5)?,
                youtube_url: r.get(6)?,
                is_read: rd == 1,
                created_at: r.get(8)?,
            })
        })
        .unwrap()
        .filter_map(Result::ok)
        .collect();

    let unread = count_unread_notifications(&conn, &user).unwrap_or(0);
    Json(json!({
        "ok": true,
        "unreadCount": unread,
        "notifications": list
    }))
    .into_response()
}

async fn api_mark_notification_read(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(notif_id): AxumPath<i64>,
) -> Response {
    let (user, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let sub_id_opt: Option<String> = if user.role == "media_admin" {
        let _ = conn.execute(
            "UPDATE notifications SET is_read = 1 WHERE id = ?1 AND (recipient_role = 'media_admin' OR recipient_user_id = ?2)",
            params![notif_id, user.id],
        );
        conn.query_row(
            "SELECT submission_id FROM notifications WHERE id = ?1 AND (recipient_role = 'media_admin' OR recipient_user_id = ?2)",
            params![notif_id, user.id],
            |r| r.get(0),
        )
        .optional()
        .unwrap_or(None)
    } else {
        let _ = conn.execute(
            "UPDATE notifications SET is_read = 1 WHERE id = ?1 AND recipient_user_id = ?2",
            params![notif_id, user.id],
        );
        conn.query_row(
            "SELECT submission_id FROM notifications WHERE id = ?1 AND recipient_user_id = ?2",
            params![notif_id, user.id],
            |r| r.get(0),
        )
        .optional()
        .unwrap_or(None)
    };

    let unread = count_unread_notifications(&conn, &user).unwrap_or(0);
    Json(json!({
        "ok": true,
        "unreadCount": unread,
        "submissionId": sub_id_opt.unwrap_or_default()
    }))
    .into_response()
}

async fn api_mark_all_notifications_read(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let (user, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    if user.role == "media_admin" {
        let _ = conn.execute(
            "UPDATE notifications SET is_read = 1 WHERE recipient_role = 'media_admin' OR recipient_user_id = ?1",
            params![user.id],
        );
    } else {
        let _ = conn.execute(
            "UPDATE notifications SET is_read = 1 WHERE recipient_user_id = ?1",
            params![user.id],
        );
    }
    Json(json!({ "ok": true, "unreadCount": 0 })).into_response()
}

// ============================================================================
// 6. PUBLIC PUBLISHED GALLERY, AUTHORIZED AUDIO, COMMENTS, REPORTS & SUMMARIES
// ============================================================================

async fn api_public_published_items(State(state): State<AppState>) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let mut stmt = conn
        .prepare(
            "SELECT id, submission_id, youtube_id, channel_id, video_format, title, description,
                    speaker, category, duration, location, series_playlist_id, series_playlist_title,
                    tags, thumbnail_url, authorized_audio_path, youtube_views, published_at
             FROM public_gallery_items
             WHERE is_active_on_youtube = 1 AND channel_id = ?1
             ORDER BY published_at DESC",
        )
        .unwrap();

    let items: Vec<Value> = stmt
        .query_map(params![OFFICIAL_CHANNEL_ID], |r| {
            let sub_id: String = r.get(1)?;
            let yt_id: String = r.get(2)?;
            let fmt: String = r.get(4)?;
            let audio_p: String = r.get(15)?;
            let views: i64 = r.get(16)?;
            let pub_at: String = r.get(17)?;
            let is_reel = fmt == "reel";
            Ok(json!({
                "id": r.get::<_, String>(0)?,
                "submissionId": sub_id,
                "youtubeId": yt_id,
                "channelId": r.get::<_, String>(3)?,
                "videoFormat": fmt,
                "isReel": is_reel,
                "type": if is_reel { "reel" } else { "youtube" },
                "title": r.get::<_, String>(5)?,
                "description": r.get::<_, String>(6)?,
                "speaker": r.get::<_, String>(7)?,
                "category": r.get::<_, String>(8)?,
                "duration": r.get::<_, String>(9)?,
                "location": r.get::<_, String>(10)?,
                "seriesPlaylistId": r.get::<_, String>(11)?,
                "seriesPlaylistTitle": r.get::<_, String>(12)?,
                "tags": r.get::<_, String>(13)?,
                "thumbnailUrl": r.get::<_, String>(14)?,
                "authorizedAudioUrl": if !audio_p.is_empty() {
                    Some(format!("/api/jamiat-tube/public/audio/{sub_id}"))
                } else {
                    None::<String>
                },
                "youtubeViews": views,
                "viewsCount": views,
                "status": "published",
                "publishedAt": pub_at,
                "date": pub_at.get(0..10).unwrap_or("").to_string()
            }))
        })
        .unwrap()
        .filter_map(Result::ok)
        .collect();

    Json(json!({
        "ok": true,
        "channelId": OFFICIAL_CHANNEL_ID,
        "items": items
    }))
    .into_response()
}

async fn api_public_thumbnail(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let row = conn
        .query_row(
            "SELECT thumbnail_path FROM submissions WHERE id = ?1 AND status = 'published'",
            params![sub_id],
            |r| r.get::<_, String>(0),
        )
        .optional();
    match row {
        Ok(Some(tp)) if !tp.is_empty() && Path::new(&tp).exists() => {
            stream_file_with_range(Path::new(&tp), "image/jpeg", &headers)
        }
        _ => json_err(StatusCode::NOT_FOUND, "NOT_FOUND", "عوامی تھمب نیل دستیاب نہیں۔"),
    }
}

async fn api_public_authorized_audio(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let row = conn
        .query_row(
            "SELECT authorized_audio_path FROM public_gallery_items
             WHERE submission_id = ?1 AND is_active_on_youtube = 1",
            params![sub_id],
            |r| r.get::<_, String>(0),
        )
        .optional();
    match row {
        Ok(Some(ap)) if !ap.is_empty() && Path::new(&ap).exists() => {
            stream_file_with_range(Path::new(&ap), "audio/mpeg", &headers)
        }
        _ => json_err(
            StatusCode::NOT_FOUND,
            "NO_AUTHORIZED_AUDIO",
            "اس درس کی الگ مجاز آڈیو فائل دستیاب نہیں ہے۔",
        ),
    }
}

async fn api_public_video_extras(
    State(state): State<AppState>,
    AxumPath(video_id): AxumPath<String>,
) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let mut c_stmt = conn
        .prepare(
            "SELECT id, author_name, timestamp_sec, body, created_at
             FROM comments WHERE video_id = ?1 AND status = 'approved' ORDER BY id DESC",
        )
        .unwrap();
    let comments: Vec<Value> = c_stmt
        .query_map(params![video_id], |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?,
                "authorName": r.get::<_, String>(1)?,
                "timestampSec": r.get::<_, i64>(2)?,
                "body": r.get::<_, String>(3)?,
                "createdAt": r.get::<_, String>(4)?
            }))
        })
        .unwrap()
        .filter_map(Result::ok)
        .collect();

    // STRICT INVARIANT: Only human-reviewed (`status = 'published'`) scholarly summaries are visible publicly!
    let summary = conn
        .query_row(
            "SELECT summary_ur, key_points_json, citations_json, qa_json, reviewed_by_name, reviewed_at
             FROM scholarly_summaries WHERE video_id = ?1 AND status = 'published'",
            params![video_id],
            |r| {
                let kp: String = r.get(1)?;
                let cit: String = r.get(2)?;
                let qa: String = r.get(3)?;
                Ok(json!({
                    "summaryUr": r.get::<_, String>(0)?,
                    "keyPoints": serde_json::from_str::<Value>(&kp).unwrap_or_else(|_| json!([])),
                    "citations": serde_json::from_str::<Value>(&cit).unwrap_or_else(|_| json!([])),
                    "qa": serde_json::from_str::<Value>(&qa).unwrap_or_else(|_| json!([])),
                    "reviewedByName": r.get::<_, String>(4)?,
                    "reviewedAt": r.get::<_, Option<String>>(5)?
                }))
            },
        )
        .optional()
        .unwrap_or(None);

    let yid_guess = extract_youtube_id(&video_id).unwrap_or_default();
    let authorized_audio_url: Option<String> = conn
        .query_row(
            "SELECT video_id, audio_file_path FROM catalog_authorized_audio WHERE video_id = ?1 OR (?2 != '' AND youtube_id = ?2) LIMIT 1",
            params![video_id, yid_guess],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()
        .unwrap_or(None)
        .filter(|(_, fp)| Path::new(fp).exists())
        .map(|(vid, _)| format!("/api/jamiat-tube/public/lesson-audio/{vid}"))
        .or_else(|| {
            state
                .drive_audio
                .resolve(&video_id)
                .or_else(|| {
                    if !yid_guess.is_empty() {
                        state.drive_audio.resolve(&yid_guess)
                    } else {
                        None
                    }
                })
                .map(|hit| format!("/api/jamiat-tube/public/lesson-audio/{}", hit.youtube_id))
        });

    Json(json!({
        "ok": true,
        "videoId": video_id,
        "authorizedAudioUrl": authorized_audio_url,
        "comments": comments,
        "scholarlySummary": summary
    }))
    .into_response()
}

async fn api_list_unified_authorized_audio_catalog(State(state): State<AppState>) -> Response {
    let _ = (
        study_social::api_list_authorized_audio_catalog,
        study_social::api_stream_lesson_authorized_audio,
    );
    let mut items = Vec::new();
    let mut seen_yt = HashSet::new();

    if let Ok(conn) = open_db(&state.db_path) {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT video_id, youtube_id, title, speaker, category, duration, audio_mime_type, audio_size_bytes, attached_by_name, created_at, audio_file_path
             FROM catalog_authorized_audio ORDER BY created_at DESC",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                let vid: String = r.get(0)?;
                let yid: String = r.get(1)?;
                let fp: String = r.get(10)?;
                Ok((
                    fp,
                    yid.clone(),
                    json!({
                        "videoId": vid.clone(),
                        "youtubeId": yid,
                        "title": r.get::<_, String>(2)?,
                        "speaker": r.get::<_, String>(3)?,
                        "category": r.get::<_, String>(4)?,
                        "duration": r.get::<_, String>(5)?,
                        "mimeType": r.get::<_, String>(6)?,
                        "sizeBytes": r.get::<_, i64>(7)?,
                        "attachedBy": r.get::<_, String>(8)?,
                        "createdAt": r.get::<_, String>(9)?,
                        "playableStream": true,
                        "authorizedAudioUrl": format!("/api/jamiat-tube/public/lesson-audio/{vid}")
                    }),
                ))
            }) {
                for (fp, yid, obj) in rows.flatten() {
                    if Path::new(&fp).exists() {
                        if !yid.is_empty() {
                            seen_yt.insert(yid);
                        }
                        items.push(obj);
                    }
                }
            }
        }
    }

    for drive_obj in state.drive_audio.catalog_items_json() {
        let yid = drive_obj
            .get("youtubeId")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if !yid.is_empty() && !seen_yt.contains(yid) {
            seen_yt.insert(yid.to_string());
            items.push(drive_obj);
        }
    }

    Json(json!({
        "ok": true,
        "count": items.len(),
        "items": items
    }))
    .into_response()
}

async fn api_stream_unified_lesson_audio(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    AxumPath(video_id): AxumPath<String>,
    Query(q): Query<drive_audio::AudioStreamQuery>,
) -> Response {
    if let Ok(conn) = open_db(&state.db_path) {
        let row: Option<(String, String)> = conn
            .query_row(
                "SELECT audio_file_path, audio_mime_type FROM catalog_authorized_audio WHERE video_id = ?1 OR (youtube_id != '' AND youtube_id = ?1) LIMIT 1",
                params![video_id.trim()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .unwrap_or(None);
        if let Some((file_path, mime)) = row {
            let p = Path::new(&file_path);
            if p.exists() {
                return study_social::stream_file_with_byte_range(p, &mime, &headers);
            }
        }
    }
    drive_audio::stream_drive_lesson_audio(&state.drive_audio, method, &headers, &video_id, &q).await
}

#[derive(Deserialize)]
struct PostCommentReq {
    video_id: String,
    author_name: String,
    #[serde(default)]
    timestamp_sec: i64,
    body: String,
}

async fn api_post_comment(
    State(state): State<AppState>,
    Json(req): Json<PostCommentReq>,
) -> Response {
    if req.body.trim().chars().count() < 2 {
        return json_err(StatusCode::BAD_REQUEST, "EMPTY_COMMENT", "براہِ کرم تبصرہ درج کریں۔");
    }
    let author = if req.author_name.trim().is_empty() {
        "طالبِ علم".to_string()
    } else {
        req.author_name.trim().to_string()
    };
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let _ = conn.execute(
        "INSERT INTO comments (video_id, author_name, timestamp_sec, body, status, created_at)
         VALUES (?1, ?2, ?3, ?4, 'pending', ?5)",
        params![
            req.video_id.trim(),
            author,
            req.timestamp_sec.max(0),
            req.body.trim(),
            Utc::now().to_rfc3339()
        ],
    );
    Json(json!({
        "ok": true,
        "status": "pending",
        "message": "آپ کا تبصرہ موصول ہو گیا ہے اور میڈیا ایڈمن کی نگرانی و منظوری کے بعد شائع ہو گا۔"
    }))
    .into_response()
}

#[derive(Deserialize)]
struct PostReportReq {
    video_id: String,
    #[serde(default)]
    reporter_name: String,
    issue_type: String,
    details: String,
}

async fn api_post_report(
    State(state): State<AppState>,
    Json(req): Json<PostReportReq>,
) -> Response {
    if req.details.trim().chars().count() < 3 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "EMPTY_REPORT",
            "براہِ کرم مسئلے کی تفصیل درج کریں۔",
        );
    }
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let _ = conn.execute(
        "INSERT INTO video_reports (video_id, reporter_name, issue_type, details, status, created_at)
         VALUES (?1, ?2, ?3, ?4, 'open', ?5)",
        params![
            req.video_id.trim(),
            if req.reporter_name.trim().is_empty() {
                "ناظر"
            } else {
                req.reporter_name.trim()
            },
            req.issue_type.trim(),
            req.details.trim(),
            Utc::now().to_rfc3339()
        ],
    );
    Json(json!({
        "ok": true,
        "message": "آپ کی رپورٹ میڈیا ایڈمن کو ارسال کر دی گئی ہے۔ جزاک اللہ خیراً!"
    }))
    .into_response()
}

async fn api_admin_studio_overview(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let conn = open_db(&state.db_path).unwrap();
    let (_, counts, _, _, _) =
        query_submissions_for_actor(&conn, &admin, &SubmissionFilterQuery::default()).unwrap();

    let mut c_stmt = conn
        .prepare(
            "SELECT id, video_id, author_name, timestamp_sec, body, status, created_at
             FROM comments WHERE status = 'pending' ORDER BY id DESC LIMIT 50",
        )
        .unwrap();
    let pending_comments: Vec<Value> = c_stmt
        .query_map([], |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?,
                "videoId": r.get::<_, String>(1)?,
                "authorName": r.get::<_, String>(2)?,
                "timestampSec": r.get::<_, i64>(3)?,
                "body": r.get::<_, String>(4)?,
                "status": r.get::<_, String>(5)?,
                "createdAt": r.get::<_, String>(6)?
            }))
        })
        .unwrap()
        .filter_map(Result::ok)
        .collect();

    let mut r_stmt = conn
        .prepare(
            "SELECT id, video_id, reporter_name, issue_type, details, status, created_at
             FROM video_reports WHERE status = 'open' ORDER BY id DESC LIMIT 50",
        )
        .unwrap();
    let open_reports: Vec<Value> = r_stmt
        .query_map([], |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?,
                "videoId": r.get::<_, String>(1)?,
                "reporterName": r.get::<_, String>(2)?,
                "issueType": r.get::<_, String>(3)?,
                "details": r.get::<_, String>(4)?,
                "status": r.get::<_, String>(5)?,
                "createdAt": r.get::<_, String>(6)?
            }))
        })
        .unwrap()
        .filter_map(Result::ok)
        .collect();

    let mut s_stmt = conn
        .prepare(
            "SELECT video_id, video_title, summary_ur, key_points_json, citations_json, qa_json, status, generated_at
             FROM scholarly_summaries ORDER BY generated_at DESC LIMIT 50",
        )
        .unwrap();
    let summaries: Vec<Value> = s_stmt
        .query_map([], |r| {
            let kp: String = r.get(3)?;
            let cit: String = r.get(4)?;
            let qa: String = r.get(5)?;
            Ok(json!({
                "videoId": r.get::<_, String>(0)?,
                "videoTitle": r.get::<_, String>(1)?,
                "summaryUr": r.get::<_, String>(2)?,
                "keyPoints": serde_json::from_str::<Value>(&kp).unwrap_or_else(|_| json!([])),
                "citations": serde_json::from_str::<Value>(&cit).unwrap_or_else(|_| json!([])),
                "qa": serde_json::from_str::<Value>(&qa).unwrap_or_else(|_| json!([])),
                "status": r.get::<_, String>(6)?,
                "generatedAt": r.get::<_, String>(7)?
            }))
        })
        .unwrap()
        .filter_map(Result::ok)
        .collect();

    let pending_scholars_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM users WHERE role = 'scholar' AND verification_status = 'pending_verification'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let pending_fawaid_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM fawaid_wall WHERE status = 'pending'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let open_istifta_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM timestamped_istifta WHERE status = 'open'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let catalog_count = state.catalog_youtube_ids.lock().unwrap().len();
    Json(json!({
        "ok": true,
        "submissionCounts": counts,
        "catalogUniqueYoutubeVideos": catalog_count,
        "pendingScholarsCount": pending_scholars_count,
        "pendingFawaidCount": pending_fawaid_count,
        "openIstiftaCount": open_istifta_count,
        "pendingComments": pending_comments,
        "openReports": open_reports,
        "scholarlySummaries": summaries
    }))
    .into_response()
}

#[derive(Deserialize)]
struct ModerateCommentReq {
    action: String, // "approve" | "reject"
}

async fn api_admin_moderate_comment(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(comment_id): AxumPath<i64>,
    Json(req): Json<ModerateCommentReq>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let next_st = if req.action == "approve" {
        "approved"
    } else {
        "rejected"
    };
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let _ = conn.execute(
        "UPDATE comments SET status = ?1, moderated_by = ?2 WHERE id = ?3",
        params![next_st, admin.display_name_ur, comment_id],
    );
    Json(json!({ "ok": true, "status": next_st })).into_response()
}

async fn api_admin_resolve_report(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(report_id): AxumPath<i64>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let _ = conn.execute(
        "UPDATE video_reports SET status = 'resolved', resolved_by = ?1 WHERE id = ?2",
        params![admin.display_name_ur, report_id],
    );
    Json(json!({ "ok": true, "status": "resolved" })).into_response()
}

#[derive(Deserialize)]
struct GenerateSummaryReq {
    video_id: String,
    youtube_id: String,
    video_title: String,
    speaker: String,
}

async fn api_admin_generate_summary_draft(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<GenerateSummaryReq>,
) -> Response {
    let _admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };

    // Ground strictly in the actual lesson transcript file (`api/jamiat-tube/transcripts/<youtube_id>.json`)
    let tr_path = state
        .portal_root
        .join("api/jamiat-tube/transcripts")
        .join(format!("{}.json", req.youtube_id.trim()));

    let mut citations = Vec::new();
    let mut key_points = Vec::new();
    let mut qa = Vec::new();

    if let Ok(raw) = fs::read_to_string(&tr_path) {
        if let Ok(tr) = serde_json::from_str::<Value>(&raw) {
            if let Some(segs) = tr.get("segments").and_then(|x| x.as_array()) {
                for seg in segs.iter().take(6) {
                    let ts = seg
                        .get("formatted_timestamp")
                        .and_then(|x| x.as_str())
                        .unwrap_or("0:00");
                    let st = seg
                        .get("start_time")
                        .and_then(|x| x.as_f64())
                        .unwrap_or(0.0) as i64;
                    let txt = seg
                        .get("content_ur")
                        .or_else(|| seg.get("content"))
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .trim();
                    if !txt.is_empty() {
                        key_points.push(format!("[{ts}] {txt}"));
                        citations.push(json!({
                            "timestamp": ts,
                            "startSec": st,
                            "excerpt": txt,
                            "reference": format!("«{}» — {} (مقام {})", req.video_title, req.speaker, ts)
                        }));
                    }
                }
            }
        }
    }

    if citations.is_empty() {
        citations.push(json!({
            "timestamp": "0:00",
            "startSec": 0,
            "excerpt": req.video_title,
            "reference": format!("«{}» — {} (اصل درس مأخذ 0:00)", req.video_title, req.speaker)
        }));
        key_points.push(format!("[0:00] موضوعِ درس: {}", req.video_title));
    }

    qa.push(json!({
        "question": format!("اس درس «{}» کا مرکزی علمی موضوع اور مستند حوالہ کیا ہے؟", req.video_title),
        "answer": format!("اس درس میں {} نے «{}» کے موضوع پر کتاب و سنت کی روشنی میں گفتگو فرمائی ہے (ملاحظہ ہو اصل درس مقام {})۔", req.speaker, req.video_title, citations[0]["timestamp"].as_str().unwrap_or("0:00")),
        "timestamp": citations[0]["timestamp"].as_str().unwrap_or("0:00"),
        "startSec": citations[0]["startSec"].as_i64().unwrap_or(0)
    }));

    let summary_ur = format!(
        "علمی خلاصہ (مسودہ برائے انسانی مراجعہ): درس «{}» از {} — اس بیان کے مستند نکات اصل تفریغ کے ٹائم اسٹیمپ حوالہ جات کے ساتھ ذیل میں مرتب کیے گئے ہیں۔",
        req.video_title, req.speaker
    );

    let now = Utc::now().to_rfc3339();
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let _ = conn.execute(
        "INSERT INTO scholarly_summaries
         (video_id, video_title, summary_ur, key_points_json, citations_json, qa_json, status, generated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'draft_pending_review', ?7)
         ON CONFLICT(video_id) DO UPDATE SET
           summary_ur = excluded.summary_ur,
           key_points_json = excluded.key_points_json,
           citations_json = excluded.citations_json,
           qa_json = excluded.qa_json,
           status = 'draft_pending_review',
           generated_at = excluded.generated_at",
        params![
            req.video_id.trim(),
            req.video_title.trim(),
            summary_ur,
            serde_json::to_string(&key_points).unwrap(),
            serde_json::to_string(&citations).unwrap(),
            serde_json::to_string(&qa).unwrap(),
            now
        ],
    );

    Json(json!({
        "ok": true,
        "status": "draft_pending_review",
        "published": false,
        "message": "خودکار علمی خلاصہ مع اصل درس کے ٹائم اسٹیمپ حوالہ جات مسودے کے طور پر تیار ہو گیا ہے۔ انسانی مراجعے اور منظوری کے بغیر یہ عوام کو نظر نہیں آئے گا۔",
        "draft": {
            "videoId": req.video_id,
            "summaryUr": summary_ur,
            "keyPoints": key_points,
            "citations": citations,
            "qa": qa
        }
    }))
    .into_response()
}

#[derive(Deserialize)]
struct PublishSummaryReq {
    summary_ur: String,
    #[serde(default)]
    key_points: Vec<String>,
    #[serde(default)]
    citations: Vec<Value>,
    #[serde(default)]
    qa: Vec<Value>,
}

async fn api_admin_publish_reviewed_summary(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(video_id): AxumPath<String>,
    Json(req): Json<PublishSummaryReq>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    if req.summary_ur.trim().is_empty() {
        return json_err(
            StatusCode::BAD_REQUEST,
            "EMPTY_SUMMARY",
            "خلاصہ خالی نہیں ہو سکتا۔",
        );
    }
    let now = Utc::now().to_rfc3339();
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let updated = conn
        .execute(
            "UPDATE scholarly_summaries SET
                summary_ur = ?1,
                key_points_json = CASE WHEN ?2 != '[]' THEN ?2 ELSE key_points_json END,
                citations_json = CASE WHEN ?3 != '[]' THEN ?3 ELSE citations_json END,
                qa_json = CASE WHEN ?4 != '[]' THEN ?4 ELSE qa_json END,
                status = 'published',
                reviewed_by_user_id = ?5,
                reviewed_by_name = ?6,
                reviewed_at = ?7
             WHERE video_id = ?8",
            params![
                req.summary_ur.trim(),
                serde_json::to_string(&req.key_points).unwrap_or_else(|_| "[]".to_string()),
                serde_json::to_string(&req.citations).unwrap_or_else(|_| "[]".to_string()),
                serde_json::to_string(&req.qa).unwrap_or_else(|_| "[]".to_string()),
                admin.id,
                admin.display_name_ur,
                now,
                video_id
            ],
        )
        .unwrap_or(0);

    if updated == 0 {
        return json_err(
            StatusCode::NOT_FOUND,
            "DRAFT_NOT_FOUND",
            "پہلے خلاصے کا مسودہ تیار کریں۔",
        );
    }

    Json(json!({
        "ok": true,
        "status": "published",
        "reviewedBy": admin.display_name_ur,
        "message": "انسانی مراجعہ مکمل ہونے پر علمی خلاصہ اور جوابات حوالہ جات سمیت شائع کر دیے گئے۔"
    }))
    .into_response()
}

pub fn build_app_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::mirror_request())
        .allow_credentials(true)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::ACCEPT,
            header::RANGE,
            header::HeaderName::from_static("x-chunk-offset"),
            header::HeaderName::from_static("x-idempotency-key"),
        ]);

    let portal_dir = state.portal_root.clone();

    Router::new()
        .route("/api/jamiat-tube/health", get(api_health))
        .route("/api/jamiat-tube/auth/login", post(api_login))
        .route("/api/jamiat-tube/auth/logout", post(api_logout))
        .route("/api/jamiat-tube/auth/me", get(api_me))
        .route(
            "/api/jamiat-tube/auth/scholar-register",
            post(scholar_onboarding::api_scholar_register),
        )
        .route(
            "/api/jamiat-tube/auth/password-recovery/request",
            post(scholar_onboarding::api_password_recovery_request),
        )
        .route(
            "/api/jamiat-tube/auth/password-recovery/reset",
            post(scholar_onboarding::api_password_recovery_reset),
        )
        .route(
            "/api/jamiat-tube/scholar/profile",
            get(scholar_onboarding::api_get_scholar_profile)
                .put(scholar_onboarding::api_update_scholar_profile),
        )
        .route(
            "/api/jamiat-tube/admin/scholars",
            get(scholar_onboarding::api_admin_list_scholars),
        )
        .route(
            "/api/jamiat-tube/admin/scholars/:id/verify",
            post(scholar_onboarding::api_admin_verify_scholar),
        )
        .route(
            "/api/jamiat-tube/admin/scholars/:id/issue-reset-token",
            post(scholar_onboarding::api_admin_issue_reset_token),
        )
        .route("/api/jamiat-tube/uploads/init", post(api_upload_init))
        .route(
            "/api/jamiat-tube/uploads/:upload_id/status",
            get(api_upload_status),
        )
        .route(
            "/api/jamiat-tube/uploads/:upload_id/chunk",
            patch(api_upload_chunk),
        )
        .route(
            "/api/jamiat-tube/submissions",
            get(api_list_submissions).post(api_create_submission),
        )
        .route(
            "/api/public/media/videos/studio-upload",
            post(api_create_submission),
        )
        .route(
            "/api/admin/media/videos/submissions/pending",
            get(api_list_submissions),
        )
        .route(
            "/api/jamiat-tube/submissions/:id",
            get(api_get_submission_detail),
        )
        .route(
            "/api/jamiat-tube/submissions/:id/private-stream",
            get(api_private_stream),
        )
        .route(
            "/api/jamiat-tube/submissions/:id/thumbnail",
            get(api_submission_thumbnail),
        )
        .route(
            "/api/jamiat-tube/submissions/:id/revise",
            put(api_revise_submission),
        )
        .route(
            "/api/jamiat-tube/admin/submissions/:id/metadata",
            patch(api_admin_edit_metadata),
        )
        .route(
            "/api/jamiat-tube/admin/submissions/:id/decision",
            post(api_admin_decision),
        )
        .route(
            "/api/jamiat-tube/admin/submissions/:id/manhaj-audit",
            get(study_social::api_get_manhaj_audit).post(study_social::api_save_manhaj_audit),
        )
        .route(
            "/api/public/media/videos/admin-moderate",
            post(api_admin_decision),
        )
        .route(
            "/api/jamiat-tube/admin/submissions/:id/retry-publish",
            post(api_admin_retry_publish),
        )
        .route(
            "/api/jamiat-tube/admin/youtube-sweep",
            post(api_admin_youtube_sweep),
        )
        .route("/api/jamiat-tube/notifications", get(api_list_notifications))
        .route(
            "/api/jamiat-tube/notifications/read-all",
            post(api_mark_all_notifications_read),
        )
        .route(
            "/api/jamiat-tube/notifications/:id/read",
            post(api_mark_notification_read),
        )
        .route(
            "/api/jamiat-tube/public/published",
            get(api_public_published_items),
        )
        .route(
            "/api/jamiat-tube/public/thumbnail/:id",
            get(api_public_thumbnail),
        )
        .route(
            "/api/jamiat-tube/public/audio/:id",
            get(api_public_authorized_audio),
        )
        .route(
            "/api/jamiat-tube/public/authorized-audio-catalog",
            get(api_list_unified_authorized_audio_catalog),
        )
        .route(
            "/api/jamiat-tube/public/lesson-audio/:video_id",
            get(api_stream_unified_lesson_audio).head(api_stream_unified_lesson_audio),
        )
        .route(
            "/api/jamiat-tube/lessons/:video_id/authorized-audio",
            post(study_social::api_attach_authorized_audio),
        )
        .route(
            "/api/jamiat-tube/public/video/:video_id/extras",
            get(api_public_video_extras),
        )
        .route(
            "/api/jamiat-tube/transcripts/search",
            get(study_social::api_transcript_fts_search),
        )
        .route(
            "/api/jamiat-tube/transcripts/:youtube_id/export",
            get(study_social::api_transcript_export),
        )
        .route(
            "/api/jamiat-tube/admin/transcripts/:youtube_id",
            put(study_social::api_admin_update_transcript),
        )
        .route(
            "/api/jamiat-tube/clips",
            get(study_social::api_list_clips).post(study_social::api_create_clip),
        )
        .route(
            "/api/jamiat-tube/clips/:clip_id",
            get(study_social::api_get_clip),
        )
        .route(
            "/api/jamiat-tube/fawaid",
            get(study_social::api_list_fawaid).post(study_social::api_create_faida),
        )
        .route(
            "/api/jamiat-tube/fawaid/:id/like",
            post(study_social::api_like_faida),
        )
        .route(
            "/api/jamiat-tube/admin/fawaid/:id/moderate",
            post(study_social::api_admin_moderate_faida),
        )
        .route(
            "/api/jamiat-tube/istifta",
            get(study_social::api_list_istifta).post(study_social::api_create_istifta),
        )
        .route(
            "/api/jamiat-tube/istifta/:id/answer",
            post(study_social::api_answer_istifta),
        )
        .route(
            "/api/jamiat-tube/community",
            get(study_social::api_list_community),
        )
        .route(
            "/api/jamiat-tube/admin/community",
            post(study_social::api_admin_create_community),
        )
        .route(
            "/api/jamiat-tube/community/:id/vote",
            post(study_social::api_vote_community_poll),
        )
        .route(
            "/api/jamiat-tube/courses",
            get(study_social::api_list_courses),
        )
        .route(
            "/api/jamiat-tube/courses/:course_id/quiz-submit",
            post(study_social::api_submit_course_quiz),
        )
        .route("/api/jamiat-tube/public/comments", post(api_post_comment))
        .route("/api/jamiat-tube/public/reports", post(api_post_report))
        .route(
            "/api/jamiat-tube/admin/studio-overview",
            get(api_admin_studio_overview),
        )
        .route(
            "/api/jamiat-tube/admin/comments/:id/moderate",
            post(api_admin_moderate_comment),
        )
        .route(
            "/api/jamiat-tube/admin/reports/:id/resolve",
            post(api_admin_resolve_report),
        )
        .route(
            "/api/jamiat-tube/admin/summaries/generate",
            post(api_admin_generate_summary_draft),
        )
        .route(
            "/api/jamiat-tube/admin/summaries/:video_id/publish",
            post(api_admin_publish_reviewed_summary),
        )
        .route(
            "/api/jamiat-tube/admin/backup-export",
            get(study_social::api_admin_backup_export),
        )
        .fallback_service(ServeDir::new(portal_dir).append_index_html_on_directories(true))
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024))
        .layer(cors)
        .with_state(state)
}

#[tokio::main]
async fn main() {
    let port: u16 = std::env::args()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .or_else(|| std::env::var("JT_PORT").ok().and_then(|s| s.parse().ok()))
        .unwrap_or(8788);

    let crate_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let portal_root = std::env::var("JT_PORTAL_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|_| crate_dir.parent().unwrap_or(&crate_dir).to_path_buf());
    let db_path = std::env::var("JT_DB_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| crate_dir.join("data/jamiat_tube.db"));
    let vault_dir = std::env::var("JT_VAULT_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| crate_dir.join("private_vault"));

    let _ = fs::create_dir_all(&vault_dir);
    let conn = open_db(&db_path).expect("Failed to open SQLite database");
    init_schema_and_bootstrap(&conn).expect("Failed to initialize SQLite schema");
    let fts_count = index_transcripts_fts_if_needed(&conn, &portal_root);
    drop(conn);

    let cat_ids = load_portal_catalog_youtube_ids(&portal_root);
    println!(
        "[JamiatTube Rust Server v2.5] Loaded {} unique official YouTube IDs & {} FTS5 transcript segments for channel {}",
        cat_ids.len(),
        fts_count,
        OFFICIAL_CHANNEL_ID
    );

    let http_client = reqwest::Client::builder()
        .user_agent("SubaiJamiatPortal-JamiatTube/2.5")
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .expect("reqwest client");

    let audio_catalog_path = portal_root.join("api/jamiat-tube/authorized-audio-catalog.json");
    let audio_lru_dir = std::env::var("JT_AUDIO_LRU_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir().join("jt_rust_drive_audio_lru"));
    let drive_audio =
        drive_audio::DriveAudioManager::from_catalog_path(&audio_catalog_path, audio_lru_dir);
    println!(
        "[JamiatTube Rust Server v2.5] Indexed {} verified Google Drive audio lessons for HTTP 206 streaming",
        drive_audio.count()
    );

    let state = AppState {
        db_path,
        vault_dir,
        portal_root,
        http_client,
        drive_audio,
        verify_known_ids: Arc::new(Mutex::new(cat_ids.clone())),
        catalog_youtube_ids: Arc::new(Mutex::new(cat_ids)),
        write_lock: Arc::new(Mutex::new(())),
    };

    let app = build_app_router(state);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    println!("[JamiatTube Rust Server v2.5] Listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind listener");

    let enable_tunnel = std::env::var("JT_ENABLE_LIVE_TUNNEL")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    if enable_tunnel {
        tunnel::spawn_live_ntfy_tunnel_worker(port);
    }

    axum::serve(listener, app).await.expect("axum serve");
}
