use crate::normalize::{OFFICIAL_CHANNEL_HANDLE, OFFICIAL_CHANNEL_ID};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChannelOwnershipCheck {
    pub is_official_channel: bool,
    pub is_accessible_public: bool,
    pub detected_author: String,
    pub detected_channel_url: String,
    pub reason_ur: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YoutubePublishOutcome {
    pub published: bool,
    pub youtube_id: String,
    pub youtube_url: String,
    pub youtube_views: i64,
    pub privacy_status: String,
    pub error_reason_ur: String,
}

/// Checks whether a YouTube video ID belongs to the official Subai Jamiat Ahle Hadees Mumbai
/// channel (`UCa1cAEfNGnpPnaIqNa_-BJw` / `@SubaiJamiatAhleHadeesMumbai`).
///
/// Order of verification:
/// 1. Known official portal catalog (`known_official_ids`)
/// 2. Sandbox test mode (`JT_YOUTUBE_MODE=sandbox`) for deterministic automated testing without external pollution
/// 3. YouTube Data API v3 (`YOUTUBE_API_KEY` if set in server env)
/// 4. Public YouTube oEmbed endpoint (`author_url` check against `@SubaiJamiatAhleHadeesMumbai` / `UCa1cAEfNGnpPnaIqNa_-BJw`)
pub async fn verify_youtube_video_ownership(
    client: &reqwest::Client,
    youtube_id: &str,
    known_official_ids: &HashSet<String>,
) -> ChannelOwnershipCheck {
    if known_official_ids.contains(youtube_id) {
        return ChannelOwnershipCheck {
            is_official_channel: true,
            is_accessible_public: true,
            detected_author: "صوبائی جمعیت اہل حدیث ممبئی".to_string(),
            detected_channel_url: format!("https://www.youtube.com/{OFFICIAL_CHANNEL_HANDLE}"),
            reason_ur: "سرکاری چینل کی تصدیق شدہ ویڈیو".to_string(),
        };
    }

    let mode = std::env::var("JT_YOUTUBE_MODE").unwrap_or_else(|_| "production".to_string());
    if mode == "sandbox" {
        if youtube_id.starts_with("SJ_OFF_") {
            let is_deleted = youtube_id.starts_with("SJ_OFF_DEL");
            let is_priv = youtube_id.starts_with("SJ_OFF_PRV");
            return ChannelOwnershipCheck {
                is_official_channel: true,
                is_accessible_public: !is_deleted && !is_priv,
                detected_author: "Subai Jamiat Ahle Hadees Mumbai".to_string(),
                detected_channel_url: format!("https://www.youtube.com/channel/{OFFICIAL_CHANNEL_ID}"),
                reason_ur: if is_deleted {
                    "ویڈیو یوٹیوب سے حذف ہو چکی ہے".to_string()
                } else if is_priv {
                    "ویڈیو سرکاری چینل پر نجی (Private) ہے".to_string()
                } else {
                    "سرکاری چینل کی تصدیق مکمل".to_string()
                },
            };
        }
        return ChannelOwnershipCheck {
            is_official_channel: false,
            is_accessible_public: false,
            detected_author: "External / Unverified Channel".to_string(),
            detected_channel_url: String::new(),
            reason_ur: format!(
                "یہ یوٹیوب لنک سرکاری چینل «صوبائی جمعیت اہلِ حدیث ممبئی» ({OFFICIAL_CHANNEL_HANDLE} / {OFFICIAL_CHANNEL_ID}) سے تعلق نہیں رکھتا۔ دوسرے کسی چینل کا مواد شامل کرنے کی اجازت نہیں ہے۔"
            ),
        };
    }

    // Check YouTube Data API v3 if YOUTUBE_API_KEY is configured in server environment
    if let Ok(api_key) = std::env::var("YOUTUBE_API_KEY") {
        if !api_key.trim().is_empty() {
            let url = format!(
                "https://www.googleapis.com/youtube/v3/videos?part=snippet,status,statistics&id={}&key={}",
                urlencoding::encode(youtube_id),
                urlencoding::encode(api_key.trim())
            );
            if let Ok(resp) = client.get(&url).send().await {
                if resp.status().is_success() {
                    if let Ok(val) = resp.json::<serde_json::Value>().await {
                        let items = val.get("items").and_then(|x| x.as_array());
                        if let Some(arr) = items {
                            if let Some(first) = arr.first() {
                                let ch_id = first
                                    .pointer("/snippet/channelId")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("");
                                let ch_title = first
                                    .pointer("/snippet/channelTitle")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("");
                                let priv_st = first
                                    .pointer("/status/privacyStatus")
                                    .and_then(|x| x.as_str())
                                    .unwrap_or("public");
                                let is_off = ch_id == OFFICIAL_CHANNEL_ID;
                                return ChannelOwnershipCheck {
                                    is_official_channel: is_off,
                                    is_accessible_public: is_off && priv_st == "public",
                                    detected_author: ch_title.to_string(),
                                    detected_channel_url: format!(
                                        "https://www.youtube.com/channel/{ch_id}"
                                    ),
                                    reason_ur: if is_off {
                                        "یوٹیوب ڈیٹا API سے سرکاری چینل کی تصدیق ہو گئی".to_string()
                                    } else {
                                        format!(
                                            "یہ ویڈیو سرکاری چینل ({OFFICIAL_CHANNEL_ID}) کے بجائے کسی دوسرے چینل ({ch_id}) کی ہے۔"
                                        )
                                    },
                                };
                            } else {
                                return ChannelOwnershipCheck {
                                    is_official_channel: false,
                                    is_accessible_public: false,
                                    detected_author: String::new(),
                                    detected_channel_url: String::new(),
                                    reason_ur: "یہ یوٹیوب ویڈیو حذف شدہ، نجی یا غیر موجود ہے۔".to_string(),
                                };
                            }
                        }
                    }
                }
            }
        }
    }

    // Fallback: Official YouTube oEmbed check
    let watch_url = format!("https://www.youtube.com/watch?v={youtube_id}");
    let oembed_url = format!(
        "https://www.youtube.com/oembed?url={}&format=json",
        urlencoding::encode(&watch_url)
    );
    match client.get(&oembed_url).send().await {
        Ok(resp) => {
            if resp.status().as_u16() == 401 || resp.status().as_u16() == 403 || resp.status().as_u16() == 404 {
                return ChannelOwnershipCheck {
                    is_official_channel: false,
                    is_accessible_public: false,
                    detected_author: String::new(),
                    detected_channel_url: String::new(),
                    reason_ur: "یہ ویڈیو یوٹیوب پر نجی (Private) یا حذف شدہ ہے؛ براہِ کرم سرکاری چینل کی تصدیق کریں۔".to_string(),
                };
            }
            if let Ok(val) = resp.json::<serde_json::Value>().await {
                let author_name = val
                    .get("author_name")
                    .and_then(|x| x.as_str())
                    .unwrap_or("");
                let author_url = val
                    .get("author_url")
                    .and_then(|x| x.as_str())
                    .unwrap_or("");
                let is_off = author_url.to_lowercase().contains("subaijamiatahlehadeesmumbai")
                    || author_url.contains(OFFICIAL_CHANNEL_ID);
                return ChannelOwnershipCheck {
                    is_official_channel: is_off,
                    is_accessible_public: is_off,
                    detected_author: author_name.to_string(),
                    detected_channel_url: author_url.to_string(),
                    reason_ur: if is_off {
                        "سرکاری یوٹیوب چینل کی تصدیق مکمل".to_string()
                    } else {
                        format!(
                            "صرف «صوبائی جمعیت اہلِ حدیث ممبئی» ({OFFICIAL_CHANNEL_HANDLE}) کی ویڈیو منظور کی جا سکتی ہے؛ دیگر چینل ({author_name}) ممنوع ہے۔"
                        )
                    },
                };
            }
        }
        Err(_) => {}
    }

    ChannelOwnershipCheck {
        is_official_channel: false,
        is_accessible_public: false,
        detected_author: String::new(),
        detected_channel_url: String::new(),
        reason_ur: "یوٹیوب چینل کی آن لائن تصدیق ممکن نہ ہو سکی؛ غیر مصدقہ لنک قبول نہیں کیا جا سکتا۔".to_string(),
    }
}

/// Checks whether direct server-to-YouTube OAuth2 private upload is configured for the single
/// official channel `UCa1cAEfNGnpPnaIqNa_-BJw`.
pub fn direct_youtube_oauth_configured() -> bool {
    let cid = std::env::var("YOUTUBE_CLIENT_ID").unwrap_or_default();
    let csec = std::env::var("YOUTUBE_CLIENT_SECRET").unwrap_or_default();
    let rtok = std::env::var("YOUTUBE_REFRESH_TOKEN").unwrap_or_default();
    !cid.trim().is_empty() && !csec.trim().is_empty() && !rtok.trim().is_empty()
}

async fn exchange_refresh_token(client: &reqwest::Client) -> Result<String, String> {
    let cid = std::env::var("YOUTUBE_CLIENT_ID").unwrap_or_default();
    let csec = std::env::var("YOUTUBE_CLIENT_SECRET").unwrap_or_default();
    let rtok = std::env::var("YOUTUBE_REFRESH_TOKEN").unwrap_or_default();
    if cid.trim().is_empty() || csec.trim().is_empty() || rtok.trim().is_empty() {
        return Err("سرکاری یوٹیوب چینل کا OAuth2 ریفریش ٹوکن سرور پر منسلک نہیں ہے۔".to_string());
    }
    let params = [
        ("client_id", cid.trim()),
        ("client_secret", csec.trim()),
        ("refresh_token", rtok.trim()),
        ("grant_type", "refresh_token"),
    ];
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("یوٹیوب OAuth رابطے میں خرابی: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("یوٹیوب OAuth ٹوکن کی تجدید ناکام (HTTP {})", resp.status()));
    }
    let v: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("OAuth JSON خرابی: {e}"))?;
    let tok = v
        .get("access_token")
        .and_then(|x| x.as_str())
        .ok_or_else(|| "OAuth جواب میں access_token موجود نہیں".to_string())?
        .to_string();

    // Strictly verify that the OAuth token belongs ONLY to UCa1cAEfNGnpPnaIqNa_-BJw
    let ch_resp = client
        .get("https://www.googleapis.com/youtube/v3/channels?part=id&mine=true")
        .bearer_auth(&tok)
        .send()
        .await
        .map_err(|e| format!("یوٹیوب چینل تصدیق ناکام: {e}"))?;
    let ch_val: serde_json::Value = ch_resp
        .json()
        .await
        .map_err(|e| format!("چینل JSON خرابی: {e}"))?;
    let mine_id = ch_val
        .pointer("/items/0/id")
        .and_then(|x| x.as_str())
        .unwrap_or("");
    if mine_id != OFFICIAL_CHANNEL_ID {
        return Err(format!(
            "منسلک OAuth اکاؤنٹ سرکاری چینل ({OFFICIAL_CHANNEL_ID}) سے مطابقت نہیں رکھتا (موجودہ: {mine_id})۔"
        ));
    }
    Ok(tok)
}

/// Uploads a private video file directly to `@SubaiJamiatAhleHadeesMumbai` as `private` when
/// OAuth2 credentials are configured on the server.
pub async fn try_upload_private_to_official_youtube(
    client: &reqwest::Client,
    file_path: &Path,
    title: &str,
    description: &str,
    tags_csv: &str,
) -> Result<(String, String), String> {
    let access_token = exchange_refresh_token(client).await?;
    let bytes = fs::read(file_path).map_err(|e| format!("فائل پڑھنے میں خرابی: {e}"))?;
    let tags: Vec<String> = tags_csv
        .split([',', '،'])
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let meta = serde_json::json!({
        "snippet": {
            "title": title,
            "description": description,
            "tags": tags,
            "categoryId": "27"
        },
        "status": {
            "privacyStatus": "private",
            "selfDeclaredMadeForKids": false
        }
    });

    let init_resp = client
        .post("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status")
        .bearer_auth(&access_token)
        .header("X-Upload-Content-Length", bytes.len().to_string())
        .header("X-Upload-Content-Type", "video/mp4")
        .json(&meta)
        .send()
        .await
        .map_err(|e| format!("یوٹیوب ریزیوم ایبل اپ لوڈ آغاز ناکام: {e}"))?;

    if !init_resp.status().is_success() {
        return Err(format!("یوٹیوب اپ لوڈ آغاز ناکام (HTTP {})", init_resp.status()));
    }
    let upload_loc = init_resp
        .headers()
        .get("location")
        .and_then(|h| h.to_str().ok())
        .ok_or_else(|| "یوٹیوب اپ لوڈ سیشن URL موصول نہیں ہوا".to_string())?
        .to_string();

    let put_resp = client
        .put(&upload_loc)
        .bearer_auth(&access_token)
        .header("Content-Type", "video/mp4")
        .body(bytes)
        .send()
        .await
        .map_err(|e| format!("یوٹیوب بائٹس اپ لوڈ ناکام: {e}"))?;

    if !put_resp.status().is_success() {
        return Err(format!("یوٹیوب فائل اپ لوڈ ناکام (HTTP {})", put_resp.status()));
    }
    let out: serde_json::Value = put_resp
        .json()
        .await
        .map_err(|e| format!("یوٹیوب اپ لوڈ جواب خرابی: {e}"))?;
    let yt_id = out
        .get("id")
        .and_then(|x| x.as_str())
        .ok_or_else(|| "یوٹیوب ویڈیو ID موصول نہیں ہوئی".to_string())?
        .to_string();
    let yt_url = format!("https://www.youtube.com/watch?v={yt_id}");
    Ok((yt_id, yt_url))
}

/// Finalizes final metadata edits on YouTube and transitions ONLY the approved version to Public,
/// OR verifies an already-uploaded official-channel public YouTube video.
///
/// NOTE: In `JT_YOUTUBE_MODE=sandbox` (used by automated multi-role E2E verification so test
/// submissions are NEVER published to the real public YouTube channel!), supports deterministic
/// simulated failure (`[SIMULATE_YT_PUBLISH_FAIL]` or env toggle) and retry verification.
pub async fn finalize_and_publish_approved_version(
    client: &reqwest::Client,
    existing_youtube_id: Option<&str>,
    video_format: &str,
    title: &str,
    description: &str,
    tags_csv: &str,
    simulate_fail: bool,
    known_official_ids: &HashSet<String>,
) -> YoutubePublishOutcome {
    let mode = std::env::var("JT_YOUTUBE_MODE").unwrap_or_else(|_| "production".to_string());

    if simulate_fail {
        return YoutubePublishOutcome {
            published: false,
            youtube_id: existing_youtube_id.unwrap_or("").to_string(),
            youtube_url: String::new(),
            youtube_views: 0,
            privacy_status: "private".to_string(),
            error_reason_ur: "یوٹیوب API سے حتمی اشاعت کی تصدیق کے دوران عارضی رابطے کی رکاوٹ پیش آئی — ویڈیو بدستور نجی (Private) ہے، براہِ کرم «دوبارہ کوشش کریں» دبائیں۔".to_string(),
        };
    }

    if mode == "sandbox" {
        // Never publish test content to the live public channel; generate isolated sandbox confirmation
        let yt_id = match existing_youtube_id.filter(|s| !s.trim().is_empty()) {
            Some(id) => id.to_string(),
            None => {
                let raw_num = rand::random::<u32>() % 9000 + 1000;
                format!("SJ_OFF_{raw_num}")
            }
        };
        let yt_url = if video_format == "reel" {
            format!("https://www.youtube.com/shorts/{yt_id}")
        } else {
            format!("https://www.youtube.com/watch?v={yt_id}")
        };
        return YoutubePublishOutcome {
            published: true,
            youtube_id: yt_id,
            youtube_url: yt_url,
            youtube_views: 0,
            privacy_status: "public".to_string(),
            error_reason_ur: String::new(),
        };
    }

    // Production Mode:
    // Case 1: Direct YouTube OAuth2 token is configured -> save final edits & transition Private -> Public
    if direct_youtube_oauth_configured() {
        if let Some(yt_id) = existing_youtube_id.filter(|s| !s.trim().is_empty()) {
            match exchange_refresh_token(client).await {
                Ok(access_token) => {
                    let tags: Vec<String> = tags_csv
                        .split([',', '،'])
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect();
                    let update_body = serde_json::json!({
                        "id": yt_id,
                        "snippet": {
                            "title": title,
                            "description": description,
                            "tags": tags,
                            "categoryId": "27"
                        },
                        "status": {
                            "privacyStatus": "public",
                            "selfDeclaredMadeForKids": false
                        }
                    });
                    match client
                        .put("https://www.googleapis.com/youtube/v3/videos?part=snippet,status")
                        .bearer_auth(&access_token)
                        .json(&update_body)
                        .send()
                        .await
                    {
                        Ok(resp) if resp.status().is_success() => {
                            let yt_url = if video_format == "reel" {
                                format!("https://www.youtube.com/shorts/{yt_id}")
                            } else {
                                format!("https://www.youtube.com/watch?v={yt_id}")
                            };
                            return YoutubePublishOutcome {
                                published: true,
                                youtube_id: yt_id.to_string(),
                                youtube_url: yt_url,
                                youtube_views: 0,
                                privacy_status: "public".to_string(),
                                error_reason_ur: String::new(),
                            };
                        }
                        Ok(resp) => {
                            return YoutubePublishOutcome {
                                published: false,
                                youtube_id: yt_id.to_string(),
                                youtube_url: String::new(),
                                youtube_views: 0,
                                privacy_status: "private".to_string(),
                                error_reason_ur: format!(
                                    "یوٹیوب پر تبدیلیاں محفوظ کرنے اور ویڈیو عام (Public) کرنے کی تصدیق ناکام رہی (HTTP {})۔",
                                    resp.status()
                                ),
                            };
                        }
                        Err(e) => {
                            return YoutubePublishOutcome {
                                published: false,
                                youtube_id: yt_id.to_string(),
                                youtube_url: String::new(),
                                youtube_views: 0,
                                privacy_status: "private".to_string(),
                                error_reason_ur: format!("یوٹیوب API نیٹ ورک نقص: {e}"),
                            };
                        }
                    }
                }
                Err(err_msg) => {
                    return YoutubePublishOutcome {
                        published: false,
                        youtube_id: yt_id.to_string(),
                        youtube_url: String::new(),
                        youtube_views: 0,
                        privacy_status: "private".to_string(),
                        error_reason_ur: err_msg,
                    };
                }
            }
        }
    }

    // Case 2: Institutional Private Vault flow where Media Admin uploaded to @SubaiJamiatAhleHadeesMumbai
    // and linked the official YouTube ID; verify live public availability & official channel ownership
    if let Some(yt_id) = existing_youtube_id.filter(|s| !s.trim().is_empty()) {
        let chk = verify_youtube_video_ownership(client, yt_id, known_official_ids).await;
        if chk.is_official_channel && chk.is_accessible_public {
            let yt_url = if video_format == "reel" {
                format!("https://www.youtube.com/shorts/{yt_id}")
            } else {
                format!("https://www.youtube.com/watch?v={yt_id}")
            };
            return YoutubePublishOutcome {
                published: true,
                youtube_id: yt_id.to_string(),
                youtube_url: yt_url,
                youtube_views: 0,
                privacy_status: "public".to_string(),
                error_reason_ur: String::new(),
            };
        }
        return YoutubePublishOutcome {
            published: false,
            youtube_id: yt_id.to_string(),
            youtube_url: String::new(),
            youtube_views: 0,
            privacy_status: "private".to_string(),
            error_reason_ur: format!(
                "یوٹیوب اشاعت کی تصدیق باقی ہے: {} — براہِ کرم سرکاری چینل ({OFFICIAL_CHANNEL_HANDLE}) پر ویڈیو کو عام (Public) کرنے یا OAuth منسلک کرنے کے بعد «دوبارہ کوشش کریں» دبائیں۔",
                chk.reason_ur
            ),
        };
    }

    YoutubePublishOutcome {
        published: false,
        youtube_id: String::new(),
        youtube_url: String::new(),
        youtube_views: 0,
        privacy_status: "private".to_string(),
        error_reason_ur: format!(
            "سرکاری یوٹیوب چینل ({OFFICIAL_CHANNEL_HANDLE}) پر براہِ راست OAuth ٹوکن منسلک نہیں ہے اور ابھی سرکاری یوٹیوب ویڈیو لنک درج نہیں ہوا۔ فائل محفوظ پرائیویٹ والٹ میں موجود ہے؛ میڈیا ایڈمن سرکاری چینل پر اپ لوڈ مکمل کر کے یوٹیوب لنک جوڑیں یا OAuth فعال کر کے «دوبارہ کوشش کریں»۔"
        ),
    }
}
