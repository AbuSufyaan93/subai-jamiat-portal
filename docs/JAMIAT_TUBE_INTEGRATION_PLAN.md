# Jamiat Tube — Salafi Tube 1:1 Kevlar Parity, Verified Drive Transcripts, Sharded Full-Text Search & Direct Google Drive HTTP 206 Audio Streaming

- **Integration Branch:** `feat/salafitube-parity-drive-audio` (merged live into `subai-jamiat-portal@main`)
- **Upstream Express/CMS Repo (`AbuSufyaan93/subai-jamiat-mumbai-v1-1`):** `main` — **100% untouched** (`0` file edits, zero interference with Express/MongoDB/RBAC work).
- **Google Drive Isolation:** Both source folders (`1i7b5YarjgtAEh6moiiFMm-S4qiqbQ4XW` & `1rIwC0YfXqEUjxAtAiqkZM06bDaOJRBP_`) accessed strictly via `gdrive readonly` (`0` permission or file mutations).

---

## 1. Final Verified Corpus & Full-Text Search Architecture

### A. Google Drive Folder 1 (`1i7b5YarjgtAEh6moiiFMm-S4qiqbQ4XW` — YouTube Tafreegh)
- **Verified & Ingested (`verified_final_timed`):** **1,138** lessons (`1,088` initial batch + `50` live pipeline delta items verified via verbatim ASR word-overlap & monotonic VTT checks):
  - All 5 artifacts (`.mp3`/`.m4a`, `.vtt`, `.srt`, `.md`, `.txt`) physically present on Drive and matched to an exact 11-character `youtubeId` in `ytInitialDataJson`.
  - **100% monotonic VTT timestamps** (`0` missing, `0` empty, `0` non-monotonic cues), including all **25** lessons of *Tafseer Surah Al-Hujurat* by Sheikh Inayatullah Madani (`v_3EIjyLbHw` through Lesson 25).
  - **0** excluded scholars (`73` excluded scholar records strictly filtered out and verified by automated regression tests).

### B. Google Drive Folder 2 (`1rIwC0YfXqEUjxAtAiqkZM06bDaOJRBP_` — Sheikh Abdus Salam Salafi)
- **Verified & Ingested:** **445** exact provable matches (`0` overlap with Folder 1's `1,138` items):
  - **`48` `verified_booklet_timed`:** Passed strict VTT quality gate (monotonic timestamps, within duration, high overlap with v3 booklet text, zero raw-ASR intro typos).
  - **`397` `verified_booklet_untimed`:** Clean scholar-edited v3 booklet prose + footnotes (`hasTimestamps: false`, `start_time: null`, `formatted_timestamp: ""` — **zero fabricated timestamps**).

### C. Total Indexed Corpus & 64-Bucket Sharded Search Index
- **Verified Full Transcripts:** **1,584** (`1,138` Folder 1 timed + `48` Folder 2 timed + `397` Folder 2 untimed + `1` preserved `verbatim_reviewed`).
- **Total Indexed Lessons:** **1,971** (`1,584` verified full transcripts + `387` honestly labeled `chapter_outline` items; **1,574** timed + **397** untimed).
- **64-Bucket Sharded Inverted Index (`api/jamiat-tube/search-index/`):** **72,287** unique normalized Urdu/Arabic tokens across **89,904** passages (`b-00.json`..`b-63.json`, deterministic 32-bit UTF-8 FNV-1a routing, full Urdu/Arabic orthographic equivalence such as `زکوٰۃ == زکات` and `سورۃ الحجرات == سورة الحجرات == سورہ حجرات`).

---

## 2. Direct Google Drive HTTP 206 Web Audio Streaming (`1,583` Lessons, Zero Bulk Disk Storage)

All **1,583** verified audio records (`1,138` Folder 1 + `445` Folder 2) in `api/jamiat-tube/authorized-audio-catalog.json` remain stored on Google Drive (keeping Drive folders 100% private) and stream directly to web `<audio crossorigin="anonymous">` via HTTP `206 Partial Content`:
1. **Node 22 Dual-Driver Streaming Engine (`scripts/drive-audio-stream-engine.js`, mounted in `scripts/local-staging-server.js`):**
   - `L1` 64 MiB RAM Head-Chunk LRU (`256 KiB` / ~21.8s immediate audio) + `L2` 512 MiB bounded Temp-LRU + Single-Flight concurrent Range coalescing + `?prewarm=1` hover/open pre-warming (`~8 ms` warm `canplay`, `<1s` cold `canplay`) + `Accept-Ranges: bytes`, `Cross-Origin-Resource-Policy: cross-origin`, and CORS headers.
2. **24/7 Serverless Edge Proxy (`cloudflare-worker/drive-audio-worker.js` + `cloudflare-worker/wrangler.drive-audio.toml`):**
   - `$0/month` Cloudflare Worker Free Tier proxy minting read-only Drive API v3 `alt=media` Range requests with edge `caches.default` (`256 KiB` head + `2 MiB` blocks) while keeping Drive folders private.
3. **Rust Axum 0.7 Backend Module (`rust-jamiat-tube/src/drive_audio.rs` + `rust-jamiat-tube/src/main.rs`):**
   - Native Rust HTTP `206` Range streaming endpoints (`/api/jamiat-tube/public/authorized-audio-catalog` & `/api/jamiat-tube/public/lesson-audio/:youtube_id`), verified via `cargo test` (`5/5` passing).
4. **Dynamic Origin Discovery (`javascript/live-remote-tunnel.js` & `api/jamiat-tube/audio-origin.json`):**
   - Removed the expired hardcoded `trycloudflare.com` origin; implements non-blocking 1.5s health discovery (`same-origin` -> `audio-origin.json` / `backend-origin.json` -> local `:8787` / `:8791`) with static JSON bypass so UI and static search never stall.

---

## 3. 1:1 Salafi Tube Flagship Kevlar 2026 UI Parity & Dual-Mode Left-Rail Live Transcript Sync

Implemented across `css/salafitube-kevlar.css`, `javascript/salafitube-kevlar-ui.js`, `css/jamiat-tube-studio.css`, `javascript/jamiat-tube-engine.js`, `javascript/jamiat-tube-v25-features.js`, and all **8** synchronized gallery HTML routes (`video-gallery/index.html`, `video-gallery.html`, `videos/index.html`, `videos.html`, `media/index.html`, `media.html`, `bayanat/index.html`, `bayanat.html`):
- **3-Theme Kevlar Palette & Typography:** `dark` (`#0f0f0f`), `light` (`#ffffff`), `comfort` (`#f4ecd8`), `256` vector `24×24` monochrome Kevlar SVGs, `Manzar Lahori Nastaliq` (`letter-spacing: 0`, `line-height: 2.15–2.3`) + `Amiri` Arabic + tabular numerals.
- **56px Fixed Masthead + 240px/72px RTL Guide Sidebar + 52px Mobile Bottom Nav (`<=792px`):** Integrated pill search (`#ytSearchInput`) + collapsible 64-bucket spoken-words search (`#jtGlobalTranscriptSearchInput`), custom prompt feeds, borderless `.yt-card` grid, dismissible Shorts shelf, and stack Playlists shelf.
- **1:1 Vertical Shorts Reel (`body.shorts-mode`):** `calc(100dvh - 56px)` stage across all reels, 3-iframe pre-warmed window, inside-frame 9-row `⋮` popover, left action rail, and **`376px` slide-out `#shortSidePanel` (`تبصرے | تفصیل | تفریغ`)**.
- **Playlists & Queue (`#watchQueueHost`):** Stack playlist cards launch Watch mode with `402px` Left-Rail queue (`shuffle`, `repeat: off/all/one`, `next/prev`, 5s `#upNextBanner`).
- **2-Column RTL Watch Flexy (`minmax(0, 1fr) 402px; gap: 24px`) with Auto-Opened Left-Rail Live Synced Transcript:**
  - Right primary column hosts the `16:9` YouTube `iframe` (`enablejsapi=1&origin=...`) OR Google Drive HTML5 `<audio>` waveform stage (`#jtAudioOnlyBtn` seamless timestamp-preserving toggle + `navigator.mediaSession`), foldable player tools (`0.25x–3x`, `A–B` loop, sleep timer, study focus), scholar bar, description/chapters, and all 7 study workspace tabs (`comments`, `bookmarks`, `notes`, `clips`, `istifta`, `fawaid`, `summary`).
  - Left `402px` column auto-opens the live transcript (`#jtTranscriptListBox`) right beside the player, driving time-by-time `.active-cue` highlighting via a 500ms YouTube `listening` watchdog + 100ms interpolation tick and `<audio> timeupdate`, scrolling strictly inside `#jtTranscriptListBox` (`box.scrollTo`, `window.scrollY` untouched) with an 8-second manual-scroll cooldown and honest untimed booklet rendering (`0` fake `0:00` timestamps).

---

## 4. Verification & Safe Rollback

```bash
# Run automated Node regression suite (9/9) and Rust unit tests (5/5)
node --test tests/jamiat-tube-search-audio-regression.test.js
cargo test --manifest-path rust-jamiat-tube/Cargo.toml --offline

# One-command rollback on main if ever needed
git revert -m 1 <MERGE_COMMIT_SHA>
git push origin main
```
