use crate::{
    db::{open_db, push_notification, random_hex, record_audit_log},
    json_err,
    normalize::{
        extract_youtube_id, is_excluded_speaker_content, matches_query_diacritic_aware,
        normalize_search_text, OFFICIAL_CHANNEL_ID,
    },
    require_media_admin, require_user, AppState,
};
use axum::{
    body::Body,
    extract::{Path as AxumPath, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    fs,
    io::{Read, Seek, SeekFrom},
    path::Path,
    time::Instant,
};

// ============================================================================
// 1. FAQIH TUBE: SQLITE FTS5 SPOKEN-WORD SEARCH, EXPORT & ADMIN PROOFREADER
// ============================================================================

#[derive(Debug, Deserialize, Default)]
pub struct TranscriptSearchQuery {
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub speaker: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub limit: Option<usize>,
}

pub async fn api_transcript_fts_search(
    State(state): State<AppState>,
    Query(qry): Query<TranscriptSearchQuery>,
) -> Response {
    let started = Instant::now();
    let q_norm = normalize_search_text(&qry.q);
    if q_norm.is_empty() {
        return Json(json!({
            "ok": true,
            "query": qry.q,
            "count": 0,
            "elapsedMs": 0,
            "matches": []
        }))
        .into_response();
    }

    let limit = qry.limit.unwrap_or(40).clamp(1, 150);
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    // Build safe FTS5 prefix expression over normalized tokens (including ال-stripped variants)
    let fts_tokens: Vec<String> = q_norm
        .split_whitespace()
        .filter(|t| !t.is_empty())
        .map(|t| {
            let clean: String = t
                .chars()
                .filter(|c| c.is_alphanumeric() || ('\u{0600}'..='\u{06FF}').contains(c))
                .collect();
            if clean.chars().count() >= 4
                && clean.starts_with("ال")
                && !matches!(clean.as_str(), "اللہ" | "الہ" | "الہی" | "الا" | "الی" | "التی" | "الذی" | "الذین" | "الایمان")
            {
                let stripped = &clean["ال".len()..];
                if stripped.chars().count() >= 2 {
                    return format!("(\"{clean}\"* OR \"{stripped}\"*)");
                }
            }
            format!("\"{clean}\"*")
        })
        .filter(|t| t.len() > 3)
        .collect();

    let mut matches = Vec::new();
    if !fts_tokens.is_empty() {
        let fts_expr = fts_tokens.join(" AND ");
        if let Ok(mut stmt) = conn.prepare(
            "SELECT youtube_id, segment_index, start_sec, timestamp_str, video_title, speaker, category, content_ur
             FROM transcript_segments_fts
             WHERE content_norm MATCH ?1
             LIMIT ?2",
        ) {
            if let Ok(rows) = stmt.query_map(params![fts_expr, (limit * 3) as i64], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, String>(7)?,
                ))
            }) {
                for row in rows.flatten() {
                    let (yid, seg_idx, start_sec, ts, vtitle, spk, cat, text_ur) = row;
                    if !qry.speaker.trim().is_empty()
                        && !matches_query_diacritic_aware(&spk, &qry.speaker)
                    {
                        continue;
                    }
                    if !qry.category.trim().is_empty()
                        && !matches_query_diacritic_aware(&cat, &qry.category)
                    {
                        continue;
                    }
                    let has_ts = start_sec >= 0 && !ts.is_empty();
                    matches.push(json!({
                        "youtubeId": yid,
                        "videoId": format!("yt-auto-vid-{yid}"),
                        "segmentIndex": seg_idx,
                        "hasTimestamps": has_ts,
                        "startSec": if has_ts { json!(start_sec) } else { json!(null) },
                        "timestamp": if has_ts { ts } else { String::new() },
                        "videoTitle": vtitle,
                        "speaker": spk,
                        "category": cat,
                        "excerptUr": text_ur
                    }));
                    if matches.len() >= limit {
                        break;
                    }
                }
            }
        }
    }

    Json(json!({
        "ok": true,
        "query": qry.q,
        "normalizedQuery": q_norm,
        "count": matches.len(),
        "elapsedMs": started.elapsed().as_millis(),
        "matches": matches
    }))
    .into_response()
}

#[derive(Debug, Deserialize, Default)]
pub struct ExportFormatQuery {
    #[serde(default)]
    pub format: String, // vtt | srt | txt | md | json
    #[serde(default)]
    pub lang: String, // ur | ar | both
}

fn sec_to_hms_ms(sec: f64, srt_comma: bool) -> String {
    let total_ms = (sec.max(0.0) * 1000.0).round() as u64;
    let hrs = total_ms / 3_600_000;
    let mins = (total_ms % 3_600_000) / 60_000;
    let secs = (total_ms % 60_000) / 1000;
    let ms = total_ms % 1000;
    let sep = if srt_comma { ',' } else { '.' };
    format!("{hrs:02}:{mins:02}:{secs:02}{sep}{ms:03}")
}

pub async fn api_transcript_export(
    State(state): State<AppState>,
    AxumPath(youtube_id): AxumPath<String>,
    Query(qry): Query<ExportFormatQuery>,
) -> Response {
    let clean_yid: String = youtube_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    let tr_path = state
        .portal_root
        .join("api/jamiat-tube/transcripts")
        .join(format!("{clean_yid}.json"));
    let Ok(raw) = fs::read_to_string(&tr_path) else {
        return json_err(
            StatusCode::NOT_FOUND,
            "TRANSCRIPT_NOT_FOUND",
            "اس درس کی تفریغ موجود نہیں ہے۔",
        );
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return json_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "PARSE_ERROR",
            "تفریغ فائل پڑھنے میں خرابی۔",
        );
    };

    let fmt = qry.format.trim().to_lowercase();
    let lang = qry.lang.trim().to_lowercase();
    let title = val.get("title").and_then(|x| x.as_str()).unwrap_or(&clean_yid);
    let speaker = val.get("speaker").and_then(|x| x.as_str()).unwrap_or("");
    let empty_segs = Vec::new();
    let segs = val
        .get("segments")
        .and_then(|x| x.as_array())
        .unwrap_or(&empty_segs);

    let pick_text = |s: &Value| -> String {
        let ur = s
            .get("content_ur")
            .or_else(|| s.get("content"))
            .and_then(|x| x.as_str())
            .unwrap_or("");
        let ar = s.get("content_ar").and_then(|x| x.as_str()).unwrap_or(ur);
        match lang.as_str() {
            "ar" => ar.to_string(),
            "both" if ar != ur => format!("{ur}\n{ar}"),
            _ => ur.to_string(),
        }
    };

    let (body_str, content_type, ext) = match fmt.as_str() {
        "srt" => {
            let mut out = String::new();
            for (i, s) in segs.iter().enumerate() {
                let st = s.get("start_time").and_then(|x| x.as_f64()).unwrap_or(0.0);
                let en = s.get("end_time").and_then(|x| x.as_f64()).unwrap_or(st + 10.0);
                out.push_str(&format!(
                    "{}\n{} --> {}\n{}\n\n",
                    i + 1,
                    sec_to_hms_ms(st, true),
                    sec_to_hms_ms(en.max(st + 1.0), true),
                    pick_text(s)
                ));
            }
            (out, "application/x-subrip; charset=utf-8", "srt")
        }
        "txt" => {
            let mut out = format!(
                "جمعیت ٹیوب — صوبائی جمعیت اہل حدیث ممبئی\nعنوان: {title}\nمقرر: {speaker}\nلنک: https://www.youtube.com/watch?v={clean_yid}\n==================================================\n\n"
            );
            for s in segs {
                let ts = s.get("formatted_timestamp").and_then(|x| x.as_str()).unwrap_or("0:00");
                out.push_str(&format!("[{ts}] {}\n\n", pick_text(s)));
            }
            (out, "text/plain; charset=utf-8", "txt")
        }
        "md" => {
            let mut out = format!(
                "# {title}\n\n- **مقرر:** {speaker}\n- **پلیٹ فارم:** جمعیت ٹیوب — صوبائی جمعیت اہل حدیث ممبئی (`@SubaiJamiatAhleHadeesMumbai`)\n- **درس لنک:** https://www.youtube.com/watch?v={clean_yid}\n\n---\n\n"
            );
            for s in segs {
                let ts = s.get("formatted_timestamp").and_then(|x| x.as_str()).unwrap_or("0:00");
                let st = s.get("start_time").and_then(|x| x.as_f64()).unwrap_or(0.0) as u64;
                out.push_str(&format!(
                    "### [{ts}](https://www.youtube.com/watch?v={clean_yid}&t={st}s)\n{}\n\n",
                    pick_text(s)
                ));
            }
            (out, "text/markdown; charset=utf-8", "md")
        }
        "json" => (raw, "application/json; charset=utf-8", "json"),
        _ => {
            let mut out = String::from("WEBVTT\n\n");
            for (i, s) in segs.iter().enumerate() {
                let st = s.get("start_time").and_then(|x| x.as_f64()).unwrap_or(0.0);
                let en = s.get("end_time").and_then(|x| x.as_f64()).unwrap_or(st + 10.0);
                out.push_str(&format!(
                    "{}\n{} --> {}\n{}\n\n",
                    i + 1,
                    sec_to_hms_ms(st, false),
                    sec_to_hms_ms(en.max(st + 1.0), false),
                    pick_text(s)
                ));
            }
            (out, "text/vtt; charset=utf-8", "vtt")
        }
    };

    let disp = format!("attachment; filename=\"jamiat-tube-{clean_yid}.{ext}\"");
    let mut resp = Response::new(Body::from(body_str));
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        header::HeaderValue::from_static(content_type),
    );
    if let Ok(hv) = header::HeaderValue::from_str(&disp) {
        resp.headers_mut().insert(header::CONTENT_DISPOSITION, hv);
    }
    resp
}

#[derive(Debug, Deserialize)]
pub struct AdminTranscriptEditReq {
    pub segment_index: usize,
    pub content_ur: String,
    #[serde(default)]
    pub content_ar: Option<String>,
}

pub async fn api_admin_update_transcript(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(youtube_id): AxumPath<String>,
    Json(req): Json<AdminTranscriptEditReq>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    if req.content_ur.trim().is_empty() {
        return json_err(
            StatusCode::BAD_REQUEST,
            "EMPTY_SEGMENT",
            "تفریغ کی عبارت خالی نہیں ہو سکتی۔",
        );
    }
    let clean_yid: String = youtube_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    let tr_path = state
        .portal_root
        .join("api/jamiat-tube/transcripts")
        .join(format!("{clean_yid}.json"));

    let _guard = state.write_lock.lock().unwrap();
    let Ok(raw) = fs::read_to_string(&tr_path) else {
        return json_err(StatusCode::NOT_FOUND, "TRANSCRIPT_NOT_FOUND", "تفریغ فائل موجود نہیں۔");
    };
    let Ok(mut val) = serde_json::from_str::<Value>(&raw) else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "PARSE_ERROR", "فائل خرابی۔");
    };

    let title = val.get("title").and_then(|x| x.as_str()).unwrap_or("").to_string();
    let speaker = val.get("speaker").and_then(|x| x.as_str()).unwrap_or("").to_string();

    let Some(segs) = val.get_mut("segments").and_then(|x| x.as_array_mut()) else {
        return json_err(StatusCode::BAD_REQUEST, "NO_SEGMENTS", "کوئی قطعہ موجود نہیں۔");
    };
    let Some(target) = segs.get_mut(req.segment_index) else {
        return json_err(StatusCode::NOT_FOUND, "SEGMENT_NOT_FOUND", "قطعہ نمبر درست نہیں۔");
    };

    target["content"] = json!(req.content_ur.trim());
    target["content_ur"] = json!(req.content_ur.trim());
    if let Some(ar) = req.content_ar.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        target["content_ar"] = json!(ar);
    }
    val["reviewed"] = json!(true);

    if let Ok(pretty) = serde_json::to_string(&val) {
        let _ = fs::write(&tr_path, pretty);
    }

    if let Ok(conn) = open_db(&state.db_path) {
        let norm = normalize_search_text(&format!("{} {} {}", req.content_ur.trim(), title, speaker));
        let _ = conn.execute(
            "UPDATE transcript_segments_fts SET content_ur = ?1, content_norm = ?2
             WHERE youtube_id = ?3 AND segment_index = ?4",
            params![req.content_ur.trim(), norm, clean_yid, req.segment_index as i64],
        );
        let _ = record_audit_log(
            &conn,
            &clean_yid,
            1,
            &admin,
            "transcript_segment_proofread",
            "draft",
            "reviewed",
            &format!("قطعہ #{} کی تصحیح محفوظ کی گئی", req.segment_index + 1),
            &json!({ "youtubeId": clean_yid, "segmentIndex": req.segment_index }),
        );
    }

    Json(json!({
        "ok": true,
        "youtubeId": clean_yid,
        "segmentIndex": req.segment_index,
        "message": "تفریغ کے قطعے کی تصحیح محفوظ کر لی گئی اور تلاش انڈیکس اپڈیٹ کر دیا گیا۔"
    }))
    .into_response()
}

// ============================================================================
// 2. SEPARATE AUTHORIZED ORIGINAL AUDIO ATTACHMENT & HTTP 206 STREAMING
// ============================================================================

#[derive(Debug, Deserialize)]
pub struct AttachAuthorizedAudioReq {
    pub audio_upload_id: String,
    #[serde(default)]
    pub youtube_id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub speaker: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub duration: String,
}

pub async fn api_attach_authorized_audio(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(video_id): AxumPath<String>,
    Json(req): Json<AttachAuthorizedAudioReq>,
) -> Response {
    let (user, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    if user.role != "media_admin" && (user.verification_status != "verified" || !user.can_attach_audio) {
        return json_err(
            StatusCode::FORBIDDEN,
            "AUDIO_PERMISSION_REQUIRED",
            "صرف تصدیق شدہ مجاز عالم یا میڈیا ایڈمن ہی الگ مجاز اصل آڈیو فائل منسلک کر سکتے ہیں۔",
        );
    }

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let upl_row: Option<(i64, String, String, String, i64, i64)> = conn
        .query_row(
            "SELECT owner_user_id, file_kind, mime_type, final_path, total_size, completed
             FROM upload_sessions WHERE upload_id = ?1",
            params![req.audio_upload_id.trim()],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .optional()
        .unwrap_or(None);

    let Some((owner_id, kind, mime, final_path, size_bytes, completed)) = upl_row else {
        return json_err(StatusCode::NOT_FOUND, "AUDIO_UPLOAD_NOT_FOUND", "اپ لوڈ کردہ آڈیو سیشن موجود نہیں۔");
    };
    if owner_id != user.id && user.role != "media_admin" {
        return json_err(StatusCode::FORBIDDEN, "FORBIDDEN", "یہ آڈیو اپ لوڈ سیشن آپ کی ملکیت نہیں ہے۔");
    }
    if kind != "audio" || completed != 1 || final_path.is_empty() || !Path::new(&final_path).exists() {
        return json_err(
            StatusCode::BAD_REQUEST,
            "AUDIO_INCOMPLETE",
            "آڈیو فائل کا اپ لوڈ مکمل نہیں ہوا یا فائل کی قسم آڈیو نہیں ہے۔",
        );
    }

    let clean_vid = video_id.trim();
    let yid = extract_youtube_id(&req.youtube_id)
        .or_else(|| extract_youtube_id(clean_vid))
        .unwrap_or_default();
    let now = Utc::now().to_rfc3339();
    let title = if req.title.trim().is_empty() {
        format!("صوتی درس — {clean_vid}")
    } else {
        req.title.trim().to_string()
    };

    let _ = conn.execute(
        "INSERT INTO catalog_authorized_audio
         (video_id, youtube_id, title, speaker, category, duration, audio_file_path, audio_mime_type, audio_size_bytes, attached_by_user_id, attached_by_name, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(video_id) DO UPDATE SET
            youtube_id = excluded.youtube_id,
            title = excluded.title,
            speaker = CASE WHEN excluded.speaker != '' THEN excluded.speaker ELSE catalog_authorized_audio.speaker END,
            category = CASE WHEN excluded.category != '' THEN excluded.category ELSE catalog_authorized_audio.category END,
            duration = CASE WHEN excluded.duration != '' THEN excluded.duration ELSE catalog_authorized_audio.duration END,
            audio_file_path = excluded.audio_file_path,
            audio_mime_type = excluded.audio_mime_type,
            audio_size_bytes = excluded.audio_size_bytes,
            attached_by_user_id = excluded.attached_by_user_id,
            attached_by_name = excluded.attached_by_name,
            created_at = excluded.created_at",
        params![
            clean_vid,
            yid,
            title,
            req.speaker.trim(),
            req.category.trim(),
            req.duration.trim(),
            final_path,
            mime,
            size_bytes,
            user.id,
            user.display_name_ur,
            now
        ],
    );

    let audio_url = format!("/api/jamiat-tube/public/lesson-audio/{clean_vid}");
    let _ = record_audit_log(
        &conn,
        clean_vid,
        1,
        &user,
        "attach_authorized_original_audio",
        "",
        "audio_attached",
        "الگ مجاز اصل آڈیو فائل منسلک کی گئی (یوٹیوب اسٹریم سے آزاد)",
        &json!({ "videoId": clean_vid, "youtubeId": yid, "sizeBytes": size_bytes }),
    );

    Json(json!({
        "ok": true,
        "videoId": clean_vid,
        "youtubeId": yid,
        "authorizedAudioUrl": audio_url,
        "message": "الگ مجاز اصل آڈیو فائل کامیابی سے منسلک ہو گئی؛ اب اس درس کے لیے «صرف آڈیو» پلیئر مکمل فعال ہے۔"
    }))
    .into_response()
}

pub async fn api_list_authorized_audio_catalog(State(state): State<AppState>) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT video_id, youtube_id, title, speaker, category, duration, audio_mime_type, audio_size_bytes, attached_by_name, created_at, audio_file_path
         FROM catalog_authorized_audio ORDER BY created_at DESC",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            let vid: String = r.get(0)?;
            let fp: String = r.get(10)?;
            Ok((
                fp,
                json!({
                    "videoId": vid.clone(),
                    "youtubeId": r.get::<_, String>(1)?,
                    "title": r.get::<_, String>(2)?,
                    "speaker": r.get::<_, String>(3)?,
                    "category": r.get::<_, String>(4)?,
                    "duration": r.get::<_, String>(5)?,
                    "mimeType": r.get::<_, String>(6)?,
                    "sizeBytes": r.get::<_, i64>(7)?,
                    "attachedBy": r.get::<_, String>(8)?,
                    "createdAt": r.get::<_, String>(9)?,
                    "authorizedAudioUrl": format!("/api/jamiat-tube/public/lesson-audio/{vid}")
                }),
            ))
        }) {
            for (fp, obj) in rows.flatten() {
                if Path::new(&fp).exists() {
                    items.push(obj);
                }
            }
        }
    }

    // Also include published submissions that carry authorized_audio_path
    if let Ok(mut stmt) = conn.prepare(
        "SELECT id, submission_id, youtube_id, title, speaker, category, duration, published_at, authorized_audio_path
         FROM public_gallery_items
         WHERE is_active_on_youtube = 1 AND authorized_audio_path != ''
         ORDER BY published_at DESC",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            let id: String = r.get(0)?;
            let sub_id: String = r.get(1)?;
            let fp: String = r.get(8)?;
            Ok((
                fp,
                json!({
                    "videoId": id,
                    "submissionId": sub_id.clone(),
                    "youtubeId": r.get::<_, String>(2)?,
                    "title": r.get::<_, String>(3)?,
                    "speaker": r.get::<_, String>(4)?,
                    "category": r.get::<_, String>(5)?,
                    "duration": r.get::<_, String>(6)?,
                    "createdAt": r.get::<_, String>(7)?,
                    "authorizedAudioUrl": format!("/api/jamiat-tube/public/audio/{sub_id}")
                }),
            ))
        }) {
            for (fp, obj) in rows.flatten() {
                if Path::new(&fp).exists() {
                    items.push(obj);
                }
            }
        }
    }

    Json(json!({
        "ok": true,
        "count": items.len(),
        "items": items
    }))
    .into_response()
}

pub async fn api_stream_lesson_authorized_audio(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(video_id): AxumPath<String>,
) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT audio_file_path, audio_mime_type FROM catalog_authorized_audio WHERE video_id = ?1 OR (youtube_id != '' AND youtube_id = ?1) LIMIT 1",
            params![video_id.trim()],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .unwrap_or(None);

    let Some((file_path, mime)) = row else {
        return json_err(
            StatusCode::NOT_FOUND,
            "AUTHORIZED_AUDIO_UNAVAILABLE",
            "اس درس کی الگ مجاز اصل آڈیو فائل موجود نہیں ہے۔",
        );
    };

    stream_file_with_byte_range(Path::new(&file_path), &mime, &headers)
}

pub fn stream_file_with_byte_range(path: &Path, mime: &str, headers: &HeaderMap) -> Response {
    if !path.exists() {
        return json_err(StatusCode::NOT_FOUND, "FILE_MISSING", "فائل موجود نہیں۔");
    }
    let Ok(mut file) = fs::File::open(path) else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "IO_ERROR", "فائل کھل نہ سکی۔");
    };
    let total_len = file.metadata().map(|m| m.len()).unwrap_or(0);
    if total_len == 0 {
        return json_err(StatusCode::NOT_FOUND, "EMPTY_FILE", "فائل خالی ہے۔");
    }

    if let Some(range_val) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some(spec) = range_val.strip_prefix("bytes=") {
            let parts: Vec<&str> = spec.split('-').collect();
            let start = parts.first().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
            let mut end = parts
                .get(1)
                .and_then(|s| if s.is_empty() { None } else { s.parse::<u64>().ok() })
                .unwrap_or_else(|| (start + 2 * 1024 * 1024).min(total_len - 1));
            if end >= total_len {
                end = total_len - 1;
            }
            if start <= end && file.seek(SeekFrom::Start(start)).is_ok() {
                let len = (end - start + 1) as usize;
                let mut buf = vec![0u8; len];
                if file.read_exact(&mut buf).is_ok() {
                    let mut resp = Response::new(Body::from(buf));
                    *resp.status_mut() = StatusCode::PARTIAL_CONTENT;
                    if let Ok(hv) = header::HeaderValue::from_str(mime) {
                        resp.headers_mut().insert(header::CONTENT_TYPE, hv);
                    }
                    resp.headers_mut().insert(
                        header::ACCEPT_RANGES,
                        header::HeaderValue::from_static("bytes"),
                    );
                    if let Ok(cr) =
                        header::HeaderValue::from_str(&format!("bytes {start}-{end}/{total_len}"))
                    {
                        resp.headers_mut().insert(header::CONTENT_RANGE, cr);
                    }
                    if let Ok(cl) = header::HeaderValue::from_str(&len.to_string()) {
                        resp.headers_mut().insert(header::CONTENT_LENGTH, cl);
                    }
                    return resp;
                }
            }
        }
    }

    let Ok(bytes) = fs::read(path) else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "IO_ERROR", "فائل پڑھنے میں خرابی۔");
    };
    let mut resp = Response::new(Body::from(bytes));
    if let Ok(hv) = header::HeaderValue::from_str(mime) {
        resp.headers_mut().insert(header::CONTENT_TYPE, hv);
    }
    resp.headers_mut().insert(
        header::ACCEPT_RANGES,
        header::HeaderValue::from_static("bytes"),
    );
    resp
}

// ============================================================================
// 3. SALAFI TUBE: CLIPS, FAWA'ID WALL, TIMESTAMPED ISTIFTA, COMMUNITY & COURSES
// ============================================================================

#[derive(Debug, Deserialize, Default)]
pub struct VideoFilterQuery {
    #[serde(default)]
    pub video_id: String,
    #[serde(default)]
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateClipReq {
    pub video_id: String,
    pub youtube_id: String,
    pub video_title: String,
    pub speaker: String,
    pub clip_title: String,
    pub start_sec: i64,
    pub end_sec: i64,
    #[serde(default)]
    pub created_by_name: String,
}

pub async fn api_create_clip(
    State(state): State<AppState>,
    Json(req): Json<CreateClipReq>,
) -> Response {
    if req.clip_title.trim().is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "CLIP_TITLE_REQUIRED", "کلپ کا عنوان درج کریں۔");
    }
    if req.end_sec <= req.start_sec || (req.end_sec - req.start_sec) > 300 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INVALID_CLIP_RANGE",
            "کلپ کا دورانیہ ۱ سیکنڈ سے ۵ منٹ (۳۰۰ سیکنڈ) کے درمیان ہونا چاہیے۔",
        );
    }
    if is_excluded_speaker_content(&format!("{} {} {}", req.video_title, req.speaker, req.clip_title)) {
        return json_err(StatusCode::FORBIDDEN, "EXCLUDED_CONTENT", "غیر مجاز مواد۔");
    }

    let clip_id = format!("clp_{}", random_hex(5));
    let author = if req.created_by_name.trim().is_empty() {
        "طالبِ علم"
    } else {
        req.created_by_name.trim()
    };
    let now = Utc::now().to_rfc3339();

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let _ = conn.execute(
        "INSERT INTO lesson_clips
         (clip_id, video_id, youtube_id, video_title, speaker, clip_title, start_sec, end_sec, created_by_name, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            clip_id,
            req.video_id.trim(),
            req.youtube_id.trim(),
            req.video_title.trim(),
            req.speaker.trim(),
            req.clip_title.trim(),
            req.start_sec.max(0),
            req.end_sec,
            author,
            now
        ],
    );

    (
        StatusCode::CREATED,
        Json(json!({
            "ok": true,
            "clip": {
                "clipId": clip_id,
                "videoId": req.video_id.trim(),
                "youtubeId": req.youtube_id.trim(),
                "videoTitle": req.video_title.trim(),
                "speaker": req.speaker.trim(),
                "clipTitle": req.clip_title.trim(),
                "startSec": req.start_sec.max(0),
                "endSec": req.end_sec,
                "createdByName": author,
                "createdAt": now
            },
            "message": "منتخب علمی کلپ محفوظ ہو گیا؛ اب آپ اس کا براہِ راست لنک شیئر کر سکتے ہیں۔"
        })),
    )
        .into_response()
}

pub async fn api_list_clips(
    State(state): State<AppState>,
    Query(qry): Query<VideoFilterQuery>,
) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let mut clips = Vec::new();
    let sql = if qry.video_id.trim().is_empty() {
        "SELECT clip_id, video_id, youtube_id, video_title, speaker, clip_title, start_sec, end_sec, created_by_name, created_at
         FROM lesson_clips ORDER BY created_at DESC LIMIT 60"
    } else {
        "SELECT clip_id, video_id, youtube_id, video_title, speaker, clip_title, start_sec, end_sec, created_by_name, created_at
         FROM lesson_clips WHERE video_id = ?1 OR youtube_id = ?1 ORDER BY created_at DESC LIMIT 60"
    };
    if let Ok(mut stmt) = conn.prepare(sql) {
        let mapper = |r: &rusqlite::Row<'_>| {
            Ok(json!({
                "clipId": r.get::<_, String>(0)?,
                "videoId": r.get::<_, String>(1)?,
                "youtubeId": r.get::<_, String>(2)?,
                "videoTitle": r.get::<_, String>(3)?,
                "speaker": r.get::<_, String>(4)?,
                "clipTitle": r.get::<_, String>(5)?,
                "startSec": r.get::<_, i64>(6)?,
                "endSec": r.get::<_, i64>(7)?,
                "createdByName": r.get::<_, String>(8)?,
                "createdAt": r.get::<_, String>(9)?
            }))
        };
        if qry.video_id.trim().is_empty() {
            if let Ok(rows) = stmt.query_map([], mapper) {
                clips.extend(rows.flatten());
            }
        } else if let Ok(rows) = stmt.query_map(params![qry.video_id.trim()], mapper) {
            clips.extend(rows.flatten());
        }
    }
    Json(json!({ "ok": true, "clips": clips })).into_response()
}

pub async fn api_get_clip(
    State(state): State<AppState>,
    AxumPath(clip_id): AxumPath<String>,
) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let row = conn
        .query_row(
            "SELECT clip_id, video_id, youtube_id, video_title, speaker, clip_title, start_sec, end_sec, created_by_name, created_at
             FROM lesson_clips WHERE clip_id = ?1",
            params![clip_id.trim()],
            |r| {
                Ok(json!({
                    "clipId": r.get::<_, String>(0)?,
                    "videoId": r.get::<_, String>(1)?,
                    "youtubeId": r.get::<_, String>(2)?,
                    "videoTitle": r.get::<_, String>(3)?,
                    "speaker": r.get::<_, String>(4)?,
                    "clipTitle": r.get::<_, String>(5)?,
                    "startSec": r.get::<_, i64>(6)?,
                    "endSec": r.get::<_, i64>(7)?,
                    "createdByName": r.get::<_, String>(8)?,
                    "createdAt": r.get::<_, String>(9)?
                }))
            },
        )
        .optional()
        .unwrap_or(None);

    match row {
        Some(c) => Json(json!({ "ok": true, "clip": c })).into_response(),
        None => json_err(StatusCode::NOT_FOUND, "CLIP_NOT_FOUND", "کلپ موجود نہیں۔"),
    }
}

#[derive(Debug, Deserialize)]
pub struct CreateFaidaReq {
    pub video_id: String,
    #[serde(default)]
    pub youtube_id: String,
    pub video_title: String,
    #[serde(default)]
    pub speaker: String,
    #[serde(default)]
    pub timestamp_sec: i64,
    #[serde(default)]
    pub author_name: String,
    #[serde(default)]
    pub tag: String,
    pub body: String,
}

pub async fn api_list_fawaid(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(qry): Query<VideoFilterQuery>,
) -> Response {
    let is_admin = require_media_admin(&state, &headers).is_ok();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let status_filter = if is_admin && !qry.status.trim().is_empty() {
        qry.status.trim()
    } else {
        "approved"
    };

    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT id, video_id, youtube_id, video_title, speaker, timestamp_sec, author_name, author_role, tag, body, likes_count, status, created_at
         FROM fawaid_wall
         WHERE (?1 = 'all' OR status = ?1)
           AND (?2 = '' OR video_id = ?2 OR youtube_id = ?2)
         ORDER BY id DESC LIMIT 80",
    ) {
        if let Ok(rows) = stmt.query_map(params![status_filter, qry.video_id.trim()], |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?,
                "videoId": r.get::<_, String>(1)?,
                "youtubeId": r.get::<_, String>(2)?,
                "videoTitle": r.get::<_, String>(3)?,
                "speaker": r.get::<_, String>(4)?,
                "timestampSec": r.get::<_, i64>(5)?,
                "authorName": r.get::<_, String>(6)?,
                "authorRole": r.get::<_, String>(7)?,
                "tag": r.get::<_, String>(8)?,
                "body": r.get::<_, String>(9)?,
                "likesCount": r.get::<_, i64>(10)?,
                "status": r.get::<_, String>(11)?,
                "createdAt": r.get::<_, String>(12)?
            }))
        }) {
            items.extend(rows.flatten());
        }
    }

    Json(json!({ "ok": true, "items": items })).into_response()
}

pub async fn api_create_faida(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateFaidaReq>,
) -> Response {
    if req.body.trim().chars().count() < 5 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "FAIDA_TOO_SHORT",
            "علمی فائدہ کم از کم ۵ حروف پر مشتمل ہونا چاہیے۔",
        );
    }
    let actor_opt = require_user(&state, &headers).ok().map(|(u, _)| u);
    let (author_name, author_role, initial_status) = match &actor_opt {
        Some(u) if u.role == "media_admin" => (
            u.display_name_ur.clone(),
            "media_admin".to_string(),
            "approved",
        ),
        Some(u) if u.verification_status == "verified" => (
            u.display_name_ur.clone(),
            "scholar".to_string(),
            "approved",
        ),
        _ => (
            if req.author_name.trim().is_empty() {
                "طالبِ علم".to_string()
            } else {
                req.author_name.trim().to_string()
            },
            "viewer".to_string(),
            "pending",
        ),
    };

    let tag = if req.tag.trim().is_empty() {
        "علمی فائدہ"
    } else {
        req.tag.trim()
    };
    let now = Utc::now().to_rfc3339();

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let _ = conn.execute(
        "INSERT INTO fawaid_wall
         (video_id, youtube_id, video_title, speaker, timestamp_sec, author_name, author_role, tag, body, likes_count, status, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?11)",
        params![
            req.video_id.trim(),
            req.youtube_id.trim(),
            req.video_title.trim(),
            req.speaker.trim(),
            req.timestamp_sec.max(0),
            author_name,
            author_role,
            tag,
            req.body.trim(),
            initial_status,
            now
        ],
    );
    let fid = conn.last_insert_rowid();

    (
        StatusCode::CREATED,
        Json(json!({
            "ok": true,
            "id": fid,
            "status": initial_status,
            "message": if initial_status == "approved" {
                "علمی فائدہ دیوارِ فوائد پر شائع کر دیا گیا۔"
            } else {
                "آپ کا علمی فائدہ موصول ہو گیا ہے اور شعبۂ میڈیا ایڈمن کے مراجعے کے بعد دیوارِ فوائد پر ظاہر ہو گا۔"
            }
        })),
    )
        .into_response()
}

pub async fn api_like_faida(
    State(state): State<AppState>,
    AxumPath(faida_id): AxumPath<i64>,
) -> Response {
    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let _ = conn.execute(
        "UPDATE fawaid_wall SET likes_count = likes_count + 1 WHERE id = ?1",
        params![faida_id],
    );
    let likes: i64 = conn
        .query_row(
            "SELECT COALESCE(likes_count, 0) FROM fawaid_wall WHERE id = ?1",
            params![faida_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    Json(json!({ "ok": true, "id": faida_id, "likesCount": likes })).into_response()
}

#[derive(Debug, Deserialize)]
pub struct ModerateStatusReq {
    pub status: String, // approved | rejected
}

pub async fn api_admin_moderate_faida(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(faida_id): AxumPath<i64>,
    Json(req): Json<ModerateStatusReq>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let st = if req.status == "approved" {
        "approved"
    } else {
        "rejected"
    };
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let _ = conn.execute(
        "UPDATE fawaid_wall SET status = ?1, moderated_by = ?2 WHERE id = ?3",
        params![st, admin.display_name_ur, faida_id],
    );
    Json(json!({ "ok": true, "id": faida_id, "status": st })).into_response()
}

#[derive(Debug, Deserialize)]
pub struct CreateIstiftaReq {
    pub video_id: String,
    #[serde(default)]
    pub youtube_id: String,
    pub video_title: String,
    #[serde(default)]
    pub speaker: String,
    #[serde(default)]
    pub timestamp_sec: i64,
    #[serde(default)]
    pub asker_name: String,
    pub question_ur: String,
}

pub async fn api_list_istifta(
    State(state): State<AppState>,
    Query(qry): Query<VideoFilterQuery>,
) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT id, video_id, youtube_id, video_title, speaker, timestamp_sec, asker_name, question_ur, answer_ur, answered_by_name, status, created_at, answered_at
         FROM timestamped_istifta
         WHERE (?1 = '' OR video_id = ?1 OR youtube_id = ?1)
           AND (?2 = '' OR ?2 = 'all' OR status = ?2)
         ORDER BY id DESC LIMIT 80",
    ) {
        if let Ok(rows) = stmt.query_map(params![qry.video_id.trim(), qry.status.trim()], |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?,
                "videoId": r.get::<_, String>(1)?,
                "youtubeId": r.get::<_, String>(2)?,
                "videoTitle": r.get::<_, String>(3)?,
                "speaker": r.get::<_, String>(4)?,
                "timestampSec": r.get::<_, i64>(5)?,
                "askerName": r.get::<_, String>(6)?,
                "questionUr": r.get::<_, String>(7)?,
                "answerUr": r.get::<_, String>(8)?,
                "answeredByName": r.get::<_, String>(9)?,
                "status": r.get::<_, String>(10)?,
                "createdAt": r.get::<_, String>(11)?,
                "answeredAt": r.get::<_, Option<String>>(12)?
            }))
        }) {
            items.extend(rows.flatten());
        }
    }
    Json(json!({ "ok": true, "items": items })).into_response()
}

pub async fn api_create_istifta(
    State(state): State<AppState>,
    Json(req): Json<CreateIstiftaReq>,
) -> Response {
    if req.question_ur.trim().chars().count() < 5 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "QUESTION_TOO_SHORT",
            "براہِ کرم اپنا علمی سوال واضح طور پر تحریر کریں۔",
        );
    }
    let asker = if req.asker_name.trim().is_empty() {
        "سائل"
    } else {
        req.asker_name.trim()
    };
    let now = Utc::now().to_rfc3339();
    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let _ = conn.execute(
        "INSERT INTO timestamped_istifta
         (video_id, youtube_id, video_title, speaker, timestamp_sec, asker_name, question_ur, status, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'open', ?8)",
        params![
            req.video_id.trim(),
            req.youtube_id.trim(),
            req.video_title.trim(),
            req.speaker.trim(),
            req.timestamp_sec.max(0),
            asker,
            req.question_ur.trim(),
            now
        ],
    );
    let qid = conn.last_insert_rowid();
    let _ = push_notification(
        &conn,
        None,
        "media_admin",
        &format!("ISTIFTA-{qid}"),
        "new_timestamped_istifta",
        &format!("نیا علمی سوال (درس: {})", req.video_title.trim()),
        "جواب مطلوب",
        req.question_ur.trim(),
        "",
        None,
    );

    (
        StatusCode::CREATED,
        Json(json!({
            "ok": true,
            "id": qid,
            "message": "آپ کا وقت کے ساتھ منسلک علمی سوال درج ہو گیا؛ مجاز عالم یا میڈیا ایڈمن کا جواب یہیں شائع ہو گا۔"
        })),
    )
        .into_response()
}

#[derive(Debug, Deserialize)]
pub struct AnswerIstiftaReq {
    pub answer_ur: String,
}

pub async fn api_answer_istifta(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(istifta_id): AxumPath<i64>,
    Json(req): Json<AnswerIstiftaReq>,
) -> Response {
    let (user, _) = match require_user(&state, &headers) {
        Ok(u) => u,
        Err(r) => return r,
    };
    if user.role != "media_admin" && user.verification_status != "verified" {
        return json_err(
            StatusCode::FORBIDDEN,
            "VERIFIED_SCHOLAR_REQUIRED",
            "صرف تصدیق شدہ عالمِ دین یا میڈیا ایڈمن ہی علمی سوال کا مستند جواب شائع کر سکتے ہیں۔",
        );
    }
    if req.answer_ur.trim().is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "EMPTY_ANSWER", "جواب خالی نہیں ہو سکتا۔");
    }
    let now = Utc::now().to_rfc3339();
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let _ = conn.execute(
        "UPDATE timestamped_istifta SET
            answer_ur = ?1,
            answered_by_name = ?2,
            answered_by_role = ?3,
            status = 'answered',
            answered_at = ?4
         WHERE id = ?5",
        params![
            req.answer_ur.trim(),
            user.display_name_ur,
            user.role,
            now,
            istifta_id
        ],
    );
    Json(json!({
        "ok": true,
        "id": istifta_id,
        "answeredBy": user.display_name_ur,
        "message": "علمی جواب حوالہ کے ساتھ محفوظ اور شائع کر دیا گیا۔"
    }))
    .into_response()
}

pub async fn api_list_community(State(state): State<AppState>) -> Response {
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let mut posts = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT id, post_type, title, body, poll_options_json, author_name, is_pinned, created_at
         FROM community_posts ORDER BY is_pinned DESC, id DESC LIMIT 40",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            let pid: i64 = r.get(0)?;
            let opts_raw: String = r.get(4)?;
            let opts: Vec<String> = serde_json::from_str(&opts_raw).unwrap_or_default();
            Ok((
                pid,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                opts,
                r.get::<_, String>(5)?,
                r.get::<_, i64>(6)? == 1,
                r.get::<_, String>(7)?,
            ))
        }) {
            for (pid, ptype, title, body, opts, author, pinned, created_at) in rows.flatten() {
                let mut vote_counts = vec![0i64; opts.len()];
                if !opts.is_empty() {
                    if let Ok(mut vstmt) = conn.prepare(
                        "SELECT option_index, COUNT(*) FROM community_poll_votes WHERE post_id = ?1 GROUP BY option_index",
                    ) {
                        if let Ok(vrows) = vstmt.query_map(params![pid], |vr| {
                            Ok((vr.get::<_, usize>(0)?, vr.get::<_, i64>(1)?))
                        }) {
                            for (idx, cnt) in vrows.flatten() {
                                if idx < vote_counts.len() {
                                    vote_counts[idx] = cnt;
                                }
                            }
                        }
                    }
                }
                let total_votes: i64 = vote_counts.iter().sum();
                posts.push(json!({
                    "id": pid,
                    "postType": ptype,
                    "title": title,
                    "body": body,
                    "pollOptions": opts,
                    "voteCounts": vote_counts,
                    "totalVotes": total_votes,
                    "authorName": author,
                    "isPinned": pinned,
                    "createdAt": created_at
                }));
            }
        }
    }
    Json(json!({ "ok": true, "posts": posts })).into_response()
}

#[derive(Debug, Deserialize)]
pub struct CreateCommunityPostReq {
    #[serde(default)]
    pub post_type: String, // announcement | poll
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub poll_options: Vec<String>,
    #[serde(default)]
    pub is_pinned: bool,
}

pub async fn api_admin_create_community(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateCommunityPostReq>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    if req.title.trim().is_empty() || req.body.trim().is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "EMPTY_POST", "عنوان اور متن درج کریں۔");
    }
    let clean_opts: Vec<String> = req
        .poll_options
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let ptype = if req.post_type == "poll" && clean_opts.len() >= 2 {
        "poll"
    } else {
        "announcement"
    };
    let now = Utc::now().to_rfc3339();
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let _ = conn.execute(
        "INSERT INTO community_posts (post_type, title, body, poll_options_json, author_name, is_pinned, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            ptype,
            req.title.trim(),
            req.body.trim(),
            serde_json::to_string(&clean_opts).unwrap_or_else(|_| "[]".to_string()),
            admin.display_name_ur,
            req.is_pinned as i64,
            now
        ],
    );
    (
        StatusCode::CREATED,
        Json(json!({
            "ok": true,
            "id": conn.last_insert_rowid(),
            "message": "علمی اعلان / رائے شماری شائع کر دی گئی۔"
        })),
    )
        .into_response()
}

#[derive(Debug, Deserialize)]
pub struct PollVoteReq {
    pub option_index: usize,
    pub voter_fingerprint: String,
}

pub async fn api_vote_community_poll(
    State(state): State<AppState>,
    AxumPath(post_id): AxumPath<i64>,
    Json(req): Json<PollVoteReq>,
) -> Response {
    let fp = if req.voter_fingerprint.trim().is_empty() {
        random_hex(8)
    } else {
        req.voter_fingerprint.trim().to_string()
    };
    let now = Utc::now().to_rfc3339();
    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };
    let opts_json: Option<String> = conn
        .query_row(
            "SELECT poll_options_json FROM community_posts WHERE id = ?1",
            params![post_id],
            |r| r.get(0),
        )
        .optional()
        .unwrap_or(None);
    let Some(raw) = opts_json else {
        return json_err(StatusCode::NOT_FOUND, "POLL_NOT_FOUND", "رائے شماری موجود نہیں۔");
    };
    let opts: Vec<String> = serde_json::from_str(&raw).unwrap_or_default();
    if req.option_index >= opts.len() {
        return json_err(StatusCode::BAD_REQUEST, "INVALID_OPTION", "منتخب آپشن درست نہیں۔");
    }

    let _ = conn.execute(
        "INSERT INTO community_poll_votes (post_id, voter_fingerprint, option_index, created_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(post_id, voter_fingerprint) DO UPDATE SET option_index = excluded.option_index, created_at = excluded.created_at",
        params![post_id, fp, req.option_index as i64, now],
    );

    let mut vote_counts = vec![0i64; opts.len()];
    if let Ok(mut vstmt) = conn.prepare(
        "SELECT option_index, COUNT(*) FROM community_poll_votes WHERE post_id = ?1 GROUP BY option_index",
    ) {
        if let Ok(vrows) = vstmt.query_map(params![post_id], |vr| {
            Ok((vr.get::<_, usize>(0)?, vr.get::<_, i64>(1)?))
        }) {
            for (idx, cnt) in vrows.flatten() {
                if idx < vote_counts.len() {
                    vote_counts[idx] = cnt;
                }
            }
        }
    }
    let total_votes: i64 = vote_counts.iter().sum();

    Json(json!({
        "ok": true,
        "postId": post_id,
        "voteCounts": vote_counts,
        "totalVotes": total_votes,
        "message": "آپ کی رائے محفوظ کر لی گئی۔"
    }))
    .into_response()
}

// Structured Courses & Verifiable Quizzes (Strictly Official @SubaiJamiatAhleHadeesMumbai Lectures)
fn official_courses_definition() -> Vec<Value> {
    vec![
        json!({
            "courseId": "crs-tawheed-manhaj",
            "level": "درجۂ اولیٰ (بنیادی و لازمی)",
            "title": "توحیدِ باری تعالیٰ، اخلاص اور منہجِ سلف کی اساسیات",
            "instructor": "فضیلۃ الشیخ عنایت اللہ مدنی و فضیلۃ الشیخ عبد السلام سلفی حفظہما اللہ",
            "category": "عقیدہ و منہجِ سلف",
            "lessonYoutubeIds": ["YsTGuIo5Ar8", "gRgwm0yVb1I", "bwiQKuFDawk", "TP-n6GWfMyo"],
            "quiz": [
                {
                    "q": "انبیائے کرام علیہم السلام کی دعوت کا سب سے پہلا اور مرکزی نکتہ کیا تھا؟",
                    "options": ["صرف معاشی اصلاح", "توحیدِ خالص کا اثبات اور شرک سے اجتناب", "فلسفہ و منطق", "رسوم و رواج کی پابندی"],
                    "correct": 1
                },
                {
                    "q": "کسی بھی نیک عمل کی قبولیت کے لیے کون سی دو بنیادی شرائط ناگزیر ہیں؟",
                    "options": ["اخلاص للہ اور سنتِ نبوی ﷺ و فہمِ سلف کی اتباع", "کثرتِ تعداد اور شہرت", "ذاتی رائے اور قیاس", "صرف ظاہری مشقت"],
                    "correct": 0
                },
                {
                    "q": "عقیدہ و منہج کے فہم میں معیارِ حق کن حضرات کا فہم ہے؟",
                    "options": ["متاخرین متکلمین", "صحابہ کرام رضوان اللہ علیہم اور سلف صالحین", "صرف مقامی روایات", "عصری نظریات"],
                    "correct": 1
                }
            ]
        }),
        json!({
            "courseId": "crs-sunnah-sahaba",
            "level": "درجۂ ثانیہ (متوسط)",
            "title": "اصل السنۃ، شرح السنۃ اور عظمتِ صحابہ و اہلِ بیت رضوان اللہ علیہم",
            "instructor": "فضیلۃ الشیخ ڈاکٹر فاروق عبد اللہ مدنی و حافظ علیم الدین یوسف حفظہما اللہ",
            "category": "حدیث و علومِ سنت",
            "lessonYoutubeIds": ["FqiOX6Tec-g", "heU4wfvb5z8", "BrJ5J2wjYSs", "e_5K-YDc4DM"],
            "quiz": [
                {
                    "q": "اہلِ سنت والجماعت کے نزدیک صحابہ کرام اور اہلِ بیت اطہار کے بارے میں درست منہج کیا ہے؟",
                    "options": ["بعض کی تعظیم اور بعض سے بے رخی", "تمام صحابہ اور اہلِ بیت سے محبت، احترام اور بے جا غلو و تفریط سے اجتناب", "تاریخی روایات کو بلا تحقیق قبول کرنا", "صرف سیاسی زاویے سے مطالعہ"],
                    "correct": 1
                },
                {
                    "q": "«اصل السنۃ و اعتقاد الدین» کس جلیل القدر امام کے منہجی اصولوں پر مبنی ہے؟",
                    "options": ["ائمۂ حدیث (امام ابن ابی حاتم / امام احمد رحمہما اللہ)", "فلاسفۂ یونان", "متکلمینِ معتزلہ", "جدید مستشرقین"],
                    "correct": 0
                }
            ]
        }),
        json!({
            "courseId": "crs-fiqh-islah",
            "level": "درجۂ ثالثہ (عملی فقہ و تزکیہ)",
            "title": "مسائل الجاہلیہ، فقہِ اسرہ اور نبوی دعاؤں کے ذریعے تزکیۂ نفس",
            "instructor": "فضیلۃ الشیخ عنایت اللہ مدنی و ڈاکٹر عبد القیوم بستوی حفظہما اللہ",
            "category": "فقہ، عبادات و معاملات",
            "lessonYoutubeIds": ["A0CCbGWIGlk", "oIyzIKRQ0-k", "wxEUvNTpNbY", "zWemFrz2eZU"],
            "quiz": [
                {
                    "q": "شریعتِ اسلامیہ میں «مصالحِ معتبرہ» کا تعین کس بنیاد پر ہوتا ہے؟",
                    "options": ["نصوصِ کتاب و سنت اور مقاصدِ شریعت کے تابع رہ کر", "محض نفسانی خواہشات سے", "مغربی قوانین کی تقلید سے", "رسم و رواج سے"],
                    "correct": 0
                },
                {
                    "q": "ہم و حزن اور آفات سے حفاظت کا سب سے مضبوط نبوی ذریعہ کیا ہے؟",
                    "options": ["مسنون اذکار، دعائے نبوی ﷺ اور توکل علی اللہ", "تعویذ گنڈے اور غیر شرعی ٹوٹکے", "مایوسی اور ترکِ عمل", "نجومیوں سے رجوع"],
                    "correct": 0
                }
            ]
        }),
        json!({
            "courseId": "crs-dawah-ai-era",
            "level": "درجۂ رابعہ (دعوت و عصری مسائل)",
            "title": "دورِ جدید (AI)، تربیتِ علماء اور تعمیری دعوتی ذمہ داریاں",
            "instructor": "فضیلۃ الشیخ ابو زید ضمیر، شیخ ظفر الحسن مدنی و ڈاکٹر اجمل منظور مدنی حفظہم اللہ",
            "category": "تربیتِ اولاد و نوجوانان",
            "lessonYoutubeIds": ["nJaujWeiQGs", "OE_LoaI9up4", "HRPcJoXHHPI", "XVjWKET1J9A"],
            "quiz": [
                {
                    "q": "مصنوعی ذہانت (AI) اور جدید ذرائع سے دینی استفادے کا بنیادی شرعی اصول کیا ہے؟",
                    "options": ["ہر جواب کو بلا تحقیق وحی سمجھنا", "اصل مستند مصادر اور اہلِ علم کی تصدیق و مراجعہ کو لازمی رکھنا", "جدید ٹیکنالوجی کو مطلقاً حرام قرار دینا", "حوالہ جات کی جانچ چھوڑ دینا"],
                    "correct": 1
                },
                {
                    "q": "دعوتِ دین میں تعمیری اور مثبت کام کی علامت کیا ہے؟",
                    "options": ["کتاب و سنت کی بنیاد پر حکمت، اخلاص اور منظم علمی تربیت", "لا یعنی جدال اور ذاتیات", "سطحی نعرے بازی", "علمی مصادر سے دوری"],
                    "correct": 0
                }
            ]
        })
    ]
}

pub async fn api_list_courses(State(state): State<AppState>) -> Response {
    let courses = official_courses_definition();
    let total_passed = if let Ok(conn) = open_db(&state.db_path) {
        conn.query_row(
            "SELECT COUNT(*) FROM course_quiz_attempts WHERE passed = 1",
            [],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
    } else {
        0
    };
    Json(json!({
        "ok": true,
        "channelId": OFFICIAL_CHANNEL_ID,
        "totalCertificatesIssued": total_passed,
        "courses": courses
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
pub struct SubmitQuizReq {
    #[serde(default)]
    pub learner_name: String,
    pub answers: Vec<usize>,
}

pub async fn api_submit_course_quiz(
    State(state): State<AppState>,
    AxumPath(course_id): AxumPath<String>,
    Json(req): Json<SubmitQuizReq>,
) -> Response {
    let courses = official_courses_definition();
    let Some(course) = courses
        .into_iter()
        .find(|c| c.get("courseId").and_then(|x| x.as_str()) == Some(course_id.trim()))
    else {
        return json_err(StatusCode::NOT_FOUND, "COURSE_NOT_FOUND", "منتخب تعلیمی مسار موجود نہیں۔");
    };

    let quiz = course["quiz"].as_array().cloned().unwrap_or_default();
    let total = quiz.len();
    let mut score = 0usize;
    for (idx, q) in quiz.iter().enumerate() {
        let corr = q.get("correct").and_then(|x| x.as_u64()).unwrap_or(99) as usize;
        if req.answers.get(idx).copied() == Some(corr) {
            score += 1;
        }
    }
    let passed = total > 0 && (score * 100 / total) >= 65;
    let cert_code = if passed {
        format!("SJ-CERT-2026-{}", random_hex(3).to_uppercase())
    } else {
        String::new()
    };
    let learner = if req.learner_name.trim().is_empty() {
        "طالبِ علم"
    } else {
        req.learner_name.trim()
    };

    let _guard = state.write_lock.lock().unwrap();
    if let Ok(conn) = open_db(&state.db_path) {
        let _ = conn.execute(
            "INSERT INTO course_quiz_attempts (course_id, learner_name, score, total_questions, passed, certificate_code, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                course_id.trim(),
                learner,
                score as i64,
                total as i64,
                passed as i64,
                cert_code,
                Utc::now().to_rfc3339()
            ],
        );
    }

    Json(json!({
        "ok": true,
        "courseId": course_id.trim(),
        "learnerName": learner,
        "score": score,
        "totalQuestions": total,
        "passed": passed,
        "certificateCode": cert_code,
        "message": if passed {
            format!("ماشاء اللہ! آپ نے {total} میں سے {score} درست جوابات دے کر امتحان کامیابی سے مکمل کیا۔ تصدیقی سند کوڈ: {cert_code}")
        } else {
            format!("آپ کے {total} میں سے {score} جوابات درست ہیں۔ کامیابی کے لیے دروس کا مراجعہ کر کے دوبارہ کوشش کریں۔")
        }
    }))
    .into_response()
}

// ============================================================================
// 4. MANHAJ 4-POINT GOVERNANCE CHECKLIST & FULL ADMIN JSON BACKUP EXPORT
// ============================================================================

#[derive(Debug, Deserialize)]
pub struct ManhajAuditReq {
    pub aqeedah_verified: bool,
    pub takhrij_verified: bool,
    pub no_music_verified: bool,
    pub rights_verified: bool,
    #[serde(default)]
    pub notes: String,
}

pub async fn api_get_manhaj_audit(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
) -> Response {
    let _admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let conn = open_db(&state.db_path).unwrap();
    let audit = conn
        .query_row(
            "SELECT aqeedah_verified, takhrij_verified, no_music_verified, rights_verified, notes, audited_by_name, audited_at
             FROM submission_manhaj_audits WHERE submission_id = ?1",
            params![sub_id.trim()],
            |r| {
                Ok(json!({
                    "aqeedahVerified": r.get::<_, i64>(0)? == 1,
                    "takhrijVerified": r.get::<_, i64>(1)? == 1,
                    "noMusicVerified": r.get::<_, i64>(2)? == 1,
                    "rightsVerified": r.get::<_, i64>(3)? == 1,
                    "notes": r.get::<_, String>(4)?,
                    "auditedByName": r.get::<_, String>(5)?,
                    "auditedAt": r.get::<_, String>(6)?
                }))
            },
        )
        .optional()
        .unwrap_or(None);
    Json(json!({ "ok": true, "submissionId": sub_id, "audit": audit })).into_response()
}

pub async fn api_save_manhaj_audit(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(sub_id): AxumPath<String>,
    Json(req): Json<ManhajAuditReq>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let now = Utc::now().to_rfc3339();
    let _guard = state.write_lock.lock().unwrap();
    let conn = open_db(&state.db_path).unwrap();
    let _ = conn.execute(
        "INSERT INTO submission_manhaj_audits
         (submission_id, aqeedah_verified, takhrij_verified, no_music_verified, rights_verified, notes, audited_by_user_id, audited_by_name, audited_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(submission_id) DO UPDATE SET
            aqeedah_verified = excluded.aqeedah_verified,
            takhrij_verified = excluded.takhrij_verified,
            no_music_verified = excluded.no_music_verified,
            rights_verified = excluded.rights_verified,
            notes = excluded.notes,
            audited_by_user_id = excluded.audited_by_user_id,
            audited_by_name = excluded.audited_by_name,
            audited_at = excluded.audited_at",
        params![
            sub_id.trim(),
            req.aqeedah_verified as i64,
            req.takhrij_verified as i64,
            req.no_music_verified as i64,
            req.rights_verified as i64,
            req.notes.trim(),
            admin.id,
            admin.display_name_ur,
            now
        ],
    );
    let _ = record_audit_log(
        &conn,
        sub_id.trim(),
        1,
        &admin,
        "manhaj_sharia_audit_saved",
        "",
        "audited",
        req.notes.trim(),
        &json!({
            "aqeedah": req.aqeedah_verified,
            "takhrij": req.takhrij_verified,
            "noMusic": req.no_music_verified,
            "rights": req.rights_verified
        }),
    );

    Json(json!({
        "ok": true,
        "submissionId": sub_id,
        "allPassed": req.aqeedah_verified && req.takhrij_verified && req.no_music_verified && req.rights_verified,
        "message": "۴ نکاتی شرعی و منہجی جانچ کا ریکارڈ محفوظ کر لیا گیا۔"
    }))
    .into_response()
}

pub async fn api_admin_backup_export(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let count_of = |table: &str| -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap_or(0)
    };

    let payload = json!({
        "ok": true,
        "exportedAt": Utc::now().to_rfc3339(),
        "exportedBy": admin.display_name_ur,
        "officialChannelId": OFFICIAL_CHANNEL_ID,
        "tableCounts": {
            "users": count_of("users"),
            "scholarProfiles": count_of("scholar_profiles"),
            "submissions": count_of("submissions"),
            "submissionVersions": count_of("submission_versions"),
            "publicGalleryItems": count_of("public_gallery_items"),
            "catalogAuthorizedAudio": count_of("catalog_authorized_audio"),
            "transcriptSegmentsFts": count_of("transcript_segments_fts"),
            "comments": count_of("comments"),
            "videoReports": count_of("video_reports"),
            "scholarlySummaries": count_of("scholarly_summaries"),
            "lessonClips": count_of("lesson_clips"),
            "fawaidWall": count_of("fawaid_wall"),
            "timestampedIstifta": count_of("timestamped_istifta"),
            "communityPosts": count_of("community_posts"),
            "courseQuizAttempts": count_of("course_quiz_attempts"),
            "auditLogs": count_of("audit_logs")
        }
    });

    let mut resp = Response::new(Body::from(
        serde_json::to_string_pretty(&payload).unwrap_or_else(|_| "{}".to_string()),
    ));
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        header::HeaderValue::from_static("application/json; charset=utf-8"),
    );
    resp.headers_mut().insert(
        header::CONTENT_DISPOSITION,
        header::HeaderValue::from_static("attachment; filename=\"jamiat-tube-governance-backup.json\""),
    );
    resp
}
