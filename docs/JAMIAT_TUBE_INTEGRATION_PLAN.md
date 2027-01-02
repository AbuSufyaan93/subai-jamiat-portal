# Jamiat Tube — Verified Drive Transcripts, Full-Text Search & Audio Integration Plan

- **Isolated Branch:** `feat/jamiat-tube-drive-transcripts-audio-search` (branched cleanly from `subai-jamiat-portal@main` commit `631fda8`)
- **Upstream Express/CMS Repo (`AbuSufyaan93/subai-jamiat-mumbai-v1-1`):** `main` (`fcf480e`, `v1.1.2`) — **100% untouched** (zero file edits, zero interference with ongoing «Jamiat website project completion» work on portal links & Admin/RBAC).
- **Production Deployment Status:** **NOT merged into `main` and NOT deployed to production**, pending explicit user approval.

---

## 1. Root-Cause Diagnosis (Pre-Fix State on `main`)

1. **Dead Ephemeral Backend Tunnel:** `api/jamiat-tube/backend-origin.json` and `javascript/live-remote-tunnel.js` pointed to an expired `trycloudflare.com` tunnel (`2026-12-31`), causing `/api/jamiat-tube/transcripts/search` to fail with synthetic `503 SERVER_UNREACHABLE`.
2. **Schema Field Bug in Static Search Fallback:** `javascript/jamiat-tube-v25-features.js` (`searchStaticSpokenSegmentsFallback`) searched `row.t` (the timestamp string `"0:00"`, `"21:58"`) instead of `row.u` (the Urdu text) and `row.r`. Consequently, even words present in 2,099 segments (such as `اللہ`) returned `0` results.
3. **Incomplete Stale Corpus & Mangled Portal Titles:** Of the 843 files in `api/jamiat-tube/transcripts/`, 760 were Roman-Urdu auto-transliterated `chapter_outline` summaries and only 83 were earlier `verbatim_reviewed` files. None of Sheikh Inayatullah Madani's 25 *Tafseer Surah Al-Hujurat* lessons had transcripts, and their portal titles were machine-transliterated as `سورۃ ال-ہجرات` (`ہ` + hyphen instead of `ح`).
4. **Audio Hub & Player Gaps:**
   - `hydrateAuthorizedAudioCatalog` relied solely on the unreachable backend endpoint with no static JSON fallback, had `0` `authorizedAudioUrl` entries, and lacked in-tab search.
   - CSS class mismatch (`jt-waveform-audio-stage` / `jt-waveform-bars` in JS vs `.jt-waveform-stage` / `.jt-wave-bars` in CSS) prevented waveform stage styling and playback animation.
   - No `navigator.mediaSession` integration existed for mobile lock-screen metadata/controls.
   - Read-only permission and HTTP probes confirmed both Google Drive source folders and audio files are **strictly private** (`HTTP 403`, HTML error page, no CORS headers publicly).

---

## 2. Verified Content Inventory (Strict Non-Destructive Audit)

### A. Google Drive Folder 1 (`1i7b5YarjgtAEh6moiiFMm-S4qiqbQ4XW` — YouTube Tafreegh)
- **Drive Snapshot:** 4,558 folders, 5,640 files physically on Drive (live transcription pipeline actively running).
- **Verified & Ingested (`verified_final_timed`):** **1,088** lessons passing 100% of integrity gates:
  - Status `COMPLETED_VERIFIED_AND_UPLOADED` + `VERIFIED_MCP_AND_QA_PASSED` + `excluded: false`.
  - All 5 artifacts (`.mp3`/`.m4a`, `.vtt`, `.srt`, `.md`, `.txt`) physically present and non-empty (2 folders with duplicate re-uploads deterministically resolved by latest `modifiedTime`).
  - Exact 11-character `youtubeId` match in portal `ytInitialDataJson` (3,944 non-playlist videos).
  - **1,088 / 1,088 VTT validation passed:** `0` missing, `0` empty, `0` non-monotonic cues, `428,805` verified timed cues, `25,859,056` characters.
  - **15-series + Hujurat Lesson 1 4-format spot-check:** `16 / 16` exact cue-for-cue `.srt == .vtt` match and `1.0000` word overlap with `.txt` and `.md`.
  - Includes all **25** lessons of *Tafseer Surah Al-Hujurat* by Sheikh Inayatullah Madani (`v_3EIjyLbHw` through Lesson 25).
- **Excluded / Remaining (NOT ingested):**
  - `4` verified Drive videos (`djU9U8L5ccA`, `hV6PbsqcbiI`, `hyG4dp80Q9I`, `jtBTiWQ86fo`) not present in portal catalog.
  - `23` newly uploaded Drive folders from the ongoing live pipeline not yet finalized in `master_catalog.json` (reserved for next incremental sync).
  - `2,093` `ELIGIBLE_PENDING`, `237` `ELIGIBLE_SHORT_CLIP`, `415` `PRIOR_COMPLETED_BOOKLET_SYNC_IN_PROGRESS`, `30` `PRIOR_COMPLETED_BOOKLET_AND_SYNCED`, `39` `UNAVAILABLE_PRIVATE_OR_DELETED`, `27` `PRIOR_VERIFIED_DUPLICATE`.
  - `73` `EXCLUDED_SCHOLAR` records — **strictly excluded (0 hits verified by automated test)**.

### B. Google Drive Folder 2 (`1rIwC0YfXqEUjxAtAiqkZM06bDaOJRBP_` — Sheikh Abdus Salam Salafi)
- **Drive Snapshot:** 62 folders, 3,693 files (`863` lectures in v3 print-ready scholar-edited specs).
- **Verified & Ingested:** **445** exact provable matches (zero overlap with Folder 1's 1,088), verified across 5 proofs (exact `youtubeId`, official channel `UCa1cAEfNGnpPnaIqNa_-BJw`, duration `<= 5s` tolerance, topic/title, and speaker `فضیلۃ الشیخ عبد السلام سلفی حفظہ اللہ`):
  - **`48` `verified_booklet_timed`:** Passed strict VTT quality gate (monotonic timestamps, within duration, high overlap with v3 text, zero raw-ASR intro typos).
  - **`397` `verified_booklet_untimed`:** Clean scholar-edited v3 text + footnotes (`hasTimestamps: false`, `start_time: null`, `formatted_timestamp: ""`). **Zero fabricated timestamps.** Includes `8` lectures whose raw unreviewed `.ur.vtt` files failed the quality gate (e.g., `o_7zApnMYLM`, `jF1h6aRCLf8`, `F_A4z2yNIfY`, `AdBiG7wVxjU`, `JD5WEXZLuPo`, `onMkUmJNRy0`, `-y6d2MIjPDk`, `FWwLfWgUxpM`).
- **Excluded (NOT ingested):**
  - `1` discrepant ID (`wMEl6pLIBmM`: portal duration `52:10` vs Folder 2 `11:20` / different channel).
  - `417` external/non-portal videos (`415` other YouTube channels + `2` Subai Jamiat videos `THXwq6d32gI`, `DWeU2yhgq0E` absent from portal catalog).

### C. Preserved Existing Portal Records
- `1` non-superseded existing `verbatim_reviewed` file (`TMYg9WrFJzI`) preserved intact.
- `394` non-superseded `chapter_outline` files preserved and honestly labeled as `chapter_outline`.
- **Total Indexed Corpus:** **1,928** lessons (**1,534** verified full transcripts + **394** preserved outlines; **1,531** timed + **397** untimed), **1,533** verified Drive audio metadata records, **71,776** unique normalized search tokens across 64 static shards (`api/jamiat-tube/` total: **164 MB**, max bucket **1.21 MB**).

---

## 3. Conflict & Coexistence Analysis (Zero Interference)

| Surface | Ongoing Work («Jamiat website project completion» / `youtube-auto-sync.yml`) | This Feature Branch (`feat/jamiat-tube-drive-transcripts-audio-search`) | Conflict Risk |
| :--- | :--- | :--- | :--- |
| `AbuSufyaan93/subai-jamiat-mumbai-v1-1` | Active portal/links/admin/RBAC (`v1.1.2`) | **0 files touched** | **None (0%)** |
| `subai-jamiat-portal` non-gallery pages (`/`, `/search/`, `/masjid/`, `/library/`, etc.) | Links & SEO/a11y updates | **0 files touched** | **None (0%)** |
| 8 Gallery HTML files (`video-gallery/index.html`, etc.) | `youtube-auto-sync.yml` updates only `<script id="ytInitialDataJson">` every 30m (preserving all existing fields on known IDs); `integrate/v1.1.2` edited header/footer nav links | Updates only `<script id="ytInitialDataJson">` (strictly additive metadata + verified Urdu titles on matched IDs), transcript counter labels, IME-safe inline Enter, and `?v=v29` asset cache-bust | **Low** — clean rebase/re-run of `build-jamiat-tube-verified-corpus.py` resolves any `ytInitialDataJson` drift automatically |
| `javascript/jamiat-tube-*.js`, `css/jamiat-tube-studio.css`, `javascript/live-remote-tunnel.js`, `sw.js` | Not modified by `v1.1.2` or auto-sync | Targeted fixes for sharded full-text search, untimed rendering, Audio Hub search, Media Session API, static JSON bypass | **None** |
| `api/jamiat-tube/*` | Not modified by `v1.1.2` or auto-sync | Verified transcripts, 64-bucket `search-index/`, `authorized-audio-catalog.json`, refreshed `transcripts-index.json` & `spoken-segments-index.json` | **None** |
| Original Google Drive Folders 1 & 2 | Ongoing Colab transcription pipeline | **100% read-only (`gdrive readonly`)**; zero sharing/permission or file mutations | **None (0%)** |

---

## 4. Authorized Audio Delivery & Mobile Background Playback Options (Approval Required)

Because both Google Drive folders are strictly private (`HTTP 403`, no public CORS), static GitHub Pages cannot directly stream Drive files without a compliant media host or authorized proxy. On this branch:
- All **1,533** verified audio files are cataloged honestly with `accessStatus: "private_drive_requires_authorized_host_or_proxy"` and `playableStream: false` on static-only hosting (preventing broken `403` audio players).
- Full HTTP `206 Partial Content` (`Accept-Ranges: bytes`), CORS, `<audio playsinline crossorigin="anonymous">`, `navigator.mediaSession` metadata/controls, waveform stage, and live cue synchronization have been implemented and end-to-end verified via `scripts/local-staging-server.js` using real staged MP3s (`v_3EIjyLbHw.mp3`, `t68XrbwiSm4.mp3`).

**Choose one option before production audio activation (no spend/changes made yet):**
1. **Option A — Dedicated Public Audio Object Storage + CDN (Recommended for scale & zero Drive quota risk):** Mirror verified `.mp3`/`.m4a` files (~15–25 GB for 1,533 files) to Cloudflare R2 (10 GB free tier; ~$0.015/GB/month storage, `$0` egress) or Backblaze B2 + Cloudflare CDN with `Accept-Ranges: bytes` and `Access-Control-Allow-Origin: https://abusufyaan93.github.io`, then map `authorizedAudioUrl` in `authorized-audio-catalog.json`.
2. **Option B — Authenticated Streaming Proxy (Keep Drive Private):** Deploy a lightweight Cloudflare Worker or the existing `rust-jamiat-tube` server with a read-only Google Drive service account to stream `Range` requests (`206 Partial Content`) + CORS headers while keeping Drive folders private. (Note: subject to Google Drive per-day download quotas at high traffic.)
3. **Option C — Keep Honest Archive State for Now:** Merge transcripts + full-text search + Audio Hub catalog immediately with zero hosting cost; enable live audio streaming later once Option A or B is approved.

**Mobile Lock-Screen Background Playback Note:** HTML5 `<audio>` + `MediaSession API` + `HTTP 206` Range streaming are verified in headless desktop & mobile-emulated Chromium, which are the exact web prerequisites for mobile background audio. Actual OS screen-off playback persistence on physical Android Chrome and iOS Safari (including PWA / lock-screen controls) **cannot be verified inside headless Linux Chromium** and must be spot-tested on real Android and iOS devices once audio hosting (Option A or B) is connected.

---

## 5. Safe Merge, Incremental Sync & Rollback Procedure

### Safe Integration Steps (Only After User Approval)
```bash
# 1. Fetch latest main (captures any 30-min youtube-auto-sync or v1.1.2 updates)
git fetch origin main

# 2. Rebase isolated branch cleanly onto origin/main
git checkout feat/jamiat-tube-drive-transcripts-audio-search
git rebase origin/main

# 3. If ytInitialDataJson had concurrent auto-sync additions, re-run deterministic builder
python3 scripts/build-jamiat-tube-verified-corpus.py

# 4. Run full automated regression + Rust tests
node --test tests/jamiat-tube-search-audio-regression.test.js
cargo test --manifest-path rust-jamiat-tube/Cargo.toml

# 5. Merge into main (no-ff for clean single-commit revertability)
git checkout main
git merge --no-ff feat/jamiat-tube-drive-transcripts-audio-search
git push origin main
```

### One-Command Rollback (If Any Production Regression Occurs)
```bash
git checkout main
git revert -m 1 <MERGE_COMMIT_SHA>
git push origin main
```
Because all existing `youtubeId` permalinks, `transcripts/*.json` URL paths, and `spoken-segments-index.json` compatibility are preserved, rolling back restores the exact prior state (`631fda8`) with zero data loss or broken links.
