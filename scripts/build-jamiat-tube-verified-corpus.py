#!/usr/bin/env python3
"""
Deterministic, atomic, non-destructive verified transcript, audio catalog & sharded
full-text search index builder for Jamiat Tube (isolated branch).

Sources verified strictly by exact 11-char YouTube Video ID + metadata + integrity gates:
  1. Google Drive Folder 1 (1i7b5YarjgtAEh6moiiFMm-S4qiqbQ4XW):
     Verified final timed transcripts (.vtt) + original Drive MP3/M4A metadata
  2. Google Drive Folder 2 (1rIwC0YfXqEUjxAtAiqkZM06bDaOJRBP_):
     Sheikh Abdus Salam Salafi v3 print-ready scholarly texts (v3_specs_json_all863.zip)
     + audited clean timed .ur.vtt cues where verified clean (zero ASR typos, zero fake timestamps!)
  3. Existing portal transcripts not superseded by Folder 1 or Folder 2 (preserved intact,
     honestly tagged as verbatim_reviewed or chapter_outline).

NEVER alters or paraphrases scholarly text, NEVER fabricates timestamps, NEVER includes
excluded scholars, NEVER overwrites original Drive files, and writes JSON atomically.
"""
import argparse
import datetime
import json
import os
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

EXCL_RE = re.compile(
    r"سرفراز\s*فیضی|sarf(?:a)?raz\s*faizi|کمال\s*الدین\s*سنابلی|"
    r"kamal\s*ud\s*din\s*sanabili|kamaluddin\s*sanabili|"
    r"کفایت\s*اللہ\s*سنابلی|kifayatullah\s*sanabili",
    re.I,
)

AL_KEEP_SET = {
    "اللہ", "الہ", "الہی", "الا", "الی", "التی", "الذی", "الذین", "الایمان"
}
ORTHO_ALIAS_MAP = {
    "سورت": "سورہ",
    "زکات": "زکوہ",
    "زکوۃ": "زکوہ",
    "زکوت": "زکوہ",
    "صلات": "صلاہ",
    "صلوہ": "صلاہ",
    "صلوۃ": "صلاہ",
    "حیات": "حیاہ",
    "توریہ": "توراہ",
    "الہجرات": "الحجرات",
    "ہجرات": "حجرات",
    "ابدسلم": "عبدالسلام",
    "ادسلم": "عبدالسلام",
    "اینیتلہ": "عنایت",
}

HIGH_FREQ_STOPWORDS = {
    "کہ", "کے", "کی", "کا", "کو", "میں", "ہے", "ہیں", "اور", "سے", "پر", "نے",
    "یہ", "اس", "تو", "بھی", "وہ", "جو", "ہو", "کر", "تھا", "تھی", "تھے", "یا",
    "ہی", "ہم", "آپ", "ان", "اپنے", "لیے", "لئے", "تک", "نہ", "نہیں", "اب", "جب",
    "پھر", "اگر", "کوئی", "کچھ", "سب", "بہت", "طرح", "بات", "کرنا", "ہوتا", "ہوتی",
    "کرتے", "کرتا", "گیا", "گئی", "گئے", "ہوا", "ہوئی", "ہوئے", "دی", "دیا", "دے",
    "رہا", "رہی", "رہے", "کیا", "کیوں", "کیسے", "کس", "جس", "جن", "انھوں", "انہوں",
    "من", "فی", "علی", "عن", "الی", "ما", "لا", "ان", "و", "ب", "ل"
}

TS_RE = re.compile(
    r"(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})"
)
STRIP_MARKS_RE = re.compile(
    r"[\u064B-\u065F\u0670\u06D6-\u06ED\u0610-\u061A\u0640\u200B\u200D-\u200F\u202A-\u202E\uFEFF]"
)
NON_WORD_RE = re.compile(r"[^\u0600-\u06FFa-z0-9\s]+")

GALLERY_FILES = [
    "video-gallery/index.html",
    "video-gallery.html",
    "videos/index.html",
    "videos.html",
    "media/index.html",
    "media.html",
    "bayanat/index.html",
    "bayanat.html",
]


def atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def atomic_write_json(path: Path, obj, compact: bool = True) -> None:
    if compact:
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    else:
        raw = json.dumps(obj, ensure_ascii=False, indent=2)
    atomic_write_text(path, raw)


def fnv1a_32(s: str) -> int:
    h = 0x811C9DC5
    for b in s.encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def canonicalize_token(tok: str) -> str:
    return ORTHO_ALIAS_MAP.get(tok, tok)


def normalize_search_text(text: str) -> str:
    if not text:
        return ""
    s = str(text)
    s = s.replace("ﷲ", "اللہ").replace("ﷺ", " صلی اللہ علیہ وسلم ")
    for lig in ("ﻻ", "ﻼ", "ﻷ", "ﻸ", "ﻹ", "ﻺ", "ﻵ", "ﻶ"):
        s = s.replace(lig, "لا")
    s = s.replace("\u200C", " ")
    s = STRIP_MARKS_RE.sub("", s)
    s = re.sub(r"[أإآٱٲٳ]", "ا", s)
    s = re.sub(r"[يىےئېۍێ]", "ی", s)
    s = re.sub(r"[كڪګ]", "ک", s)
    s = re.sub(r"[ةهھۀۃۂ]", "ہ", s)
    s = s.replace("ؤ", "و")
    for i, (ud, ad) in enumerate(zip("۰۱۲۳۴۵۶۷۸۹", "٠١٢٣٤٥٦٧٨٩")):
        s = s.replace(ud, str(i)).replace(ad, str(i))
    s = NON_WORD_RE.sub(" ", s.lower())
    toks = [canonicalize_token(t) for t in s.split() if t]
    return " ".join(toks)


def index_tokens_from_text(text: str):
    norm = normalize_search_text(text)
    if not norm:
        return set()
    out = set()
    for tok in norm.split():
        if len(tok) < 2:
            continue
        out.add(tok)
        if len(tok) >= 4 and tok.startswith("ال") and tok not in AL_KEEP_SET:
            stripped = canonicalize_token(tok[2:])
            if len(stripped) >= 2:
                out.add(stripped)
    return out


def format_mm_ss(sec: float) -> str:
    s = max(0, int(sec))
    h = s // 3600
    m = (s % 3600) // 60
    r = s % 60
    if h > 0:
        return f"{h}:{m:02d}:{r:02d}"
    return f"{m}:{r:02d}"


def parse_vtt_file(path: Path):
    raw = path.read_text(encoding="utf-8", errors="replace").lstrip("\ufeff")
    cues = []
    for block in re.split(r"\r?\n\r?\n+", raw.strip()):
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        for i, ln in enumerate(lines):
            m = TS_RE.search(ln)
            if m:
                h1 = int(m.group(1) or 0)
                m1, s1, ms1 = int(m.group(2)), int(m.group(3)), int(m.group(4))
                h2 = int(m.group(5) or 0)
                m2, s2, ms2 = int(m.group(6)), int(m.group(7)), int(m.group(8))
                st = round(h1 * 3600 + m1 * 60 + s1 + ms1 / 1000.0, 3)
                en = round(h2 * 3600 + m2 * 60 + s2 + ms2 / 1000.0, 3)
                txt = " ".join(lines[i + 1 :]).strip()
                # Strip any WebVTT styling tags like <c>...</c> cleanly while preserving verbatim words
                txt = re.sub(r"</?[^>]+>", "", txt).strip()
                if txt:
                    cues.append((st, en, txt))
                break
    return cues


def validate_vtt_cues(cues, expected_dur_sec=None):
    if not cues:
        return False, "empty_cues"
    for i, (st, en, txt) in enumerate(cues):
        if st < 0 or en < st:
            return False, f"invalid_interval_at_{i}"
        if i > 0 and st + 0.05 < cues[i - 1][0]:
            return False, f"non_monotonic_at_{i}"
    if expected_dur_sec and expected_dur_sec > 30:
        if cues[-1][1] > expected_dur_sec + 60:
            return False, f"end_exceeds_duration_{cues[-1][1]:.1f}_vs_{expected_dur_sec}"
    return True, "ok"


def unwrap_v3_markup(text: str) -> str:
    """Unwraps internal DOCX generator tag {{AR:...}} without altering any scholarly word."""
    s = str(text or "")
    s = re.sub(r"\{\{AR:([^}]*)\}\}", r"\1", s)
    return s.strip()


def clean_verified_f1_title(verified_base: str, fallback: str) -> str:
    t = (verified_base or "").strip()
    if not t:
        return fallback
    # Strip trailing " — شیخ ..." speaker suffix only if speaker is already stored separately
    return t


def build(portal_root: Path, scratch_root: Path, buckets_count: int = 64):
    manifest = json.loads((scratch_root / "verified_ingestion_manifest.json").read_text(encoding="utf-8"))
    f2_vtt_audit = json.loads((scratch_root / "f2_vtt_audit.json").read_text(encoding="utf-8"))
    f1_vtts_dir = scratch_root / "f1_vtts"
    f2_vtts_dir = scratch_root / "f2_vtts"
    f2_specs_zip_path = scratch_root / "drive_manifests" / "f2_v3_specs_json_all863.zip"

    tr_dir = portal_root / "api" / "jamiat-tube" / "transcripts"
    tr_dir.mkdir(parents=True, exist_ok=True)
    idx_dir = portal_root / "api" / "jamiat-tube" / "search-index"
    idx_dir.mkdir(parents=True, exist_ok=True)

    # Read canonical ytInitialDataJson from video-gallery/index.html
    main_gallery = portal_root / "video-gallery" / "index.html"
    gallery_html = main_gallery.read_text(encoding="utf-8")
    m_json = re.search(
        r'<script id="ytInitialDataJson" type="application/json">([\s\S]*?)</script>',
        gallery_html,
    )
    if not m_json:
        raise RuntimeError("ytInitialDataJson not found in video-gallery/index.html")
    catalog_items = json.loads(m_json.group(1))
    portal_by_yid = {}
    for item in catalog_items:
        if item and item.get("youtubeId") and item.get("type") != "playlist_item" and item.get("videoFormat") != "playlist":
            portal_by_yid.setdefault(item["youtubeId"], item)

    now_iso = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    report = {
        "generatedAt": now_iso,
        "folder1_ingested": 0,
        "folder1_skipped": [],
        "folder2_timed_ingested": 0,
        "folder2_untimed_ingested": 0,
        "folder2_skipped": [],
        "preserved_verbatim_existing": 0,
        "preserved_chapter_outline_existing": 0,
        "audio_catalog_count": 0,
        "titles_cleaned_in_catalog": 0,
        "speakers_cleaned_in_catalog": 0,
    }

    final_transcripts = {}  # youtubeId -> transcript dict
    audio_catalog_items = []
    title_upgrades = {}  # youtubeId -> (clean_title, clean_speaker)

    # ------------------------------------------------------------------
    # 1. INGEST FOLDER 1 VERIFIED FINAL TIMED TRANSCRIPTS + AUDIO META
    # ------------------------------------------------------------------
    for rec in manifest["folder1_verified"]:
        yid = rec["youtubeId"]
        vtt_path = f1_vtts_dir / f"{yid}.vtt"
        if not vtt_path.exists():
            report["folder1_skipped"].append({"youtubeId": yid, "reason": "vtt_not_downloaded"})
            continue
        cues = parse_vtt_file(vtt_path)
        ok, reason = validate_vtt_cues(cues, rec.get("duration_sec"))
        if not ok:
            report["folder1_skipped"].append({"youtubeId": yid, "reason": reason})
            continue
        title = clean_verified_f1_title(rec.get("title_urdu_verified"), rec.get("title_portal") or yid)
        speaker = rec.get("speaker") or "علمائے صوبائی جمعیت اہل حدیث ممبئی"
        category = rec.get("category") or "دروس و بیانات"
        if EXCL_RE.search(f"{title} {speaker}"):
            report["folder1_skipped"].append({"youtubeId": yid, "reason": "excluded_scholar_guard"})
            continue

        segs = []
        for idx, (st, en, txt) in enumerate(cues):
            segs.append({
                "segment_index": idx,
                "start_time": st,
                "end_time": en,
                "formatted_timestamp": format_mm_ss(st),
                "content": txt,
            })

        aud = rec["files"]["audio"]
        auth_audio_meta = {
            "availableOnDrive": True,
            "driveFileId": aud["id"],
            "driveFolderId": rec.get("drive_folder_id") or "",
            "filename": aud["name"],
            "mimeType": aud.get("mimeType") or "audio/mpeg",
            "sizeBytes": aud.get("size") or 0,
            "accessStatus": "private_drive_requires_authorized_host_or_proxy",
        }

        tr_obj = {
            "youtubeId": yid,
            "channelId": "UCa1cAEfNGnpPnaIqNa_-BJw",
            "title": title,
            "speaker": speaker,
            "category": category,
            "language": "ur",
            "source": "drive_folder1_youtube_tafreegh",
            "transcriptType": "verified_final_timed",
            "reviewed": True,
            "hasTimestamps": True,
            "timingVerified": True,
            "durationSec": rec.get("duration_sec"),
            "durationStr": rec.get("duration_str") or "",
            "coveragePct": rec.get("coverage_pct"),
            "authorizedAudio": auth_audio_meta,
            "segmentsCount": len(segs),
            "segments": segs,
        }
        final_transcripts[yid] = tr_obj
        atomic_write_json(tr_dir / f"{yid}.json", tr_obj, compact=True)
        report["folder1_ingested"] += 1

        if rec.get("title_urdu_verified"):
            title_upgrades[yid] = (rec["title_urdu_verified"], speaker)

        audio_catalog_items.append({
            "youtubeId": yid,
            "videoId": rec["portalId"],
            "title": title,
            "speaker": speaker,
            "category": category,
            "duration": rec.get("duration_str") or "",
            "durationSec": rec.get("duration_sec") or 0,
            "source": "drive_folder1_youtube_tafreegh",
            "driveFileId": aud["id"],
            "filename": aud["name"],
            "mimeType": aud.get("mimeType") or "audio/mpeg",
            "sizeBytes": aud.get("size") or 0,
            "accessStatus": "private_drive_requires_authorized_host_or_proxy",
            "playableStream": False,
            "hasTranscript": True,
            "hasVerifiedTimestamps": True,
        })

    # ------------------------------------------------------------------
    # 2. INGEST FOLDER 2 SHEIKH ABDUS SALAM SALAFI VERIFIED EXACT MATCHES
    # ------------------------------------------------------------------
    intro_typo_re = re.compile(r"السیدون|عظیم اشتان|مکرمی سامین|صلیح|مناقض|اکتقوا|اشہدو|یا ایوہ")
    with zipfile.ZipFile(f2_specs_zip_path) as zf:
        znames = set(zf.namelist())
        for rec in manifest["folder2_verified"]:
            yid = rec["youtubeId"]
            if yid in final_transcripts:
                continue
            spec_name = f"{yid}.json"
            if spec_name not in znames:
                report["folder2_skipped"].append({"youtubeId": yid, "reason": "v3_spec_missing"})
                continue
            spec = json.loads(zf.read(spec_name).decode("utf-8"))
            blocks = spec.get("blocks") or []
            if not blocks:
                report["folder2_skipped"].append({"youtubeId": yid, "reason": "empty_v3_blocks"})
                continue

            meta = spec.get("meta") or {}
            title = (rec.get("title_urdu_verified") or meta.get("title") or rec.get("title_portal") or yid).strip()
            speaker = "فضیلۃ الشیخ عبد السلام سلفی حفظہ اللہ"
            category = rec.get("category") or "خطبات و محاضرات"

            footnotes = []
            for fn in (spec.get("footnotes") or []):
                ft = unwrap_v3_markup(fn if isinstance(fn, str) else (fn.get("text") or fn.get("content") or ""))
                if ft:
                    footnotes.append(ft)

            # Determine if this lecture ALSO has a verified clean scholar-aligned timed .ur.vtt
            vtt_audit = f2_vtt_audit.get(yid)
            vtt_path = f2_vtts_dir / f"{yid}.vtt"
            use_timed_vtt = False
            timed_cues = None
            if vtt_audit and vtt_audit.get("verified_clean_timed") and vtt_path.exists():
                raw_vtt = vtt_path.read_text(encoding="utf-8", errors="replace")
                if not intro_typo_re.search(raw_vtt):
                    cues = parse_vtt_file(vtt_path)
                    ok, _ = validate_vtt_cues(cues, rec.get("duration_sec"))
                    if ok:
                        use_timed_vtt = True
                        timed_cues = cues

            segs = []
            if use_timed_vtt and timed_cues:
                for idx, (st, en, txt) in enumerate(timed_cues):
                    segs.append({
                        "segment_index": idx,
                        "start_time": st,
                        "end_time": en,
                        "formatted_timestamp": format_mm_ss(st),
                        "content": txt,
                    })
                tr_type = "verified_booklet_timed"
                has_ts = True
                report["folder2_timed_ingested"] += 1
            else:
                for idx, b in enumerate(blocks):
                    txt = unwrap_v3_markup(b.get("text") or "")
                    if not txt:
                        continue
                    segs.append({
                        "segment_index": len(segs),
                        "start_time": None,
                        "end_time": None,
                        "formatted_timestamp": "",
                        "block_type": b.get("type") or "body",
                        "content": txt,
                    })
                tr_type = "verified_booklet_untimed"
                has_ts = False
                report["folder2_untimed_ingested"] += 1

            aud = (rec.get("files") or {}).get("audio")
            auth_audio_meta = None
            if aud:
                auth_audio_meta = {
                    "availableOnDrive": True,
                    "driveFileId": aud["id"],
                    "filename": aud["name"],
                    "mimeType": aud.get("mimeType") or "audio/mpeg",
                    "sizeBytes": aud.get("size") or 0,
                    "accessStatus": "private_drive_requires_authorized_host_or_proxy",
                }
                audio_catalog_items.append({
                    "youtubeId": yid,
                    "videoId": rec["portalId"],
                    "title": title,
                    "speaker": speaker,
                    "category": category,
                    "duration": rec.get("duration_str") or "",
                    "durationSec": rec.get("duration_sec") or 0,
                    "source": "drive_folder2_sheikh_salafi",
                    "driveFileId": aud["id"],
                    "filename": aud["name"],
                    "mimeType": aud.get("mimeType") or "audio/mpeg",
                    "sizeBytes": aud.get("size") or 0,
                    "accessStatus": "private_drive_requires_authorized_host_or_proxy",
                    "playableStream": False,
                    "hasTranscript": True,
                    "hasVerifiedTimestamps": has_ts,
                })

            tr_obj = {
                "youtubeId": yid,
                "channelId": "UCa1cAEfNGnpPnaIqNa_-BJw",
                "title": title,
                "subtitle": meta.get("subtitle") or "",
                "speaker": speaker,
                "category": category,
                "venue": rec.get("venue") or meta.get("venue_urdu") or "",
                "dateDisplay": rec.get("sort_date") or meta.get("date_urdu") or "",
                "language": "ur",
                "source": "drive_folder2_sheikh_salafi",
                "transcriptType": tr_type,
                "reviewed": True,
                "hasTimestamps": has_ts,
                "timingVerified": has_ts,
                "durationSec": rec.get("duration_sec"),
                "durationStr": rec.get("duration_str") or "",
                "authorizedAudio": auth_audio_meta,
                "footnotesCount": len(footnotes),
                "footnotes": footnotes,
                "segmentsCount": len(segs),
                "segments": segs,
            }
            final_transcripts[yid] = tr_obj
            atomic_write_json(tr_dir / f"{yid}.json", tr_obj, compact=True)
            title_upgrades[yid] = (title, speaker)

    # ------------------------------------------------------------------
    # 3. PRESERVE NON-SUPERSEDED EXISTING TRANSCRIPTS (ZERO REGRESSION!)
    # ------------------------------------------------------------------
    for tf in sorted(tr_dir.glob("*.json")):
        yid = tf.stem
        if yid in final_transcripts:
            continue
        try:
            d = json.loads(tf.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(d, dict) or not d.get("segments"):
            continue
        tt = d.get("transcriptType") or "chapter_outline"
        if EXCL_RE.search(f"{d.get('title','')} {d.get('speaker','')}"):
            continue
        if tt == "verbatim_reviewed":
            report["preserved_verbatim_existing"] += 1
        else:
            report["preserved_chapter_outline_existing"] += 1
        final_transcripts[yid] = d

    # ------------------------------------------------------------------
    # 4. BUILD SHARDED INVERTED FULL-TEXT SEARCH INDEX (64 BUCKETS)
    # ------------------------------------------------------------------
    ordered_yids = sorted(final_transcripts.keys())
    lessons_table = []
    # token -> list of [docId, segIdx, startSecOrMinus1]
    postings_by_token = defaultdict(list)
    total_passages = 0
    verified_full_count = 0
    timed_lesson_count = 0
    untimed_lesson_count = 0
    chapter_outline_count = 0

    for doc_id, yid in enumerate(ordered_yids):
        tr = final_transcripts[yid]
        title = tr.get("title") or ""
        speaker = tr.get("speaker") or ""
        category = tr.get("category") or ""
        tr_type = tr.get("transcriptType") or "chapter_outline"
        has_ts = bool(tr.get("hasTimestamps", True) and tr.get("timingVerified", True) is not False)
        if tr_type == "verified_booklet_untimed":
            has_ts = False
        has_aud = bool(tr.get("authorizedAudio") and tr["authorizedAudio"].get("driveFileId"))
        dur_str = tr.get("durationStr") or (portal_by_yid.get(yid, {}).get("duration") or "")

        if tr_type == "chapter_outline":
            chapter_outline_count += 1
        else:
            verified_full_count += 1
        if has_ts:
            timed_lesson_count += 1
        else:
            untimed_lesson_count += 1

        lessons_table.append([
            yid, title, speaker, category, tr_type,
            1 if has_ts else 0,
            1 if has_aud else 0,
            dur_str,
        ])

        # Group timed cues into ~30-second windows for compact passage postings;
        # keep untimed scholarly blocks as-is (each block is already a paragraph).
        segs = tr.get("segments") or []
        windows = []  # list of (first_seg_idx, first_start_sec_or_neg1, combined_text)
        if has_ts:
            cur_idx = None
            cur_st = None
            cur_texts = []
            for s in segs:
                st = s.get("start_time")
                txt = (s.get("content_ur") or s.get("content") or "").strip()
                if not txt:
                    continue
                st_val = float(st) if st is not None else 0.0
                if cur_idx is None:
                    cur_idx = s.get("segment_index", 0)
                    cur_st = st_val
                    cur_texts = [txt]
                elif (st_val - cur_st) < 30.0 and len(" ".join(cur_texts)) < 500:
                    cur_texts.append(txt)
                else:
                    windows.append((cur_idx, int(cur_st), " ".join(cur_texts)))
                    cur_idx = s.get("segment_index", 0)
                    cur_st = st_val
                    cur_texts = [txt]
            if cur_idx is not None:
                windows.append((cur_idx, int(cur_st), " ".join(cur_texts)))
        else:
            for s in segs:
                txt = (s.get("content_ur") or s.get("content") or "").strip()
                if txt:
                    windows.append((s.get("segment_index", 0), -1, txt))

        # Index title + speaker + subtitle + footnotes on the first window (or seg 0) so title/speaker/footnote terms match too!
        meta_text = f"{title} {tr.get('subtitle','')} {speaker} {category}"
        if tr.get("footnotes"):
            meta_text += " " + " ".join(str(x) for x in tr["footnotes"])

        per_doc_tok_count = Counter()
        # Index meta tokens against first window
        first_seg_i = windows[0][0] if windows else 0
        first_seg_st = windows[0][1] if windows else (-1 if not has_ts else 0)
        for tok in index_tokens_from_text(meta_text):
            postings_by_token[tok].append([doc_id, first_seg_i, first_seg_st])
            per_doc_tok_count[tok] += 1

        for win_seg_i, win_st, win_txt in windows:
            total_passages += 1
            for tok in index_tokens_from_text(win_txt):
                cap = 2 if tok in HIGH_FREQ_STOPWORDS else 10
                if per_doc_tok_count[tok] < cap:
                    # Avoid duplicate (doc_id, win_seg_i) if already added via meta_text
                    if per_doc_tok_count[tok] == 0 or postings_by_token[tok][-1][1] != win_seg_i:
                        postings_by_token[tok].append([doc_id, win_seg_i, win_st])
                        per_doc_tok_count[tok] += 1

    # Partition tokens across buckets using bit-identical FNV-1a 32-bit UTF-8 hash
    buckets = [{} for _ in range(buckets_count)]
    vocab = sorted(postings_by_token.keys())
    for tok in vocab:
        b_idx = fnv1a_32(tok) % buckets_count
        buckets[b_idx][tok] = postings_by_token[tok]

    # Clear old bucket files and write new buckets atomically
    for old_b in idx_dir.glob("b-*.json"):
        old_b.unlink()
    bucket_sizes = []
    for b_idx, b_data in enumerate(buckets):
        bp = idx_dir / f"b-{b_idx:02d}.json"
        atomic_write_json(bp, b_data, compact=True)
        bucket_sizes.append(bp.stat().st_size)

    atomic_write_json(idx_dir / "vocab.json", vocab, compact=True)
    manifest_out = {
        "version": 2,
        "updatedAt": now_iso,
        "buckets": buckets_count,
        "lessonCount": len(lessons_table),
        "verifiedFullCount": verified_full_count,
        "timedLessonCount": timed_lesson_count,
        "untimedLessonCount": untimed_lesson_count,
        "chapterOutlineCount": chapter_outline_count,
        "folder1VerifiedCount": report["folder1_ingested"],
        "folder2TimedCount": report["folder2_timed_ingested"],
        "folder2UntimedCount": report["folder2_untimed_ingested"],
        "totalPassages": total_passages,
        "totalUniqueTokens": len(vocab),
        "lessons": lessons_table,
    }
    atomic_write_json(idx_dir / "manifest.json", manifest_out, compact=True)

    # ------------------------------------------------------------------
    # 5. UPDATE transcripts-index.json & authorized-audio-catalog.json
    # ------------------------------------------------------------------
    tidx_map = {}
    total_segs_all = 0
    for yid in ordered_yids:
        tr = final_transcripts[yid]
        sc = int(tr.get("segmentsCount") or len(tr.get("segments") or []))
        total_segs_all += sc
        tidx_map[yid] = {
            "title": tr.get("title") or "",
            "speaker": tr.get("speaker") or "",
            "category": tr.get("category") or "",
            "language": "ur",
            "source": tr.get("source") or "portal_existing",
            "type": tr.get("transcriptType") or "chapter_outline",
            "reviewed": bool(tr.get("reviewed")),
            "hasTimestamps": bool(tr.get("hasTimestamps", True) and tr.get("transcriptType") != "verified_booklet_untimed"),
            "hasAuthorizedAudio": bool(tr.get("authorizedAudio") and tr["authorizedAudio"].get("driveFileId")),
            "segmentsCount": sc,
            "availableLanguages": ["ur"],
        }

    atomic_write_json(
        portal_root / "api" / "jamiat-tube" / "transcripts-index.json",
        {
            "channelId": "UCa1cAEfNGnpPnaIqNa_-BJw",
            "handle": "@SubaiJamiatAhleHadeesMumbai",
            "updatedAt": now_iso,
            "count": len(tidx_map),
            "verifiedFullCount": verified_full_count,
            "timedCount": timed_lesson_count,
            "untimedCount": untimed_lesson_count,
            "chapterOutlineCount": chapter_outline_count,
            "totalSegments": total_segs_all,
            "transcripts": tidx_map,
        },
        compact=False,
    )

    audio_catalog_items.sort(key=lambda x: (x["source"], x["title"]))
    report["audio_catalog_count"] = len(audio_catalog_items)
    atomic_write_json(
        portal_root / "api" / "jamiat-tube" / "authorized-audio-catalog.json",
        {
            "channelId": "UCa1cAEfNGnpPnaIqNa_-BJw",
            "updatedAt": now_iso,
            "count": len(audio_catalog_items),
            "folder1Count": sum(1 for x in audio_catalog_items if x["source"] == "drive_folder1_youtube_tafreegh"),
            "folder2Count": sum(1 for x in audio_catalog_items if x["source"] == "drive_folder2_sheikh_salafi"),
            "drivePermissionsStatus": "private_owner_writer_only_requires_authorized_proxy_or_cdn",
            "liveStreamBase": "",
            "items": audio_catalog_items,
        },
        compact=True,
    )

    # Refresh compact backwards-compatible spoken-segments-index.json (bounded sample per verified lesson so legacy fallback stays <3.5 MB)
    legacy_segs = []
    for yid in ordered_yids:
        tr = final_transcripts[yid]
        segs = tr.get("segments") or []
        has_ts = bool(tr.get("hasTimestamps", True) and tr.get("transcriptType") != "verified_booklet_untimed")
        # Include up to 8 representative passages per lesson in legacy file (sharded index has 100%!)
        step = max(1, len(segs) // 8)
        picked = segs[::step][:8]
        for s in picked:
            txt = (s.get("content_ur") or s.get("content") or "").strip()
            if not txt:
                continue
            st = s.get("start_time")
            legacy_segs.append({
                "y": yid,
                "s": int(st) if (has_ts and st is not None) else -1,
                "t": s.get("formatted_timestamp") or (format_mm_ss(st) if (has_ts and st is not None) else ""),
                "u": txt[:260],
                "r": "",
                "k": tr.get("transcriptType") or "chapter_outline",
            })
    atomic_write_json(
        portal_root / "api" / "jamiat-tube" / "spoken-segments-index.json",
        {
            "channelId": "UCa1cAEfNGnpPnaIqNa_-BJw",
            "updatedAt": now_iso,
            "note": "Compact legacy fallback; full 100% text search uses api/jamiat-tube/search-index/manifest.json",
            "count": len(legacy_segs),
            "transcriptCount": len(ordered_yids),
            "segments": legacy_segs,
        },
        compact=True,
    )

    # ------------------------------------------------------------------
    # 6. SURGICALLY SYNC ytInitialDataJson & ?v=v29 ACROSS ALL 8 GALLERY HTML FILES
    # ------------------------------------------------------------------
    audio_by_yid = {a["youtubeId"]: a for a in audio_catalog_items}
    mangled_re = re.compile(r"ال-ہجرات|اینیتلہ|ابدسلم|ادسلم|ہقیقت اے|تلبہ اے|ایمنی غیرت|نک عمل|نکیون کی|سدرتی ختب|سمجی رودری")

    for item in catalog_items:
        if not item or not item.get("youtubeId"):
            continue
        if item.get("type") == "playlist_item" or item.get("videoFormat") == "playlist":
            continue
        yid = item["youtubeId"]
        tr = final_transcripts.get(yid)
        if tr:
            item["hasTranscript"] = True
            item["transcriptType"] = tr.get("transcriptType") or "chapter_outline"
            item["hasVerifiedTimestamps"] = bool(tr.get("hasTimestamps", True) and tr.get("transcriptType") != "verified_booklet_untimed")
        aud = audio_by_yid.get(yid)
        if aud:
            item["hasDriveVerifiedAudio"] = True
        if yid in title_upgrades:
            clean_t, clean_sp = title_upgrades[yid]
            cur_t = str(item.get("title") or "")
            is_f2 = bool(tr and tr.get("source") == "drive_folder2_sheikh_salafi")
            # Upgrade mangled Roman-to-Urdu auto-transliterated titles/speakers with verified Drive Urdu titles!
            if clean_t and len(clean_t) >= 6 and cur_t != clean_t and (is_f2 or mangled_re.search(cur_t) or cur_t.startswith("[ درسِ قرآن") or len(cur_t) < 6):
                item["title"] = clean_t
                report["titles_cleaned_in_catalog"] += 1
            cur_sp = str(item.get("speaker") or "")
            if clean_sp and cur_sp != clean_sp and (is_f2 or mangled_re.search(cur_sp) or cur_sp == "علمائے صوبائی جمعیت اہل حدیث ممبئی"):
                item["speaker"] = clean_sp
                report["speakers_cleaned_in_catalog"] += 1

    serialized_catalog = json.dumps(catalog_items, ensure_ascii=False, separators=(",", ":"))
    ur_digits = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
    vf_ur = str(verified_full_count).translate(ur_digits)

    updated_html_files = []
    for rel in GALLERY_FILES:
        fp = portal_root / rel
        if not fp.exists():
            continue
        html = fp.read_text(encoding="utf-8")
        # 1. Replace ytInitialDataJson block cleanly
        next_html = re.sub(
            r'<script id="ytInitialDataJson" type="application/json">[\s\S]*?</script>',
            lambda _: f'<script id="ytInitialDataJson" type="application/json">{serialized_catalog}</script>',
            html,
            count=1,
        )
        # 2. Update hardcoded transcript count labels idempotently & make inline Enter IME-safe
        next_html = re.sub(
            r"[۰-۹٬,]+\s*(?:مصدقہ\s+)?تفریغ شدہ دروس کے (?:مکمل\s+)?متن میں تلاش:",
            f"{vf_ur} مصدقہ تفریغ شدہ دروس کے مکمل متن میں تلاش:",
            next_html,
        )
        next_html = re.sub(
            r"(📜\s*)?تفریغ شدہ دروس \([۰-۹٬,]+\)",
            lambda m: f"{m.group(1) or ''}تفریغ شدہ دروس ({vf_ur})",
            next_html,
        )
        next_html = re.sub(
            r"کسی بھی آیت، حدیث، فقہی مسئلے یا (?:علمی اصطلاح کو [۰-۹٬,]+ ملفوظ عبارات|لفظ کو [۰-۹٬,]+ مصدقہ دروس کے مکمل متن) میں تلاش کریں[^\"]*",
            f"کسی بھی آیت، حدیث، فقہی مسئلے یا لفظ کو {vf_ur} مصدقہ دروس کے مکمل متن میں تلاش کریں...",
            next_html,
        )
        next_html = next_html.replace(
            "onkeydown=\"if(event.key==='Enter'){event.preventDefault();runGlobalTranscriptSearchNow();}\"",
            "onkeydown=\"if(event.key==='Enter'){event.preventDefault();if(!event.isComposing&&event.keyCode!==229)runGlobalTranscriptSearchNow();}\"",
        )
        # 3. Bump cache-bust query strings on modified Jamiat Tube assets (?v=v28 -> ?v=v29)
        for asset in (
            "live-remote-tunnel.js",
            "jamiat-tube-engine.js",
            "jamiat-tube-v25-features.js",
            "jamiat-tube-studio.css",
        ):
            next_html = re.sub(
                rf"({re.escape(asset)}\?v=)v\d+",
                r"\1v29",
                next_html,
            )
        if next_html != html:
            atomic_write_text(fp, next_html)
            updated_html_files.append(rel)

    # Bump Service Worker cache version to v31 so browsers fetch updated JS/CSS/search-index cleanly
    sw_path = portal_root / "sw.js"
    if sw_path.exists():
        sw_txt = sw_path.read_text(encoding="utf-8")
        sw_new = re.sub(r"sjahm-ilmi-pwa-v\d+", "sjahm-ilmi-pwa-v31", sw_txt)
        # Ensure search-index & authorized-audio-catalog static JSONs are also treated as static cacheable JSONs
        if "/api/jamiat-tube/transcripts" in sw_new and "/api/jamiat-tube/search-index" not in sw_new:
            sw_new = sw_new.replace(
                "url.pathname.includes('/api/jamiat-tube/transcripts') && url.pathname.endsWith('.json')",
                "(url.pathname.includes('/api/jamiat-tube/transcripts') || url.pathname.includes('/api/jamiat-tube/search-index') || url.pathname.endsWith('/api/jamiat-tube/authorized-audio-catalog.json') || url.pathname.endsWith('/api/jamiat-tube/spoken-segments-index.json')) && url.pathname.endsWith('.json')",
            )
        if sw_new != sw_txt:
            atomic_write_text(sw_path, sw_new)

    report["updated_html_files"] = updated_html_files
    report["search_index_stats"] = {
        "buckets": buckets_count,
        "min_bucket_bytes": min(bucket_sizes) if bucket_sizes else 0,
        "max_bucket_bytes": max(bucket_sizes) if bucket_sizes else 0,
        "avg_bucket_bytes": int(sum(bucket_sizes) / max(1, len(bucket_sizes))),
        "total_index_bytes": sum(bucket_sizes) + (idx_dir / "vocab.json").stat().st_size + (idx_dir / "manifest.json").stat().st_size,
        "vocab_tokens": len(vocab),
        "total_passages": total_passages,
        "total_lessons": len(lessons_table),
        "verified_full_count": verified_full_count,
        "timed_lesson_count": timed_lesson_count,
        "untimed_lesson_count": untimed_lesson_count,
        "chapter_outline_count": chapter_outline_count,
    }
    atomic_write_json(scratch_root / "corpus_build_report.json", report, compact=False)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--portal", default="/home/antigravity/AbuSufyaan93/subai-jamiat-portal")
    ap.add_argument("--scratch", default="/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/546f3352-83b6-47d2-9b5c-97f66d0700c2/scratch")
    ap.add_argument("--buckets", type=int, default=64)
    args = ap.parse_args()
    build(Path(args.portal), Path(args.scratch), buckets_count=args.buckets)
