use regex::Regex;
use std::sync::OnceLock;

pub const OFFICIAL_CHANNEL_ID: &str = "UCa1cAEfNGnpPnaIqNa_-BJw";
pub const OFFICIAL_CHANNEL_HANDLE: &str = "@SubaiJamiatAhleHadeesMumbai";
pub const OFFICIAL_CHANNEL_NAME_UR: &str = "صوبائی جمعیت اہل حدیث ممبئی";

/// Normalizes Urdu, Arabic, and Latin text so searches work reliably both WITH and WITHOUT
/// diacritics (اعراب / تشکیل) and across common Arabic/Urdu letter variants.
pub fn normalize_search_text(input: &str) -> String {
    if input.is_empty() {
        return String::new();
    }
    let replaced = input
        .replace('ﷲ', "اللہ")
        .replace(['ﻻ', 'ﻼ', 'ﻷ', 'ﻸ', 'ﻹ', 'ﻺ', 'ﻵ', 'ﻶ'], "لا");

    let mut out = String::with_capacity(replaced.len());
    let mut prev_space = true;

    for ch in replaced.chars() {
        // Strip Arabic/Urdu harakat, tashkeel, Quranic marks, tatweel, zero-width chars
        if ('\u{064B}'..='\u{065F}').contains(&ch)
            || ch == '\u{0670}'
            || ('\u{06D6}'..='\u{06ED}').contains(&ch)
            || ('\u{0610}'..='\u{061A}').contains(&ch)
            || ch == '\u{0640}'
            || ('\u{200B}'..='\u{200F}').contains(&ch)
            || ch == '\u{FEFF}'
        {
            continue;
        }

        let mapped = match ch {
            'أ' | 'إ' | 'آ' | 'ٱ' | 'ٲ' | 'ٳ' => 'ا',
            'ي' | 'ى' | 'ے' | 'ئ' | 'ې' => 'ی',
            'ك' | 'ڪ' => 'ک',
            'ة' | 'ه' | 'ھ' | 'ۀ' | 'ۃ' => 'ہ',
            'ؤ' => 'و',
            '۰' | '٠' => '0',
            '۱' | '١' => '1',
            '۲' | '٢' => '2',
            '۳' | '٣' => '3',
            '۴' | '٤' => '4',
            '۵' | '٥' => '5',
            '۶' | '٦' => '6',
            '۷' | '٧' => '7',
            '۸' | '٨' => '8',
            '۹' | '٩' => '9',
            '،' | '؛' | '؟' | '۔' | ',' | ';' | '?' | '.' | ':' | '!' | '(' | ')' | '['
            | ']' | '{' | '}' | '"' | '\'' | '«' | '»' | '—' | '–' | '-' | '/' | '|' => ' ',
            other => other.to_lowercase().next().unwrap_or(other),
        };

        if mapped.is_whitespace() {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(mapped);
            prev_space = false;
        }
    }

    out.trim().to_string()
}

/// Checks if every normalized token in `query` matches `haystack` (full or partial match,
/// diacritic-insensitive and diacritic-tolerant).
pub fn matches_query_diacritic_aware(haystack: &str, query: &str) -> bool {
    let nq = normalize_search_text(query);
    if nq.is_empty() {
        return true;
    }
    let nh = normalize_search_text(haystack);
    nq.split_whitespace().all(|tok| nh.contains(tok))
}

pub fn is_excluded_speaker_content(text: &str) -> bool {
    static EXCL_RE: OnceLock<Regex> = OnceLock::new();
    let re = EXCL_RE.get_or_init(|| {
        Regex::new(
            r"(?i)سرفراز\s*فیضی|sarf(?:a)?raz\s*faizi|کمال\s*الدین\s*سنابلی|kamal\s*ud\s*din\s*sanabili|kamaluddin\s*sanabili|کفایت\s*اللہ\s*سنابلی|kifayatullah\s*sanabili",
        )
        .expect("valid excluded regex")
    });
    let norm = normalize_search_text(text);
    re.is_match(text) || re.is_match(&norm)
}

pub fn extract_youtube_id(url_or_id: &str) -> Option<String> {
    let s = url_or_id.trim();
    if s.is_empty() {
        return None;
    }
    static YT_URL_PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();
    let pats = YT_URL_PATTERNS.get_or_init(|| {
        vec![
            Regex::new(r"(?i)(?:youtube\.com|youtube-nocookie\.com)/shorts/([A-Za-z0-9_-]{11})").unwrap(),
            Regex::new(r"(?i)(?:youtube\.com|youtube-nocookie\.com)/(?:watch|playlist)[^#\s]*[?&]v=([A-Za-z0-9_-]{11})").unwrap(),
            Regex::new(r"(?i)youtu\.be/([A-Za-z0-9_-]{11})").unwrap(),
            Regex::new(r"(?i)(?:youtube\.com|youtube-nocookie\.com)/embed/([A-Za-z0-9_-]{11})").unwrap(),
            Regex::new(r"(?i)(?:youtube\.com|youtube-nocookie\.com)/live/([A-Za-z0-9_-]{11})").unwrap(),
        ]
    });
    for p in pats {
        if let Some(cap) = p.captures(s) {
            if let Some(m) = cap.get(1) {
                return Some(m.as_str().to_string());
            }
        }
    }
    if s.contains("://") || s.contains('/') || s.contains('.') || s.contains('?') {
        return None;
    }
    static BARE_ID_RE: OnceLock<Regex> = OnceLock::new();
    let bare = BARE_ID_RE.get_or_init(|| Regex::new(r"^([A-Za-z0-9_-]{11})$").unwrap());
    bare.captures(s)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_diacritic_insensitive_urdu_arabic_search() {
        let vocalized = "شَرْحُ كِتَابِ التَّوْحِيدِ — فضیلۃُ الشَّیخ عِنایتُ اللہِ مَدنی حفظہُ اللہ";
        assert!(matches_query_diacritic_aware(vocalized, "کتاب التوحید"));
        assert!(matches_query_diacritic_aware(vocalized, "كِتَابِ التَّوْحِيدِ"));
        assert!(matches_query_diacritic_aware(vocalized, "عنایت اللہ مدنی"));
        assert!(matches_query_diacritic_aware(vocalized, "شیخ عنایت"));
        assert!(!matches_query_diacritic_aware(vocalized, "غیر متعلقہ عنوان"));
    }

    #[test]
    fn test_youtube_id_extraction() {
        assert_eq!(
            extract_youtube_id("https://www.youtube.com/watch?v=2I2xEnCUs2o&t=30s"),
            Some("2I2xEnCUs2o".to_string())
        );
        assert_eq!(
            extract_youtube_id("https://www.youtube.com/shorts/AbCdEfGh123"),
            Some("AbCdEfGh123".to_string())
        );
        assert_eq!(
            extract_youtube_id("https://youtu.be/XyZ_987-abc"),
            Some("XyZ_987-abc".to_string())
        );
        assert_eq!(
            extract_youtube_id("2I2xEnCUs2o"),
            Some("2I2xEnCUs2o".to_string())
        );
        assert_eq!(
            extract_youtube_id("https://vimeo.com/watch?v=2I2xEnCUs2o"),
            None
        );
        assert_eq!(extract_youtube_id("not-a-valid-youtube-url"), None);
    }
}
