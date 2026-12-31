use crate::normalize::{matches_query_diacritic_aware, normalize_search_text, OFFICIAL_CHANNEL_ID};
use chrono::{Duration, NaiveDate, Utc};
use hmac::{Hmac, Mac};
use rand::RngCore;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthUser {
    pub id: i64,
    pub username: String,
    pub display_name_ur: String,
    pub scholar_canonical_name: String,
    pub role: String, // "scholar" | "media_admin"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubmissionVersionRecord {
    pub id: i64,
    pub submission_id: String,
    pub version_number: i64,
    pub has_private_video: bool,
    pub video_mime_type: String,
    pub video_size_bytes: i64,
    pub video_sha256: String,
    pub youtube_id: String,
    pub youtube_url: String,
    pub youtube_privacy_status: String,
    pub is_public: bool,
    pub notes: String,
    pub created_by_user_id: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditLogRecord {
    pub id: i64,
    pub submission_id: String,
    pub version_number: i64,
    pub actor_user_id: i64,
    pub actor_name: String,
    pub actor_role: String,
    pub action: String,
    pub old_status: String,
    pub new_status: String,
    pub reason: String,
    pub changes: serde_json::Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubmissionRecord {
    pub id: String,
    pub tracking_code: String,
    pub scholar_user_id: i64,
    pub scholar_name: String,
    pub video_format: String,
    pub is_reel: bool,
    pub title: String,
    pub description: String,
    pub speaker: String,
    pub category: String,
    pub location: String,
    pub duration: String,
    pub target_playlist_id: String,
    pub target_playlist_title: String,
    pub tags: String,
    pub status: String, // "under_review" | "approved" | "rejected" | "published"
    pub status_label_ur: String,
    pub current_version_number: i64,
    pub approved_version_number: Option<i64>,
    pub rejection_reason: String,
    pub publish_error: String,
    pub youtube_id: String,
    pub youtube_url: String,
    pub youtube_privacy_status: String,
    pub youtube_channel_id: String,
    pub youtube_views: i64,
    pub youtube_upload_mode: String,
    pub has_private_video: bool,
    pub has_custom_thumbnail: bool,
    pub has_authorized_audio: bool,
    pub thumbnail_url: String,
    pub created_at: String,
    pub updated_at: String,
    pub published_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct FiveTabCounts {
    pub all: usize,
    pub under_review: usize,
    pub approved: usize,
    pub rejected: usize,
    pub published: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationRecord {
    pub id: i64,
    pub submission_id: String,
    pub event_type: String,
    pub title: String,
    pub decision_label: String,
    pub message: String,
    pub youtube_url: String,
    pub is_read: bool,
    pub created_at: String,
}

pub fn status_to_urdu(st: &str) -> &'static str {
    match st {
        "under_review" => "زیرِ جائزہ",
        "approved" => "منظور شدہ",
        "rejected" => "مسترد شدہ",
        "published" => "شائع شدہ",
        _ => "زیرِ جائزہ",
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub fn random_hex(num_bytes: usize) -> String {
    let mut buf = vec![0u8; num_bytes];
    rand::thread_rng().fill_bytes(&mut buf);
    hex::encode(buf)
}

pub fn derive_password_hash(password: &str, salt_hex: &str) -> String {
    let mut block = {
        let mut mac = HmacSha256::new_from_slice(salt_hex.as_bytes()).expect("HMAC key");
        mac.update(password.as_bytes());
        mac.finalize().into_bytes()
    };
    for _ in 0..60_000 {
        let mut mac = HmacSha256::new_from_slice(password.as_bytes()).expect("HMAC key");
        mac.update(&block);
        block = mac.finalize().into_bytes();
    }
    hex::encode(block)
}

pub fn verify_password_constant_time(password: &str, salt_hex: &str, expected_hex: &str) -> bool {
    let actual = derive_password_hash(password, salt_hex);
    if actual.len() != expected_hex.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in actual.bytes().zip(expected_hex.bytes()) {
        diff |= a ^ b;
    }
    diff == 0
}

pub fn open_db(db_path: &Path) -> rusqlite::Result<Connection> {
    if let Some(parent) = db_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let conn = Connection::open(db_path)?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 8000;",
    )?;
    Ok(conn)
}

pub fn init_schema_and_bootstrap(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            display_name_ur TEXT NOT NULL,
            scholar_canonical_name TEXT NOT NULL DEFAULT '',
            role TEXT NOT NULL CHECK(role IN ('scholar', 'media_admin')),
            password_salt TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS upload_sessions (
            upload_id TEXT PRIMARY KEY,
            owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            file_kind TEXT NOT NULL CHECK(file_kind IN ('video', 'thumbnail', 'audio')),
            original_filename TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            total_size INTEGER NOT NULL,
            received_bytes INTEGER NOT NULL DEFAULT 0,
            temp_path TEXT NOT NULL,
            final_path TEXT NOT NULL DEFAULT '',
            sha256_hex TEXT NOT NULL DEFAULT '',
            completed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS submissions (
            id TEXT PRIMARY KEY,
            tracking_code TEXT UNIQUE NOT NULL,
            scholar_user_id INTEGER NOT NULL REFERENCES users(id),
            scholar_name TEXT NOT NULL,
            video_format TEXT NOT NULL CHECK(video_format IN ('video', 'reel')),
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            speaker TEXT NOT NULL,
            category TEXT NOT NULL,
            location TEXT NOT NULL DEFAULT '',
            duration TEXT NOT NULL DEFAULT '0:55',
            target_playlist_id TEXT NOT NULL DEFAULT '',
            target_playlist_title TEXT NOT NULL DEFAULT '',
            tags TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL CHECK(status IN ('under_review', 'approved', 'rejected', 'published')),
            current_version_number INTEGER NOT NULL DEFAULT 1,
            approved_version_number INTEGER,
            rejection_reason TEXT NOT NULL DEFAULT '',
            publish_error TEXT NOT NULL DEFAULT '',
            youtube_id TEXT NOT NULL DEFAULT '',
            youtube_url TEXT NOT NULL DEFAULT '',
            youtube_privacy_status TEXT NOT NULL DEFAULT 'private',
            youtube_channel_id TEXT NOT NULL DEFAULT 'UCa1cAEfNGnpPnaIqNa_-BJw',
            youtube_views INTEGER NOT NULL DEFAULT 0,
            youtube_upload_mode TEXT NOT NULL DEFAULT 'institutional_private_vault',
            consent_youtube_tos INTEGER NOT NULL DEFAULT 1,
            consent_rights_manhaj INTEGER NOT NULL DEFAULT 1,
            thumbnail_path TEXT NOT NULL DEFAULT '',
            authorized_audio_path TEXT NOT NULL DEFAULT '',
            idempotency_key TEXT UNIQUE,
            search_norm TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            published_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_submissions_scholar ON submissions(scholar_user_id, status);
        CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status, updated_at DESC);

        CREATE TABLE IF NOT EXISTS submission_versions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
            version_number INTEGER NOT NULL,
            private_video_path TEXT NOT NULL DEFAULT '',
            video_mime_type TEXT NOT NULL DEFAULT 'video/mp4',
            video_size_bytes INTEGER NOT NULL DEFAULT 0,
            video_sha256 TEXT NOT NULL DEFAULT '',
            youtube_id TEXT NOT NULL DEFAULT '',
            youtube_url TEXT NOT NULL DEFAULT '',
            youtube_privacy_status TEXT NOT NULL DEFAULT 'private',
            is_public INTEGER NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            created_by_user_id INTEGER NOT NULL REFERENCES users(id),
            created_at TEXT NOT NULL,
            UNIQUE(submission_id, version_number)
        );

        CREATE TABLE IF NOT EXISTS public_gallery_items (
            id TEXT PRIMARY KEY,
            submission_id TEXT UNIQUE NOT NULL REFERENCES submissions(id),
            youtube_id TEXT UNIQUE NOT NULL,
            channel_id TEXT NOT NULL CHECK(channel_id = 'UCa1cAEfNGnpPnaIqNa_-BJw'),
            video_format TEXT NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            speaker TEXT NOT NULL,
            category TEXT NOT NULL,
            duration TEXT NOT NULL,
            location TEXT NOT NULL DEFAULT '',
            series_playlist_id TEXT NOT NULL DEFAULT '',
            series_playlist_title TEXT NOT NULL DEFAULT '',
            tags TEXT NOT NULL DEFAULT '',
            thumbnail_url TEXT NOT NULL,
            authorized_audio_path TEXT NOT NULL DEFAULT '',
            youtube_views INTEGER NOT NULL DEFAULT 0,
            is_active_on_youtube INTEGER NOT NULL DEFAULT 1,
            published_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recipient_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            recipient_role TEXT NOT NULL DEFAULT '',
            submission_id TEXT NOT NULL DEFAULT '',
            event_type TEXT NOT NULL,
            title TEXT NOT NULL,
            decision_label TEXT NOT NULL DEFAULT '',
            message TEXT NOT NULL,
            youtube_url TEXT NOT NULL DEFAULT '',
            dedup_key TEXT UNIQUE,
            is_read INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_notif_recipient ON notifications(recipient_user_id, recipient_role, is_read);

        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            submission_id TEXT NOT NULL DEFAULT '',
            version_number INTEGER NOT NULL DEFAULT 1,
            actor_user_id INTEGER NOT NULL,
            actor_name TEXT NOT NULL,
            actor_role TEXT NOT NULL,
            action TEXT NOT NULL,
            old_status TEXT NOT NULL DEFAULT '',
            new_status TEXT NOT NULL DEFAULT '',
            reason TEXT NOT NULL DEFAULT '',
            changes_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            video_id TEXT NOT NULL,
            author_name TEXT NOT NULL,
            timestamp_sec INTEGER NOT NULL DEFAULT 0,
            body TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
            moderated_by TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS video_reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            video_id TEXT NOT NULL,
            reporter_name TEXT NOT NULL,
            issue_type TEXT NOT NULL,
            details TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('open', 'resolved')) DEFAULT 'open',
            resolved_by TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS scholarly_summaries (
            video_id TEXT PRIMARY KEY,
            video_title TEXT NOT NULL,
            summary_ur TEXT NOT NULL,
            key_points_json TEXT NOT NULL DEFAULT '[]',
            citations_json TEXT NOT NULL DEFAULT '[]',
            qa_json TEXT NOT NULL DEFAULT '[]',
            status TEXT NOT NULL CHECK(status IN ('draft_pending_review', 'published')) DEFAULT 'draft_pending_review',
            generated_at TEXT NOT NULL,
            reviewed_by_user_id INTEGER,
            reviewed_by_name TEXT NOT NULL DEFAULT '',
            reviewed_at TEXT
        );
        ",
    )?;

    bootstrap_users_from_env(conn)?;
    Ok(())
}

#[derive(Debug, Deserialize)]
struct BootstrapUserSpec {
    username: String,
    password: String,
    display_name_ur: String,
    #[serde(default)]
    scholar_canonical_name: String,
    role: String,
}

/// Seeds or updates accounts strictly from runtime environment variables (ZERO passwords in source code or git!).
fn bootstrap_users_from_env(conn: &Connection) -> rusqlite::Result<()> {
    let mut specs: Vec<BootstrapUserSpec> = Vec::new();

    if let Ok(raw_json) = std::env::var("JT_BOOTSTRAP_USERS_JSON") {
        if let Ok(parsed) = serde_json::from_str::<Vec<BootstrapUserSpec>>(&raw_json) {
            specs.extend(parsed);
        }
    }

    if let Ok(pw) = std::env::var("JT_MEDIA_ADMIN_PASSWORD") {
        if !pw.trim().is_empty() {
            specs.push(BootstrapUserSpec {
                username: std::env::var("JT_MEDIA_ADMIN_USERNAME")
                    .unwrap_or_else(|_| "media_admin".to_string()),
                password: pw,
                display_name_ur: "شعبۂ میڈیا ایڈمن (صوبائی جمعیت اہل حدیث ممبئی)".to_string(),
                scholar_canonical_name: String::new(),
                role: "media_admin".to_string(),
            });
        }
    }

    if let Ok(pw) = std::env::var("JT_SCHOLAR1_PASSWORD") {
        if !pw.trim().is_empty() {
            specs.push(BootstrapUserSpec {
                username: std::env::var("JT_SCHOLAR1_USERNAME")
                    .unwrap_or_else(|_| "sheikh_inayatullah".to_string()),
                password: pw,
                display_name_ur: "فضیلۃ الشیخ عنایت اللہ مدنی حفظہ اللہ".to_string(),
                scholar_canonical_name: "فضیلۃ الشیخ عنایت اللہ مدنی حفظہ اللہ".to_string(),
                role: "scholar".to_string(),
            });
        }
    }

    if let Ok(pw) = std::env::var("JT_SCHOLAR2_PASSWORD") {
        if !pw.trim().is_empty() {
            specs.push(BootstrapUserSpec {
                username: std::env::var("JT_SCHOLAR2_USERNAME")
                    .unwrap_or_else(|_| "sheikh_abdussalam".to_string()),
                password: pw,
                display_name_ur: "فضیلۃ الشیخ عبد السلام سلفی حفظہ اللہ".to_string(),
                scholar_canonical_name: "فضیلۃ الشیخ عبد السلام سلفی حفظہ اللہ".to_string(),
                role: "scholar".to_string(),
            });
        }
    }

    let now = Utc::now().to_rfc3339();
    for sp in specs {
        let uname = sp.username.trim().to_lowercase();
        if uname.is_empty() || sp.password.is_empty() {
            continue;
        }
        let role = if sp.role == "media_admin" {
            "media_admin"
        } else {
            "scholar"
        };
        let salt = random_hex(16);
        let hash = derive_password_hash(&sp.password, &salt);
        conn.execute(
            "INSERT INTO users (username, display_name_ur, scholar_canonical_name, role, password_salt, password_hash, is_active, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7)
             ON CONFLICT(username) DO UPDATE SET
               display_name_ur = excluded.display_name_ur,
               scholar_canonical_name = excluded.scholar_canonical_name,
               role = excluded.role,
               password_salt = excluded.password_salt,
               password_hash = excluded.password_hash,
               is_active = 1",
            params![
                uname,
                sp.display_name_ur,
                sp.scholar_canonical_name,
                role,
                salt,
                hash,
                now
            ],
        )?;
    }

    Ok(())
}

pub fn authenticate_user(
    conn: &Connection,
    username: &str,
    password: &str,
) -> rusqlite::Result<Option<(AuthUser, String)>> {
    let uname = username.trim().to_lowercase();
    let row = conn
        .query_row(
            "SELECT id, username, display_name_ur, scholar_canonical_name, role, password_salt, password_hash, is_active
             FROM users WHERE username = ?1",
            params![uname],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, i64>(7)?,
                ))
            },
        )
        .optional()?;

    let Some((id, u, disp, canon, role, salt, hash, active)) = row else {
        return Ok(None);
    };
    if active != 1 || !verify_password_constant_time(password, &salt, &hash) {
        return Ok(None);
    }

    let raw_token = format!("jts_{}", random_hex(32));
    let tok_hash = sha256_hex(raw_token.as_bytes());
    let now = Utc::now();
    let exp = (now + Duration::days(7)).to_rfc3339();
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![tok_hash, id, exp, now.to_rfc3339()],
    )?;

    Ok(Some((
        AuthUser {
            id,
            username: u,
            display_name_ur: disp,
            scholar_canonical_name: canon,
            role,
        },
        raw_token,
    )))
}

pub fn resolve_session_token(
    conn: &Connection,
    raw_token: &str,
) -> rusqlite::Result<Option<AuthUser>> {
    if raw_token.trim().is_empty() {
        return Ok(None);
    }
    let tok_hash = sha256_hex(raw_token.trim().as_bytes());
    let now = Utc::now().to_rfc3339();
    conn.query_row(
        "SELECT u.id, u.username, u.display_name_ur, u.scholar_canonical_name, u.role
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?1 AND s.expires_at > ?2 AND u.is_active = 1",
        params![tok_hash, now],
        |r| {
            Ok(AuthUser {
                id: r.get(0)?,
                username: r.get(1)?,
                display_name_ur: r.get(2)?,
                scholar_canonical_name: r.get(3)?,
                role: r.get(4)?,
            })
        },
    )
    .optional()
}

pub fn revoke_session_token(conn: &Connection, raw_token: &str) -> rusqlite::Result<()> {
    let tok_hash = sha256_hex(raw_token.trim().as_bytes());
    conn.execute("DELETE FROM sessions WHERE token_hash = ?1", params![tok_hash])?;
    Ok(())
}

pub fn record_audit_log(
    conn: &Connection,
    submission_id: &str,
    version_number: i64,
    actor: &AuthUser,
    action: &str,
    old_status: &str,
    new_status: &str,
    reason: &str,
    changes: &serde_json::Value,
) -> rusqlite::Result<()> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO audit_logs (submission_id, version_number, actor_user_id, actor_name, actor_role, action, old_status, new_status, reason, changes_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            submission_id,
            version_number,
            actor.id,
            actor.display_name_ur,
            actor.role,
            action,
            old_status,
            new_status,
            reason,
            serde_json::to_string(changes).unwrap_or_else(|_| "{}".to_string()),
            now
        ],
    )?;
    Ok(())
}

pub fn push_notification(
    conn: &Connection,
    recipient_user_id: Option<i64>,
    recipient_role: &str,
    submission_id: &str,
    event_type: &str,
    title: &str,
    decision_label: &str,
    message: &str,
    youtube_url: &str,
    dedup_key: Option<&str>,
) -> rusqlite::Result<()> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT OR IGNORE INTO notifications
         (recipient_user_id, recipient_role, submission_id, event_type, title, decision_label, message, youtube_url, dedup_key, is_read, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10)",
        params![
            recipient_user_id,
            recipient_role,
            submission_id,
            event_type,
            title,
            decision_label,
            message,
            youtube_url,
            dedup_key,
            now
        ],
    )?;
    Ok(())
}

pub fn map_submission_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<SubmissionRecord> {
    let id: String = r.get(0)?;
    let video_format: String = r.get(4)?;
    let status: String = r.get(14)?;
    let yt_id: String = r.get(19)?;
    let thumb_path: String = r.get(24)?;
    let audio_path: String = r.get(25)?;
    let has_priv_vid: i64 = r.get(29)?;

    let thumbnail_url = if !thumb_path.is_empty() {
        format!("/api/jamiat-tube/submissions/{id}/thumbnail")
    } else if !yt_id.is_empty() && !yt_id.starts_with("SJ_OFF_") {
        format!("https://img.youtube.com/vi/{yt_id}/hqdefault.jpg")
    } else {
        "/images/youtube-channel-logo.jpg".to_string()
    };

    Ok(SubmissionRecord {
        id,
        tracking_code: r.get(1)?,
        scholar_user_id: r.get(2)?,
        scholar_name: r.get(3)?,
        is_reel: video_format == "reel",
        video_format,
        title: r.get(5)?,
        description: r.get(6)?,
        speaker: r.get(7)?,
        category: r.get(8)?,
        location: r.get(9)?,
        duration: r.get(10)?,
        target_playlist_id: r.get(11)?,
        target_playlist_title: r.get(12)?,
        tags: r.get(13)?,
        status_label_ur: status_to_urdu(&status).to_string(),
        status,
        current_version_number: r.get(15)?,
        approved_version_number: r.get(16)?,
        rejection_reason: r.get(17)?,
        publish_error: r.get(18)?,
        youtube_id: yt_id,
        youtube_url: r.get(20)?,
        youtube_privacy_status: r.get(21)?,
        youtube_channel_id: r.get(22)?,
        youtube_views: r.get(23)?,
        has_custom_thumbnail: !thumb_path.is_empty(),
        has_authorized_audio: !audio_path.is_empty(),
        thumbnail_url,
        created_at: r.get(26)?,
        updated_at: r.get(27)?,
        published_at: r.get(28)?,
        has_private_video: has_priv_vid > 0,
        youtube_upload_mode: r.get(30)?,
    })
}

pub const SUBMISSION_SELECT_SQL: &str = "
    SELECT
        s.id, s.tracking_code, s.scholar_user_id, s.scholar_name, s.video_format,
        s.title, s.description, s.speaker, s.category, s.location,
        s.duration, s.target_playlist_id, s.target_playlist_title, s.tags, s.status,
        s.current_version_number, s.approved_version_number, s.rejection_reason, s.publish_error,
        s.youtube_id, s.youtube_url, s.youtube_privacy_status, s.youtube_channel_id, s.youtube_views,
        s.thumbnail_path, s.authorized_audio_path, s.created_at, s.updated_at, s.published_at,
        EXISTS(
            SELECT 1 FROM submission_versions sv
            WHERE sv.submission_id = s.id AND sv.version_number = s.current_version_number AND sv.private_video_path != ''
        ) AS has_priv_vid,
        s.youtube_upload_mode
    FROM submissions s
";

pub fn get_submission_by_id(
    conn: &Connection,
    sub_id: &str,
) -> rusqlite::Result<Option<SubmissionRecord>> {
    let sql = format!("{SUBMISSION_SELECT_SQL} WHERE s.id = ?1");
    conn.query_row(&sql, params![sub_id], map_submission_row)
        .optional()
}

pub fn get_submission_by_idempotency(
    conn: &Connection,
    idem_key: &str,
) -> rusqlite::Result<Option<SubmissionRecord>> {
    if idem_key.trim().is_empty() {
        return Ok(None);
    }
    let sql = format!("{SUBMISSION_SELECT_SQL} WHERE s.idempotency_key = ?1");
    conn.query_row(&sql, params![idem_key.trim()], map_submission_row)
        .optional()
}

pub fn get_submission_versions(
    conn: &Connection,
    sub_id: &str,
) -> rusqlite::Result<Vec<SubmissionVersionRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, submission_id, version_number, private_video_path, video_mime_type, video_size_bytes,
                video_sha256, youtube_id, youtube_url, youtube_privacy_status, is_public, notes,
                created_by_user_id, created_at
         FROM submission_versions
         WHERE submission_id = ?1
         ORDER BY version_number DESC",
    )?;
    let rows = stmt.query_map(params![sub_id], |r| {
        let p: String = r.get(3)?;
        let pub_i: i64 = r.get(10)?;
        Ok(SubmissionVersionRecord {
            id: r.get(0)?,
            submission_id: r.get(1)?,
            version_number: r.get(2)?,
            has_private_video: !p.is_empty(),
            video_mime_type: r.get(4)?,
            video_size_bytes: r.get(5)?,
            video_sha256: r.get(6)?,
            youtube_id: r.get(7)?,
            youtube_url: r.get(8)?,
            youtube_privacy_status: r.get(9)?,
            is_public: pub_i == 1,
            notes: r.get(11)?,
            created_by_user_id: r.get(12)?,
            created_at: r.get(13)?,
        })
    })?;
    rows.collect()
}

pub fn get_submission_audit_logs(
    conn: &Connection,
    sub_id: &str,
) -> rusqlite::Result<Vec<AuditLogRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, submission_id, version_number, actor_user_id, actor_name, actor_role,
                action, old_status, new_status, reason, changes_json, created_at
         FROM audit_logs
         WHERE submission_id = ?1
         ORDER BY id DESC",
    )?;
    let rows = stmt.query_map(params![sub_id], |r| {
        let cj: String = r.get(10)?;
        Ok(AuditLogRecord {
            id: r.get(0)?,
            submission_id: r.get(1)?,
            version_number: r.get(2)?,
            actor_user_id: r.get(3)?,
            actor_name: r.get(4)?,
            actor_role: r.get(5)?,
            action: r.get(6)?,
            old_status: r.get(7)?,
            new_status: r.get(8)?,
            reason: r.get(9)?,
            changes: serde_json::from_str(&cj).unwrap_or_else(|_| serde_json::json!({})),
            created_at: r.get(11)?,
        })
    })?;
    rows.collect()
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct SubmissionFilterQuery {
    #[serde(default)]
    pub tab: String, // all | under_review | approved | rejected | published
    #[serde(default)]
    pub q: String, // general search across scholar_name + title
    #[serde(default)]
    pub scholar: String, // filter by scholar name
    #[serde(default)]
    pub title: String, // filter by title
    #[serde(default)]
    pub status: String, // explicit status filter (works alongside or inside 'all' tab)
    #[serde(default)]
    pub video_format: String, // video | reel | all
    #[serde(default)]
    pub date_from: String, // YYYY-MM-DD
    #[serde(default)]
    pub date_to: String, // YYYY-MM-DD
    #[serde(default)]
    pub period: String, // today | 7d | 30d | 90d
    #[serde(default)]
    pub page: Option<usize>,
    #[serde(default)]
    pub per_page: Option<usize>,
}

pub fn query_submissions_for_actor(
    conn: &Connection,
    actor: &AuthUser,
    flt: &SubmissionFilterQuery,
) -> rusqlite::Result<(Vec<SubmissionRecord>, FiveTabCounts, usize, usize, usize)> {
    let sql = if actor.role == "media_admin" {
        format!("{SUBMISSION_SELECT_SQL} ORDER BY s.updated_at DESC, s.created_at DESC")
    } else {
        format!(
            "{SUBMISSION_SELECT_SQL} WHERE s.scholar_user_id = {} ORDER BY s.updated_at DESC, s.created_at DESC",
            actor.id
        )
    };

    let mut stmt = conn.prepare(&sql)?;
    let all_for_scope: Vec<SubmissionRecord> = stmt
        .query_map([], map_submission_row)?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    // Apply non-tab filters first so tab counts reflect current search/filter criteria accurately,
    // while also computing unfiltered total counts
    let today = Utc::now().date_naive();
    let period_cutoff: Option<NaiveDate> = match flt.period.trim() {
        "today" => Some(today),
        "7d" => Some(today - Duration::days(7)),
        "30d" => Some(today - Duration::days(30)),
        "90d" => Some(today - Duration::days(90)),
        _ => None,
    };
    let from_date = NaiveDate::parse_from_str(flt.date_from.trim(), "%Y-%m-%d").ok();
    let to_date = NaiveDate::parse_from_str(flt.date_to.trim(), "%Y-%m-%d").ok();

    let matches_non_tab = |s: &SubmissionRecord| -> bool {
        if !flt.q.trim().is_empty() {
            let combined = format!(
                "{} {} {} {}",
                s.title, s.scholar_name, s.speaker, s.tracking_code
            );
            if !matches_query_diacritic_aware(&combined, &flt.q) {
                return false;
            }
        }
        if !flt.scholar.trim().is_empty() {
            let sch_blob = format!("{} {}", s.scholar_name, s.speaker);
            if !matches_query_diacritic_aware(&sch_blob, &flt.scholar) {
                return false;
            }
        }
        if !flt.title.trim().is_empty() && !matches_query_diacritic_aware(&s.title, &flt.title) {
            return false;
        }
        let fmt_f = flt.video_format.trim();
        if !fmt_f.is_empty() && fmt_f != "all" && s.video_format != fmt_f {
            return false;
        }
        let st_f = flt.status.trim();
        if !st_f.is_empty() && st_f != "all" && s.status != st_f {
            return false;
        }
        let item_date = s
            .created_at
            .get(0..10)
            .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok());
        if let Some(cutoff) = period_cutoff {
            if let Some(d) = item_date {
                if d < cutoff {
                    return false;
                }
            }
        }
        if let Some(fd) = from_date {
            if let Some(d) = item_date {
                if d < fd {
                    return false;
                }
            }
        }
        if let Some(td) = to_date {
            if let Some(d) = item_date {
                if d > td {
                    return false;
                }
            }
        }
        true
    };

    let mut counts = FiveTabCounts::default();
    let mut non_tab_matched = Vec::new();
    for item in all_for_scope {
        if matches_non_tab(&item) {
            counts.all += 1;
            match item.status.as_str() {
                "under_review" => counts.under_review += 1,
                "approved" => counts.approved += 1,
                "rejected" => counts.rejected += 1,
                "published" => counts.published += 1,
                _ => {}
            }
            non_tab_matched.push(item);
        }
    }

    let active_tab = match flt.tab.trim() {
        "under_review" | "approved" | "rejected" | "published" => flt.tab.trim(),
        _ => "all",
    };

    let tab_filtered: Vec<SubmissionRecord> = if active_tab == "all" {
        non_tab_matched
    } else {
        non_tab_matched
            .into_iter()
            .filter(|s| s.status == active_tab)
            .collect()
    };

    let total_filtered = tab_filtered.len();
    let per_page = flt.per_page.unwrap_or(20).clamp(1, 200);
    let total_pages = ((total_filtered + per_page - 1) / per_page).max(1);
    let page = flt.page.unwrap_or(1).clamp(1, total_pages);
    let start = (page - 1) * per_page;
    let paged = tab_filtered
        .into_iter()
        .skip(start)
        .take(per_page)
        .collect();

    Ok((paged, counts, page, per_page, total_filtered))
}

pub fn compute_search_norm(title: &str, scholar_name: &str, speaker: &str, desc: &str) -> String {
    normalize_search_text(&format!("{title} {scholar_name} {speaker} {desc}"))
}

pub fn check_duplicate_youtube_id(
    conn: &Connection,
    youtube_id: &str,
    exclude_submission_id: Option<&str>,
) -> rusqlite::Result<Option<String>> {
    if youtube_id.trim().is_empty() {
        return Ok(None);
    }
    let existing_sub: Option<(String, String)> = conn
        .query_row(
            "SELECT id, tracking_code FROM submissions WHERE youtube_id = ?1",
            params![youtube_id.trim()],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((sid, code)) = existing_sub {
        if exclude_submission_id != Some(sid.as_str()) {
            return Ok(Some(code));
        }
    }
    let existing_pub: Option<String> = conn
        .query_row(
            "SELECT id FROM public_gallery_items WHERE youtube_id = ?1 AND is_active_on_youtube = 1",
            params![youtube_id.trim()],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(pid) = existing_pub {
        if exclude_submission_id.is_none() {
            return Ok(Some(pid));
        }
    }
    Ok(None)
}

pub fn upsert_published_gallery_item(
    conn: &Connection,
    sub: &SubmissionRecord,
) -> rusqlite::Result<()> {
    let pub_at = sub
        .published_at
        .clone()
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    let auth_audio: String = conn
        .query_row(
            "SELECT authorized_audio_path FROM submissions WHERE id = ?1",
            params![sub.id],
            |r| r.get(0),
        )
        .unwrap_or_default();
    let thumb = if sub.has_custom_thumbnail {
        format!("/api/jamiat-tube/public/thumbnail/{}", sub.id)
    } else if !sub.youtube_id.is_empty() && !sub.youtube_id.starts_with("SJ_OFF_") {
        format!("https://img.youtube.com/vi/{}/hqdefault.jpg", sub.youtube_id)
    } else {
        "/images/youtube-channel-logo.jpg".to_string()
    };

    conn.execute(
        "INSERT INTO public_gallery_items (
            id, submission_id, youtube_id, channel_id, video_format, title, description,
            speaker, category, duration, location, series_playlist_id, series_playlist_title,
            tags, thumbnail_url, authorized_audio_path, youtube_views, is_active_on_youtube, published_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, 1, ?18)
         ON CONFLICT(submission_id) DO UPDATE SET
            youtube_id = excluded.youtube_id,
            video_format = excluded.video_format,
            title = excluded.title,
            description = excluded.description,
            speaker = excluded.speaker,
            category = excluded.category,
            duration = excluded.duration,
            location = excluded.location,
            series_playlist_id = excluded.series_playlist_id,
            series_playlist_title = excluded.series_playlist_title,
            tags = excluded.tags,
            thumbnail_url = excluded.thumbnail_url,
            authorized_audio_path = excluded.authorized_audio_path,
            youtube_views = excluded.youtube_views,
            is_active_on_youtube = 1",
        params![
            format!("jt-pub-{}", sub.youtube_id),
            sub.id,
            sub.youtube_id,
            OFFICIAL_CHANNEL_ID,
            sub.video_format,
            sub.title,
            sub.description,
            sub.speaker,
            sub.category,
            sub.duration,
            sub.location,
            sub.target_playlist_id,
            sub.target_playlist_title,
            sub.tags,
            thumb,
            auth_audio,
            sub.youtube_views,
            pub_at
        ],
    )?;
    Ok(())
}
