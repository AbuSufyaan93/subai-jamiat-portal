use crate::{
    db::{
        create_session_for_user, derive_password_hash, next_unique_scholar_id, open_db,
        push_notification, random_hex, record_audit_log, sha256_hex, verify_password_constant_time,
    },
    json_err,
    normalize::{is_excluded_speaker_content, matches_query_diacritic_aware},
    require_media_admin, require_user, AppState,
};
use axum::{
    extract::{Path as AxumPath, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use chrono::{Duration, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScholarProfileRecord {
    pub user_id: i64,
    pub username: String,
    pub unique_scholar_id: String,
    pub application_code: String,
    pub full_name_ur: String,
    pub full_name_en: String,
    pub father_or_kunyah: String,
    pub email: String,
    pub phone_whatsapp: String,
    pub city_state: String,
    pub country: String,
    pub jamiah_alma_mater: String,
    pub graduation_year: String,
    pub degrees_sanad: String,
    pub mashayikh_tazkiyah: String,
    pub specialization: String,
    pub institution_name: String,
    pub designation: String,
    pub channel_or_portfolio_links: String,
    pub bio_ur: String,
    pub manhaj_pledge_accepted: bool,
    pub verification_status: String,
    pub verification_status_ur: String,
    pub verification_notes: String,
    pub can_upload_video: bool,
    pub can_upload_reel: bool,
    pub can_attach_audio: bool,
    pub verified_by_name: String,
    pub verified_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

pub fn verification_status_to_ur(st: &str) -> &'static str {
    match st {
        "verified" => "تصدیق شدہ و مجاز",
        "pending_verification" => "زیرِ تصدیق (انتظامی مراجعہ باقی)",
        "revision_requested" => "مزید وضاحت / تصحیح مطلوب",
        "rejected" => "غیر منظور شدہ",
        "suspended" => "معطل شدہ",
        _ => "زیرِ تصدیق",
    }
}

#[derive(Debug, Deserialize)]
pub struct ScholarRegisterReq {
    pub full_name_ur: String,
    #[serde(default)]
    pub full_name_en: String,
    #[serde(default)]
    pub father_or_kunyah: String,
    pub username: String,
    pub password: String,
    pub email: String,
    pub phone_whatsapp: String,
    #[serde(default)]
    pub city_state: String,
    #[serde(default)]
    pub country: String,
    pub jamiah_alma_mater: String,
    #[serde(default)]
    pub graduation_year: String,
    pub degrees_sanad: String,
    pub mashayikh_tazkiyah: String,
    pub specialization: String,
    pub institution_name: String,
    pub designation: String,
    #[serde(default)]
    pub channel_or_portfolio_links: String,
    #[serde(default)]
    pub bio_ur: String,
    #[serde(default)]
    pub manhaj_pledge_accepted: bool,
}

pub async fn api_scholar_register(
    State(state): State<AppState>,
    Json(req): Json<ScholarRegisterReq>,
) -> Response {
    let full_name_ur = req.full_name_ur.trim();
    let uname: String = req
        .username
        .trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-' || *c == '.')
        .collect();
    let email = req.email.trim().to_lowercase();
    let phone: String = req
        .phone_whatsapp
        .trim()
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '+')
        .collect();

    if full_name_ur.chars().count() < 3 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INVALID_NAME",
            "براہِ کرم اپنا مکمل علمی و شخصی نام اردو میں درج کریں۔",
        );
    }
    if uname.len() < 3 || uname.len() > 36 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INVALID_USERNAME",
            "صارف نام (Username) کم از کم ۳ انگریزی حروف یا ہندسوں پر مشتمل ہونا چاہیے۔",
        );
    }
    if req.password.chars().count() < 8 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "WEAK_PASSWORD",
            "محفوظ اکاؤنٹ کے لیے پاس ورڈ کم از کم ۸ حروف پر مشتمل ہونا ضروری ہے۔",
        );
    }
    if !email.contains('@') || !email.contains('.') {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INVALID_EMAIL",
            "براہِ کرم درست ای میل ایڈریس درج کریں۔",
        );
    }
    if phone.len() < 8 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INVALID_PHONE",
            "براہِ کرم درست موبائل / واٹس ایپ نمبر درج کریں۔",
        );
    }
    if req.jamiah_alma_mater.trim().is_empty()
        || req.degrees_sanad.trim().is_empty()
        || req.mashayikh_tazkiyah.trim().is_empty()
        || req.specialization.trim().is_empty()
        || req.institution_name.trim().is_empty()
        || req.designation.trim().is_empty()
    {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INCOMPLETE_CREDENTIALS",
            "جامعہ/فراغت، اسناد، مشائخ کا تزکیہ، علمی تخصص، موجودہ ادارہ اور منصب کی مکمل تفصیل درج کرنا لازمی ہے۔",
        );
    }
    if !req.manhaj_pledge_accepted {
        return json_err(
            StatusCode::BAD_REQUEST,
            "PLEDGE_REQUIRED",
            "کتاب و سنت، منہجِ سلف صالحین اور صوبائی جمعیت اہل حدیث ممبئی کے نشریاتی ضوابط کا اقرار لازمی ہے۔",
        );
    }
    if is_excluded_speaker_content(&format!(
        "{} {} {} {}",
        full_name_ur, req.full_name_en, req.bio_ur, req.mashayikh_tazkiyah
    )) {
        return json_err(
            StatusCode::FORBIDDEN,
            "MANHAJ_EXCLUDED",
            "ادارتی و منہجی ضوابط کے تحت یہ اندراج قابلِ قبول نہیں ہے۔",
        );
    }

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let dup_check: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM users WHERE LOWER(username) = ?1 OR (email != '' AND LOWER(email) = ?2) OR (phone_whatsapp != '' AND phone_whatsapp = ?3)",
            params![uname, email, phone],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if dup_check > 0 {
        return json_err(
            StatusCode::CONFLICT,
            "ACCOUNT_ALREADY_EXISTS",
            "یہ صارف نام، ای میل یا موبائل نمبر پہلے سے رجسٹرڈ ہے۔ براہِ کرم «لاگ اِن» یا «پاس ورڈ کی بازیابی» استعمال کریں۔",
        );
    }

    let now = Utc::now().to_rfc3339();
    let salt = random_hex(16);
    let hash = derive_password_hash(&req.password, &salt);
    let app_code = format!(
        "APP-ULAMA-2026-{}",
        &random_hex(3).to_uppercase()
    );

    if let Err(e) = conn.execute(
        "INSERT INTO users (
            username, unique_scholar_id, display_name_ur, scholar_canonical_name, role,
            verification_status, can_upload_video, can_upload_reel, can_attach_audio,
            email, phone_whatsapp, institution_name, designation,
            password_salt, password_hash, is_active, created_at
         ) VALUES (?1, '', ?2, ?3, 'scholar', 'pending_verification', 0, 0, 0, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10)",
        params![
            uname,
            full_name_ur,
            full_name_ur,
            email,
            phone,
            req.institution_name.trim(),
            req.designation.trim(),
            salt,
            hash,
            now
        ],
    ) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string());
    }
    let user_id = conn.last_insert_rowid();

    let country = if req.country.trim().is_empty() {
        "ہندوستان"
    } else {
        req.country.trim()
    };

    if let Err(e) = conn.execute(
        "INSERT INTO scholar_profiles (
            user_id, application_code, full_name_ur, full_name_en, father_or_kunyah,
            email, phone_whatsapp, city_state, country, jamiah_alma_mater, graduation_year,
            degrees_sanad, mashayikh_tazkiyah, specialization, institution_name, designation,
            channel_or_portfolio_links, bio_ur, manhaj_pledge_accepted, verification_status,
            verification_notes, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, 1, 'pending_verification', '', ?19, ?20)",
        params![
            user_id,
            app_code,
            full_name_ur,
            req.full_name_en.trim(),
            req.father_or_kunyah.trim(),
            email,
            phone,
            req.city_state.trim(),
            country,
            req.jamiah_alma_mater.trim(),
            req.graduation_year.trim(),
            req.degrees_sanad.trim(),
            req.mashayikh_tazkiyah.trim(),
            req.specialization.trim(),
            req.institution_name.trim(),
            req.designation.trim(),
            req.channel_or_portfolio_links.trim(),
            req.bio_ur.trim(),
            now,
            now
        ],
    ) {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string());
    }

    // Notify Media Admin immediately + send confirmation notification to Scholar
    let _ = push_notification(
        &conn,
        None,
        "media_admin",
        &app_code,
        "scholar_registration_submitted",
        &format!("نئی عالم رجسٹریشن درخواست: {full_name_ur}"),
        "زیرِ تصدیق",
        &format!(
            "درخواست کوڈ {app_code} — {full_name_ur} ({}, {}) نے جمعیت ٹیوب اپلوڈ اسٹوڈیو کے لیے رجسٹریشن جمع کی ہے۔ اسناد و تزکیہ کی تصدیق کر کے منفرد آئی ڈی جاری کریں۔",
            req.jamiah_alma_mater.trim(),
            req.institution_name.trim()
        ),
        "",
        Some(&format!("sch_reg_admin_{app_code}")),
    );

    let _ = push_notification(
        &conn,
        Some(user_id),
        "scholar",
        &app_code,
        "scholar_registration_received",
        "آپ کی عالم رجسٹریشن درخواست موصول ہو گئی",
        "زیرِ تصدیق",
        &format!(
            "درخواست نمبر {app_code}: مجاز انتظامیہ کی تصدیق و منظوری مکمل ہوتے ہی آپ کو منفرد صارف آئی ڈی (SJ-ULAMA-2026-XXXX) جاری کر دی جائے گی اور اپلوڈ اسٹوڈیو فعال ہو جائے گا۔"
        ),
        "",
        Some(&format!("sch_reg_user_{app_code}")),
    );

    let raw_token = create_session_for_user(&conn, user_id).unwrap_or_default();
    let user_obj = crate::db::AuthUser {
        id: user_id,
        username: uname,
        unique_scholar_id: String::new(),
        display_name_ur: full_name_ur.to_string(),
        scholar_canonical_name: full_name_ur.to_string(),
        role: "scholar".to_string(),
        verification_status: "pending_verification".to_string(),
        can_upload_video: false,
        can_upload_reel: false,
        can_attach_audio: false,
        email,
        phone_whatsapp: phone,
        institution_name: req.institution_name.trim().to_string(),
        designation: req.designation.trim().to_string(),
    };

    let _ = record_audit_log(
        &conn,
        &app_code,
        1,
        &user_obj,
        "scholar_registration_submitted",
        "",
        "pending_verification",
        "عالم کی جانب سے جامع رجسٹریشن فارم جمع کیا گیا",
        &json!({
            "applicationCode": app_code,
            "jamiah": req.jamiah_alma_mater.trim(),
            "institution": req.institution_name.trim()
        }),
    );

    let cookie = format!(
        "jt_session={raw_token}; HttpOnly; Path=/; Max-Age=604800; SameSite=Lax"
    );
    let mut resp = (
        StatusCode::CREATED,
        Json(json!({
            "ok": true,
            "status": "pending_verification",
            "applicationCode": app_code,
            "user": user_obj,
            "token": raw_token,
            "message": "آپ کی رجسٹریشن درخواست کامیابی سے جمع ہو گئی ہے۔ مجاز میڈیا ایڈمن کی تصدیق و منظوری کے بعد آپ کو منفرد صارف آئی ڈی جاری کی جائے گی اور اپلوڈ اسٹوڈیو فعال ہو جائے گا۔"
        })),
    )
        .into_response();
    if let Ok(hv) = header::HeaderValue::from_str(&cookie) {
        resp.headers_mut().insert(header::SET_COOKIE, hv);
    }
    resp
}

fn load_scholar_profile_by_user_id(
    conn: &rusqlite::Connection,
    user_id: i64,
) -> rusqlite::Result<Option<ScholarProfileRecord>> {
    let row = conn
        .query_row(
            "SELECT
                u.id, u.username, u.unique_scholar_id, u.display_name_ur, u.verification_status,
                u.can_upload_video, u.can_upload_reel, u.can_attach_audio,
                u.email, u.phone_whatsapp, u.institution_name, u.designation, u.created_at,
                COALESCE(sp.application_code, 'INST-VERIFIED-' || u.id),
                COALESCE(sp.full_name_ur, u.display_name_ur),
                COALESCE(sp.full_name_en, ''),
                COALESCE(sp.father_or_kunyah, ''),
                COALESCE(sp.city_state, 'ممبئی، مہاراشٹر'),
                COALESCE(sp.country, 'ہندوستان'),
                COALESCE(sp.jamiah_alma_mater, 'مستند سلفی جامعہ / مجلسِ علمی'),
                COALESCE(sp.graduation_year, ''),
                COALESCE(sp.degrees_sanad, 'تصدیق شدہ عالمِ دین'),
                COALESCE(sp.mashayikh_tazkiyah, 'مجلسِ علمی صوبائی جمعیت اہل حدیث ممبئی'),
                COALESCE(sp.specialization, 'کتاب و سنت، عقیدہ و منہجِ سلف'),
                COALESCE(sp.channel_or_portfolio_links, ''),
                COALESCE(sp.bio_ur, ''),
                COALESCE(sp.manhaj_pledge_accepted, 1),
                COALESCE(sp.verification_notes, ''),
                COALESCE(sp.verified_by_name, 'شعبۂ میڈیا ایڈمن'),
                sp.verified_at,
                COALESCE(sp.updated_at, u.created_at)
             FROM users u
             LEFT JOIN scholar_profiles sp ON sp.user_id = u.id
             WHERE u.id = ?1",
            params![user_id],
            |r| {
                let vst: String = r.get(4)?;
                Ok(ScholarProfileRecord {
                    user_id: r.get(0)?,
                    username: r.get(1)?,
                    unique_scholar_id: r.get(2)?,
                    application_code: r.get(13)?,
                    full_name_ur: r.get(14)?,
                    full_name_en: r.get(15)?,
                    father_or_kunyah: r.get(16)?,
                    email: r.get(8)?,
                    phone_whatsapp: r.get(9)?,
                    city_state: r.get(17)?,
                    country: r.get(18)?,
                    jamiah_alma_mater: r.get(19)?,
                    graduation_year: r.get(20)?,
                    degrees_sanad: r.get(21)?,
                    mashayikh_tazkiyah: r.get(22)?,
                    specialization: r.get(23)?,
                    institution_name: r.get(10)?,
                    designation: r.get(11)?,
                    channel_or_portfolio_links: r.get(24)?,
                    bio_ur: r.get(25)?,
                    manhaj_pledge_accepted: r.get::<_, i64>(26)? == 1,
                    verification_status_ur: verification_status_to_ur(&vst).to_string(),
                    verification_status: vst,
                    verification_notes: r.get(27)?,
                    can_upload_video: r.get::<_, i64>(5)? == 1,
                    can_upload_reel: r.get::<_, i64>(6)? == 1,
                    can_attach_audio: r.get::<_, i64>(7)? == 1,
                    verified_by_name: r.get(28)?,
                    verified_at: r.get(29)?,
                    created_at: r.get(12)?,
                    updated_at: r.get(30)?,
                })
            },
        )
        .optional()?;
    Ok(row)
}

pub async fn api_get_scholar_profile(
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
    let profile = load_scholar_profile_by_user_id(&conn, user.id)
        .ok()
        .flatten();

    let total_subs: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM submissions WHERE scholar_user_id = ?1",
            params![user.id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let published_subs: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM submissions WHERE scholar_user_id = ?1 AND status = 'published'",
            params![user.id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let under_review_subs: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM submissions WHERE scholar_user_id = ?1 AND status = 'under_review'",
            params![user.id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let rejected_subs: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM submissions WHERE scholar_user_id = ?1 AND status = 'rejected'",
            params![user.id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    Json(json!({
        "ok": true,
        "user": user,
        "profile": profile,
        "stats": {
            "totalSubmissions": total_subs,
            "publishedSubmissions": published_subs,
            "underReviewSubmissions": under_review_subs,
            "rejectedSubmissions": rejected_subs
        }
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
pub struct UpdateScholarProfileReq {
    #[serde(default)]
    pub full_name_ur: Option<String>,
    #[serde(default)]
    pub full_name_en: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub phone_whatsapp: Option<String>,
    #[serde(default)]
    pub city_state: Option<String>,
    #[serde(default)]
    pub jamiah_alma_mater: Option<String>,
    #[serde(default)]
    pub graduation_year: Option<String>,
    #[serde(default)]
    pub degrees_sanad: Option<String>,
    #[serde(default)]
    pub mashayikh_tazkiyah: Option<String>,
    #[serde(default)]
    pub specialization: Option<String>,
    #[serde(default)]
    pub institution_name: Option<String>,
    #[serde(default)]
    pub designation: Option<String>,
    #[serde(default)]
    pub bio_ur: Option<String>,
    #[serde(default)]
    pub resubmit_for_verification: bool,
    #[serde(default)]
    pub current_password: Option<String>,
    #[serde(default)]
    pub new_password: Option<String>,
}

pub async fn api_update_scholar_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<UpdateScholarProfileReq>,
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

    // Optional password change
    if let Some(new_pw) = req.new_password.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        if new_pw.chars().count() < 8 {
            return json_err(
                StatusCode::BAD_REQUEST,
                "WEAK_PASSWORD",
                "نیا پاس ورڈ کم از کم ۸ حروف پر مشتمل ہونا ضروری ہے۔",
            );
        }
        let cur_pw = req.current_password.as_deref().unwrap_or("");
        let (salt, hash): (String, String) = conn
            .query_row(
                "SELECT password_salt, password_hash FROM users WHERE id = ?1",
                params![user.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or_default();
        if !verify_password_constant_time(cur_pw, &salt, &hash) {
            return json_err(
                StatusCode::BAD_REQUEST,
                "WRONG_CURRENT_PASSWORD",
                "موجودہ پاس ورڈ درست نہیں ہے۔",
            );
        }
        let nsalt = random_hex(16);
        let nhash = derive_password_hash(new_pw, &nsalt);
        let _ = conn.execute(
            "UPDATE users SET password_salt = ?1, password_hash = ?2 WHERE id = ?3",
            params![nsalt, nhash, user.id],
        );
    }

    let Some(existing) = load_scholar_profile_by_user_id(&conn, user.id).ok().flatten() else {
        return json_err(StatusCode::NOT_FOUND, "PROFILE_NOT_FOUND", "پروفائل موجود نہیں۔");
    };

    let next_name = req
        .full_name_ur
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&existing.full_name_ur)
        .to_string();
    let next_email = req
        .email
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| existing.email.clone());
    let next_phone = req
        .phone_whatsapp
        .as_deref()
        .map(|s| s.chars().filter(|c| c.is_ascii_digit() || *c == '+').collect::<String>())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| existing.phone_whatsapp.clone());
    let next_inst = req
        .institution_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&existing.institution_name)
        .to_string();
    let next_desig = req
        .designation
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&existing.designation)
        .to_string();

    let next_status = if req.resubmit_for_verification
        && (existing.verification_status == "revision_requested"
            || existing.verification_status == "rejected")
    {
        "pending_verification".to_string()
    } else {
        existing.verification_status.clone()
    };

    let now = Utc::now().to_rfc3339();
    let _ = conn.execute(
        "UPDATE users SET
            display_name_ur = ?1,
            scholar_canonical_name = ?1,
            email = ?2,
            phone_whatsapp = ?3,
            institution_name = ?4,
            designation = ?5,
            verification_status = ?6
         WHERE id = ?7",
        params![next_name, next_email, next_phone, next_inst, next_desig, next_status, user.id],
    );

    let _ = conn.execute(
        "INSERT INTO scholar_profiles (
            user_id, application_code, full_name_ur, full_name_en, father_or_kunyah,
            email, phone_whatsapp, city_state, country, jamiah_alma_mater, graduation_year,
            degrees_sanad, mashayikh_tazkiyah, specialization, institution_name, designation,
            channel_or_portfolio_links, bio_ur, manhaj_pledge_accepted, verification_status,
            verification_notes, verified_by_name, verified_at, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, 1, ?19, ?20, ?21, ?22, ?23, ?24)
         ON CONFLICT(user_id) DO UPDATE SET
            full_name_ur = excluded.full_name_ur,
            full_name_en = excluded.full_name_en,
            email = excluded.email,
            phone_whatsapp = excluded.phone_whatsapp,
            city_state = excluded.city_state,
            jamiah_alma_mater = excluded.jamiah_alma_mater,
            graduation_year = excluded.graduation_year,
            degrees_sanad = excluded.degrees_sanad,
            mashayikh_tazkiyah = excluded.mashayikh_tazkiyah,
            specialization = excluded.specialization,
            institution_name = excluded.institution_name,
            designation = excluded.designation,
            bio_ur = excluded.bio_ur,
            verification_status = excluded.verification_status,
            updated_at = excluded.updated_at",
        params![
            user.id,
            existing.application_code,
            next_name,
            req.full_name_en.as_deref().unwrap_or(&existing.full_name_en).trim(),
            existing.father_or_kunyah,
            next_email,
            next_phone,
            req.city_state.as_deref().unwrap_or(&existing.city_state).trim(),
            existing.country,
            req.jamiah_alma_mater.as_deref().unwrap_or(&existing.jamiah_alma_mater).trim(),
            req.graduation_year.as_deref().unwrap_or(&existing.graduation_year).trim(),
            req.degrees_sanad.as_deref().unwrap_or(&existing.degrees_sanad).trim(),
            req.mashayikh_tazkiyah.as_deref().unwrap_or(&existing.mashayikh_tazkiyah).trim(),
            req.specialization.as_deref().unwrap_or(&existing.specialization).trim(),
            next_inst,
            next_desig,
            existing.channel_or_portfolio_links,
            req.bio_ur.as_deref().unwrap_or(&existing.bio_ur).trim(),
            next_status,
            existing.verification_notes,
            existing.verified_by_name,
            existing.verified_at,
            existing.created_at,
            now
        ],
    );

    if req.resubmit_for_verification && next_status == "pending_verification" {
        let _ = push_notification(
            &conn,
            None,
            "media_admin",
            &existing.application_code,
            "scholar_registration_resubmitted",
            &format!("عالم رجسٹریشن میں تصحیح و دوبارہ ارسال: {next_name}"),
            "زیرِ تصدیق",
            &format!("درخواست کوڈ {} کو مطلوبہ معلومات کے ساتھ دوبارہ تصدیق کے لیے بھیجا گیا ہے۔", existing.application_code),
            "",
            None,
        );
    }

    let updated = load_scholar_profile_by_user_id(&conn, user.id).ok().flatten();
    Json(json!({
        "ok": true,
        "profile": updated,
        "message": "پروفائل اور اکاؤنٹ کی معلومات کامیابی کے ساتھ محفوظ کر لی گئیں۔"
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
pub struct PasswordRecoveryRequestReq {
    pub identifier: String,
    pub phone_or_email_verify: String,
}

pub async fn api_password_recovery_request(
    State(state): State<AppState>,
    Json(req): Json<PasswordRecoveryRequestReq>,
) -> Response {
    let ident_low = req.identifier.trim().to_lowercase();
    let verify_raw = req.phone_or_email_verify.trim();
    let verify_low = verify_raw.to_lowercase();
    let verify_phone: String = verify_raw
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '+')
        .collect();

    if ident_low.is_empty() || verify_raw.is_empty() {
        return json_err(
            StatusCode::BAD_REQUEST,
            "MISSING_FIELDS",
            "براہِ کرم اپنی منفرد عالم آئی ڈی / صارف نام اور رجسٹرڈ موبائل نمبر یا ای میل درج کریں۔",
        );
    }

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let row: Option<(i64, String, String, String)> = conn
        .query_row(
            "SELECT id, display_name_ur, email, phone_whatsapp
             FROM users
             WHERE is_active = 1
               AND (LOWER(username) = ?1 OR (unique_scholar_id != '' AND LOWER(unique_scholar_id) = ?1) OR (email != '' AND LOWER(email) = ?1))
             LIMIT 1",
            params![ident_low],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .unwrap_or(None);

    let Some((uid, disp_name, db_email, db_phone)) = row else {
        return json_err(
            StatusCode::NOT_FOUND,
            "ACCOUNT_NOT_FOUND",
            "اس شناخت کے ساتھ کوئی فعال اکاؤنٹ نہیں ملا۔",
        );
    };

    let email_matches = !db_email.is_empty() && db_email.to_lowercase() == verify_low;
    let phone_matches =
        !db_phone.is_empty() && !verify_phone.is_empty() && db_phone == verify_phone;

    let req_code = format!("RST-{}", random_hex(4).to_uppercase());
    let now = Utc::now();
    let exp = (now + Duration::minutes(20)).to_rfc3339();

    if email_matches || phone_matches {
        let reset_code = format!("JTR-{}", random_hex(4).to_uppercase());
        let tok_hash = sha256_hex(reset_code.as_bytes());
        let _ = conn.execute(
            "INSERT INTO password_reset_requests
             (user_id, request_code, contact_identifier, verification_detail, reset_token_hash, status, expires_at, created_at)
             VALUES (?1, ?2, ?3, 'verified_contact_match', ?4, 'issued', ?5, ?6)",
            params![uid, req_code, verify_raw, tok_hash, exp, now.to_rfc3339()],
        );
        return Json(json!({
            "ok": true,
            "mode": "instant_verified_token",
            "requestCode": req_code,
            "recoveryToken": reset_code,
            "expiresInMinutes": 20,
            "message": "آپ کی رجسٹرڈ رابطہ معلومات کی تصدیق ہو گئی۔ بیس منٹ کے لیے یک بارگی بازیابی کوڈ جاری کر دیا گیا ہے؛ اب نیا پاس ورڈ مقرر کریں۔"
        }))
        .into_response();
    }

    // Contact did not match or account was admin-bootstrapped without email/phone -> queue for Media Admin issuance
    let _ = conn.execute(
        "INSERT INTO password_reset_requests
         (user_id, request_code, contact_identifier, verification_detail, reset_token_hash, status, expires_at, created_at)
         VALUES (?1, ?2, ?3, 'pending_admin_verification', '', 'pending_admin', ?4, ?5)",
        params![uid, req_code, verify_raw, exp, now.to_rfc3339()],
    );
    let _ = push_notification(
        &conn,
        None,
        "media_admin",
        &req_code,
        "password_reset_requested",
        &format!("پاس ورڈ بازیابی کی درخواست: {disp_name}"),
        "تصدیق مطلوب",
        &format!("درخواست کوڈ {req_code}: عالم {disp_name} نے پاس ورڈ بازیابی کی درخواست بھیجی ہے۔ علماء پینل سے تصدیقی بازیابی کوڈ جاری کریں۔"),
        "",
        None,
    );

    Json(json!({
        "ok": true,
        "mode": "queued_for_admin",
        "requestCode": req_code,
        "message": "آپ کی پاس ورڈ بازیابی کی درخواست (کوڈ: ".to_string() + &req_code + ") شعبۂ میڈیا ایڈمن کو بھیج دی گئی ہے۔ ایڈمن سے تصدیقی کوڈ حاصل کر کے نیا پاس ورڈ درج کریں۔"
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
pub struct PasswordRecoveryResetReq {
    pub request_code: String,
    pub recovery_token: String,
    pub new_password: String,
}

pub async fn api_password_recovery_reset(
    State(state): State<AppState>,
    Json(req): Json<PasswordRecoveryResetReq>,
) -> Response {
    if req.new_password.trim().chars().count() < 8 {
        return json_err(
            StatusCode::BAD_REQUEST,
            "WEAK_PASSWORD",
            "نیا پاس ورڈ کم از کم ۸ حروف پر مشتمل ہونا ضروری ہے۔",
        );
    }
    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let now_str = Utc::now().to_rfc3339();
    let row: Option<(i64, i64, String, String)> = conn
        .query_row(
            "SELECT id, user_id, reset_token_hash, expires_at
             FROM password_reset_requests
             WHERE UPPER(request_code) = UPPER(?1) AND status = 'issued'
             LIMIT 1",
            params![req.request_code.trim()],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .unwrap_or(None);

    let Some((req_id, uid, expected_hash, expires_at)) = row else {
        return json_err(
            StatusCode::BAD_REQUEST,
            "INVALID_RESET_REQUEST",
            "بازیابی درخواست کوڈ درست نہیں ہے یا پہلے ہی استعمال ہو چکا ہے۔",
        );
    };
    if expires_at < now_str {
        let _ = conn.execute(
            "UPDATE password_reset_requests SET status = 'expired' WHERE id = ?1",
            params![req_id],
        );
        return json_err(
            StatusCode::BAD_REQUEST,
            "TOKEN_EXPIRED",
            "بازیابی کوڈ کی مدت ختم ہو چکی ہے؛ براہِ کرم نیا کوڈ حاصل کریں۔",
        );
    }

    let provided_hash = sha256_hex(req.recovery_token.trim().as_bytes());
    if expected_hash.is_empty() || provided_hash != expected_hash {
        return json_err(
            StatusCode::UNAUTHORIZED,
            "INVALID_RECOVERY_TOKEN",
            "تصدیقی بازیابی ٹوکن درست نہیں ہے۔",
        );
    }

    let nsalt = random_hex(16);
    let nhash = derive_password_hash(req.new_password.trim(), &nsalt);
    let _ = conn.execute(
        "UPDATE users SET password_salt = ?1, password_hash = ?2 WHERE id = ?3",
        params![nsalt, nhash, uid],
    );
    let _ = conn.execute("DELETE FROM sessions WHERE user_id = ?1", params![uid]);
    let _ = conn.execute(
        "UPDATE password_reset_requests SET status = 'completed' WHERE id = ?1",
        params![req_id],
    );

    Json(json!({
        "ok": true,
        "message": "پاس ورڈ کامیابی کے ساتھ تبدیل کر دیا گیا ہے۔ اب آپ اپنے نئے پاس ورڈ سے لاگ اِن کر سکتے ہیں۔"
    }))
    .into_response()
}

#[derive(Debug, Deserialize, Default)]
pub struct AdminScholarQuery {
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub q: String,
}

pub async fn api_admin_list_scholars(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(flt): Query<AdminScholarQuery>,
) -> Response {
    let _admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let mut stmt = conn
        .prepare("SELECT id FROM users WHERE role = 'scholar' ORDER BY id DESC")
        .unwrap();
    let user_ids: Vec<i64> = stmt
        .query_map([], |r| r.get(0))
        .unwrap()
        .filter_map(Result::ok)
        .collect();

    let mut all_profiles = Vec::new();
    let mut counts = json!({
        "all": 0,
        "pending_verification": 0,
        "verified": 0,
        "revision_requested": 0,
        "rejected": 0,
        "suspended": 0
    });

    for uid in user_ids {
        let Some(p) = load_scholar_profile_by_user_id(&conn, uid).ok().flatten() else {
            continue;
        };
        if !flt.q.trim().is_empty() {
            let hay = format!(
                "{} {} {} {} {} {} {} {} {}",
                p.full_name_ur,
                p.full_name_en,
                p.unique_scholar_id,
                p.username,
                p.application_code,
                p.jamiah_alma_mater,
                p.institution_name,
                p.email,
                p.phone_whatsapp
            );
            if !matches_query_diacritic_aware(&hay, &flt.q) {
                continue;
            }
        }
        counts["all"] = json!(counts["all"].as_i64().unwrap_or(0) + 1);
        if let Some(slot) = counts.get_mut(&p.verification_status) {
            *slot = json!(slot.as_i64().unwrap_or(0) + 1);
        }
        let st_flt = flt.status.trim();
        if st_flt.is_empty() || st_flt == "all" || p.verification_status == st_flt {
            all_profiles.push(p);
        }
    }

    // Also include pending password reset requests for admin desk
    let mut rstmt = conn
        .prepare(
            "SELECT pr.request_code, pr.user_id, u.display_name_ur, u.username, u.unique_scholar_id, pr.contact_identifier, pr.status, pr.created_at
             FROM password_reset_requests pr
             JOIN users u ON u.id = pr.user_id
             WHERE pr.status IN ('pending_admin', 'issued')
             ORDER BY pr.id DESC LIMIT 30",
        )
        .unwrap();
    let reset_requests: Vec<serde_json::Value> = rstmt
        .query_map([], |r| {
            Ok(json!({
                "requestCode": r.get::<_, String>(0)?,
                "userId": r.get::<_, i64>(1)?,
                "scholarName": r.get::<_, String>(2)?,
                "username": r.get::<_, String>(3)?,
                "uniqueScholarId": r.get::<_, String>(4)?,
                "contactIdentifier": r.get::<_, String>(5)?,
                "status": r.get::<_, String>(6)?,
                "createdAt": r.get::<_, String>(7)?
            }))
        })
        .unwrap()
        .filter_map(Result::ok)
        .collect();

    Json(json!({
        "ok": true,
        "counts": counts,
        "scholars": all_profiles,
        "passwordResetRequests": reset_requests
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
pub struct AdminVerifyScholarReq {
    pub action: String, // "approve" | "request_revision" | "reject" | "suspend" | "update_permissions"
    #[serde(default)]
    pub notes: String,
    #[serde(default = "default_true")]
    pub can_upload_video: bool,
    #[serde(default = "default_true")]
    pub can_upload_reel: bool,
    #[serde(default = "default_true")]
    pub can_attach_audio: bool,
}

fn default_true() -> bool {
    true
}

pub async fn api_admin_verify_scholar(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(scholar_user_id): AxumPath<i64>,
    Json(req): Json<AdminVerifyScholarReq>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let act = req.action.trim();
    if (act == "reject" || act == "request_revision" || act == "suspend") && req.notes.trim().is_empty() {
        return json_err(
            StatusCode::BAD_REQUEST,
            "REASON_REQUIRED",
            "استرداد، وضاحت طلب کرنے یا معطلی کے لیے واضح وجہ تحریر کرنا لازمی ہے۔",
        );
    }

    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let Some(existing) = load_scholar_profile_by_user_id(&conn, scholar_user_id)
        .ok()
        .flatten()
    else {
        return json_err(StatusCode::NOT_FOUND, "SCHOLAR_NOT_FOUND", "عالم کا ریکارڈ موجود نہیں۔");
    };

    let now = Utc::now().to_rfc3339();
    let (new_status, assigned_uid, v_vid, v_reel, v_aud) = match act {
        "approve" => {
            let uid_code = if existing.unique_scholar_id.trim().is_empty() {
                next_unique_scholar_id(&conn)
            } else {
                existing.unique_scholar_id.clone()
            };
            (
                "verified",
                uid_code,
                req.can_upload_video as i64,
                req.can_upload_reel as i64,
                req.can_attach_audio as i64,
            )
        }
        "update_permissions" => (
            existing.verification_status.as_str(),
            existing.unique_scholar_id.clone(),
            req.can_upload_video as i64,
            req.can_upload_reel as i64,
            req.can_attach_audio as i64,
        ),
        "request_revision" => (
            "revision_requested",
            existing.unique_scholar_id.clone(),
            0,
            0,
            0,
        ),
        "reject" => ("rejected", existing.unique_scholar_id.clone(), 0, 0, 0),
        "suspend" => ("suspended", existing.unique_scholar_id.clone(), 0, 0, 0),
        _ => {
            return json_err(
                StatusCode::BAD_REQUEST,
                "INVALID_ACTION",
                "غیر درست کارروائی۔",
            )
        }
    };

    let _ = conn.execute(
        "UPDATE users SET
            unique_scholar_id = ?1,
            verification_status = ?2,
            can_upload_video = ?3,
            can_upload_reel = ?4,
            can_attach_audio = ?5
         WHERE id = ?6",
        params![assigned_uid, new_status, v_vid, v_reel, v_aud, scholar_user_id],
    );

    let _ = conn.execute(
        "INSERT INTO scholar_profiles (
            user_id, application_code, full_name_ur, full_name_en, father_or_kunyah,
            email, phone_whatsapp, city_state, country, jamiah_alma_mater, graduation_year,
            degrees_sanad, mashayikh_tazkiyah, specialization, institution_name, designation,
            channel_or_portfolio_links, bio_ur, manhaj_pledge_accepted, verification_status,
            verification_notes, verified_by_user_id, verified_by_name, verified_at, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, 1, ?19, ?20, ?21, ?22, ?23, ?24, ?25)
         ON CONFLICT(user_id) DO UPDATE SET
            verification_status = excluded.verification_status,
            verification_notes = excluded.verification_notes,
            verified_by_user_id = excluded.verified_by_user_id,
            verified_by_name = excluded.verified_by_name,
            verified_at = CASE WHEN excluded.verification_status = 'verified' THEN excluded.verified_at ELSE scholar_profiles.verified_at END,
            updated_at = excluded.updated_at",
        params![
            scholar_user_id,
            existing.application_code,
            existing.full_name_ur,
            existing.full_name_en,
            existing.father_or_kunyah,
            existing.email,
            existing.phone_whatsapp,
            existing.city_state,
            existing.country,
            existing.jamiah_alma_mater,
            existing.graduation_year,
            existing.degrees_sanad,
            existing.mashayikh_tazkiyah,
            existing.specialization,
            existing.institution_name,
            existing.designation,
            existing.channel_or_portfolio_links,
            existing.bio_ur,
            new_status,
            req.notes.trim(),
            admin.id,
            admin.display_name_ur,
            now,
            existing.created_at,
            now
        ],
    );

    if new_status == "suspended" {
        let _ = conn.execute("DELETE FROM sessions WHERE user_id = ?1", params![scholar_user_id]);
    }

    let (notif_title, notif_msg) = match new_status {
        "verified" => (
            format!("عالم رجسٹریشن منظور — منفرد آئی ڈی: {assigned_uid}"),
            format!(
                "مبارک ہو! آپ کا علمی و ادارتی اکاؤنٹ تصدیق کے بعد فعال کر دیا گیا ہے۔ آپ کی منفرد عالم آئی ڈی «{assigned_uid}» جاری ہو چکی ہے اور اب آپ اپلوڈ اسٹوڈیو استعمال کر سکتے ہیں۔ {}",
                req.notes.trim()
            ),
        ),
        "revision_requested" => (
            "عالم رجسٹریشن میں مزید وضاحت مطلوب".to_string(),
            format!("شعبۂ میڈیا ایڈمن کا نوٹ: {}", req.notes.trim()),
        ),
        "rejected" => (
            "عالم رجسٹریشن درخواست منظور نہیں ہوئی".to_string(),
            format!("وجہ: {}", req.notes.trim()),
        ),
        _ => (
            "اکاؤنٹ اختیارات میں تبدیلی".to_string(),
            format!("تفصیل: {}", req.notes.trim()),
        ),
    };

    let _ = push_notification(
        &conn,
        Some(scholar_user_id),
        "scholar",
        &existing.application_code,
        "scholar_verification_decision",
        &notif_title,
        verification_status_to_ur(new_status),
        &notif_msg,
        "",
        None,
    );

    let _ = record_audit_log(
        &conn,
        &existing.application_code,
        1,
        &admin,
        &format!("scholar_verify_{act}"),
        &existing.verification_status,
        new_status,
        req.notes.trim(),
        &json!({
            "scholarUserId": scholar_user_id,
            "uniqueScholarId": assigned_uid,
            "canUploadVideo": v_vid == 1,
            "canUploadReel": v_reel == 1,
            "canAttachAudio": v_aud == 1
        }),
    );

    let updated = load_scholar_profile_by_user_id(&conn, scholar_user_id)
        .ok()
        .flatten();
    Json(json!({
        "ok": true,
        "scholar": updated,
        "uniqueScholarId": assigned_uid,
        "message": format!("عالم کی حیثیت «{}» کے طور پر محفوظ کر دی گئی اور اطلاع ارسال کر دی گئی۔", verification_status_to_ur(new_status))
    }))
    .into_response()
}

pub async fn api_admin_issue_reset_token(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(scholar_user_id): AxumPath<i64>,
) -> Response {
    let admin = match require_media_admin(&state, &headers) {
        Ok(a) => a,
        Err(r) => return r,
    };
    let _guard = state.write_lock.lock().unwrap();
    let conn = match open_db(&state.db_path) {
        Ok(c) => c,
        Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", e.to_string()),
    };

    let exists: Option<String> = conn
        .query_row(
            "SELECT display_name_ur FROM users WHERE id = ?1",
            params![scholar_user_id],
            |r| r.get(0),
        )
        .optional()
        .unwrap_or(None);
    let Some(disp_name) = exists else {
        return json_err(StatusCode::NOT_FOUND, "SCHOLAR_NOT_FOUND", "عالم کا اکاؤنٹ نہیں ملا۔");
    };

    let req_code = format!("RST-{}", random_hex(4).to_uppercase());
    let reset_code = format!("JTR-{}", random_hex(4).to_uppercase());
    let tok_hash = sha256_hex(reset_code.as_bytes());
    let now = Utc::now();
    let exp = (now + Duration::minutes(30)).to_rfc3339();

    let _ = conn.execute(
        "UPDATE password_reset_requests SET status = 'expired' WHERE user_id = ?1 AND status IN ('pending_admin', 'issued')",
        params![scholar_user_id],
    );
    let _ = conn.execute(
        "INSERT INTO password_reset_requests
         (user_id, request_code, contact_identifier, verification_detail, reset_token_hash, status, expires_at, created_at)
         VALUES (?1, ?2, 'admin_issued', ?3, ?4, 'issued', ?5, ?6)",
        params![
            scholar_user_id,
            req_code,
            format!("issued_by_{}", admin.username),
            tok_hash,
            exp,
            now.to_rfc3339()
        ],
    );

    let _ = record_audit_log(
        &conn,
        &req_code,
        1,
        &admin,
        "admin_issue_password_reset_token",
        "",
        "issued",
        &format!("عالم {disp_name} کے لیے ۳۰ منٹ کا یک بارگی بازیابی کوڈ جاری کیا گیا"),
        &json!({ "scholarUserId": scholar_user_id, "requestCode": req_code }),
    );

    Json(json!({
        "ok": true,
        "scholarName": disp_name,
        "requestCode": req_code,
        "recoveryToken": reset_code,
        "expiresInMinutes": 30,
        "message": "عالم کے لیے ۳۰ منٹ کا محفوظ یک بارگی پاس ورڈ بازیابی کوڈ جاری کر دیا گیا۔"
    }))
    .into_response()
}
