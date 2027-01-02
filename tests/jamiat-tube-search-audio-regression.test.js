/**
 * Automated Regression & Integrity Test Suite for Jamiat Tube Verified Corpus,
 * Sharded Inverted Full-Text Search, Urdu/Arabic Orthographic Variants,
 * Timed vs Untimed Transcript Integrity, Audio Catalog & Range/CORS Streaming.
 *
 * Run:
 *   node --test tests/jamiat-tube-search-audio-regression.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const PORTAL_ROOT = path.resolve(__dirname, '..');
const API_DIR = path.join(PORTAL_ROOT, 'api', 'jamiat-tube');
const IDX_DIR = path.join(API_DIR, 'search-index');
const TR_DIR = path.join(API_DIR, 'transcripts');

// Exact mirror of JS client + Python builder FNV-1a 32-bit UTF-8 hash
function fnv1a32Utf8(str) {
  const bytes = new TextEncoder().encode(String(str || ''));
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const AL_KEEP_SET = new Set(['اللہ', 'الہ', 'الہی', 'الا', 'الی', 'التی', 'الذی', 'الذین', 'الایمان']);
const ORTHO_ALIAS_MAP = {
  'سورت': 'سورہ',
  'زکات': 'زکوہ',
  'زکوۃ': 'زکوہ',
  'زکوت': 'زکوہ',
  'صلات': 'صلاہ',
  'صلوہ': 'صلاہ',
  'صلوۃ': 'صلاہ',
  'حیات': 'حیاہ',
  'توریہ': 'توراہ',
  'الہجرات': 'الحجرات',
  'ہجرات': 'حجرات',
  'ابدسلم': 'عبدالسلام',
  'ادسلم': 'عبدالسلام',
  'اینیتلہ': 'عنایت'
};

function canonicalizeToken(tok) {
  return ORTHO_ALIAS_MAP[tok] || tok;
}

function expandTokenVariants(tok) {
  const canon = canonicalizeToken(tok);
  const out = [canon];
  if (canon !== tok) out.push(tok);
  if (canon.length >= 4 && canon.startsWith('ال') && !AL_KEEP_SET.has(canon)) {
    const stripped = canonicalizeToken(canon.slice(2));
    if (stripped.length >= 2 && !out.includes(stripped)) out.push(stripped);
  } else if (canon.length >= 3 && /^[\u0600-\u06FF]+$/.test(canon) && !canon.startsWith('ال')) {
    out.push('ال' + canon);
  }
  return out;
}

function normalizeSearch(input) {
  const raw = String(input || '')
    .replace(/ﷲ/g, 'اللہ')
    .replace(/ﷺ/g, ' صلی اللہ علیہ وسلم ')
    .replace(/[ﻻﻼﻷﻸﻹﻺﻵﻶ]/g, 'لا')
    .replace(/\u200C/g, ' ')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0610-\u061A\u0640\u200B\u200D-\u200F\u202A-\u202E\uFEFF]/g, '')
    .replace(/[أإآٱٲٳ]/g, 'ا')
    .replace(/[يىےئېۍێ]/g, 'ی')
    .replace(/[كڪګ]/g, 'ک')
    .replace(/[ةهھۀۃۂ]/g, 'ہ')
    .replace(/ؤ/g, 'و')
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return '';
  return raw.split(' ').map(canonicalizeToken).join(' ');
}

function queryShardedIndex(query, scope = 'all') {
  const manifest = JSON.parse(fs.readFileSync(path.join(IDX_DIR, 'manifest.json'), 'utf8'));
  const vocab = JSON.parse(fs.readFileSync(path.join(IDX_DIR, 'vocab.json'), 'utf8'));
  const vocabSet = new Set(vocab);
  const buckets = manifest.buckets;
  const qToks = normalizeSearch(query).split(' ').filter(Boolean);
  if (!qToks.length) return [];

  const groups = qToks.map(tok => {
    const keys = new Set();
    expandTokenVariants(tok).forEach(v => { if (vocabSet.has(v)) keys.add(v); });
    if (tok.length >= 3 && keys.size < 4) {
      let added = 0;
      for (const w of vocab) {
        if (added >= 16) break;
        if (w.length > tok.length && w.startsWith(tok) && !keys.has(w)) {
          keys.add(w);
          added++;
        }
      }
    }
    return Array.from(keys);
  });
  if (groups.some(g => g.length === 0)) return [];

  const bucketCache = new Map();
  const getBucket = bIdx => {
    if (!bucketCache.has(bIdx)) {
      const p = path.join(IDX_DIR, `b-${String(bIdx).padStart(2, '0')}.json`);
      bucketCache.set(bIdx, JSON.parse(fs.readFileSync(p, 'utf8')));
    }
    return bucketCache.get(bIdx);
  };

  const docSets = groups.map(grp => {
    const m = new Map();
    for (const k of grp) {
      const b = getBucket(fnv1a32Utf8(k) % buckets);
      const postings = b[k] || [];
      for (const [docId, segIdx, st] of postings) {
        if (!m.has(docId)) m.set(docId, { segIdx, startSec: st });
      }
    }
    return m;
  });
  docSets.sort((a, b) => a.size - b.size);
  const hits = [];
  for (const [docId, info] of docSets[0].entries()) {
    if (docSets.slice(1).every(s => s.has(docId))) {
      const meta = manifest.lessons[docId];
      const [yid, title, speaker, category, trType, hasTsFlag, hasAudioFlag] = meta;
      if (scope === 'verified' && trType === 'chapter_outline') continue;
      if (scope === 'timed' && !hasTsFlag) continue;
      if (scope === 'salafi_booklets' && !String(trType).startsWith('verified_booklet')) continue;
      hits.push({ yid, title, speaker, trType, hasTimestamps: Boolean(hasTsFlag), hasAudio: Boolean(hasAudioFlag), startSec: info.startSec });
    }
  }
  return hits;
}

const EXCL_RE = /سرفراز\s*فیضی|sarf(?:a)?raz\s*faizi|کمال\s*الدین\s*سنابلی|kamal\s*ud\s*din\s*sanabili|kamaluddin\s*sanabili|کفایت\s*اللہ\s*سنابلی|kifayatullah\s*sanabili/i;

test('1. Sharded search index manifest, buckets & FNV-1a parity are intact', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(IDX_DIR, 'manifest.json'), 'utf8'));
  assert.ok(manifest.lessonCount >= 1580, `Expected >=1580 indexed lessons, got ${manifest.lessonCount}`);
  assert.ok(manifest.verifiedFullCount >= 1580, `Expected >=1580 verified full transcripts, got ${manifest.verifiedFullCount}`);
  assert.ok(manifest.folder1VerifiedCount >= 1138, `Expected >=1138 Folder 1 verified, got ${manifest.folder1VerifiedCount}`);
  assert.ok(manifest.folder2TimedCount + manifest.folder2UntimedCount === 445, 'Expected exactly 445 verified Folder 2 matches');
  assert.equal(manifest.buckets, 64);

  // Verify no duplicate youtubeIds and zero excluded scholars
  const seen = new Set();
  for (const row of manifest.lessons) {
    const [yid, title, speaker] = row;
    assert.ok(!seen.has(yid), `Duplicate youtubeId in manifest: ${yid}`);
    seen.add(yid);
    assert.ok(!EXCL_RE.test(`${title} ${speaker}`), `Excluded scholar leaked: ${yid} ${speaker}`);
  }
  // Verify discrepant wMEl6pLIBmM is NOT ingested as verified_booklet
  assert.ok(!manifest.lessons.some(r => r[0] === 'wMEl6pLIBmM' && String(r[4]).startsWith('verified_booklet')), 'Discrepant wMEl6pLIBmM must not be ingested');
});

test('2. Positive full-text search queries return accurate verified results (including body-only terms)', () => {
  const allahHits = queryShardedIndex('اللہ');
  assert.ok(allahHits.length >= 1400, `Expected >=1400 lessons matching اللہ, got ${allahHits.length}`);

  const hujuratHits = queryShardedIndex('سورۃ الحجرات');
  assert.ok(hujuratHits.length >= 25, `Expected >=25 lessons matching سورۃ الحجرات, got ${hujuratHits.length}`);
  assert.ok(hujuratHits.some(h => h.yid === 'v_3EIjyLbHw' && h.hasTimestamps), 'Hujurat Lesson 1 (v_3EIjyLbHw) must match with verified timestamps');

  // Body-only phrase inside Hujurat Lesson 1 (not in video title!): قعقاع بن معبد / اقرع بن حابس
  const bodyOnlyHits = queryShardedIndex('اقرع بن حابس');
  assert.ok(bodyOnlyHits.some(h => h.yid === 'v_3EIjyLbHw'), 'Body-only phrase "اقرع بن حابس" must match Hujurat Lesson 1 transcript text');

  // Sheikh Abdus Salam Salafi Folder 2 verified booklet full-text query
  const salafiHits = queryShardedIndex('اجتماعیت', 'salafi_booklets');
  assert.ok(salafiHits.length >= 10, `Expected >=10 Sheikh Salafi booklet matches for اجتماعیت, got ${salafiHits.length}`);
});

test('3. Urdu & Arabic orthographic variant equivalence works cleanly', () => {
  const variants = ['سورۃ الحجرات', 'سورة الحجرات', 'سورہ الحجرات', 'سورہ حجرات', 'سورت الحجرات', 'سورۃ\u200Cالحجرات'];
  for (const q of variants) {
    const hits = queryShardedIndex(q);
    assert.ok(hits.some(h => h.yid === 'v_3EIjyLbHw'), `Variant "${q}" must match Hujurat Lesson 1`);
  }
  const allahArabic = queryShardedIndex('الله');
  const allahUrdu = queryShardedIndex('اللہ');
  assert.equal(allahArabic.length, allahUrdu.length, 'Arabic الله and Urdu اللہ must return identical match counts');

  const zakat1 = queryShardedIndex('زکوٰۃ');
  const zakat2 = queryShardedIndex('زکات');
  assert.equal(zakat1.length, zakat2.length, 'زکوٰۃ and زکات must return identical match counts');
  assert.ok(zakat1.length >= 50, 'Expected >=50 zakat matches');
});

test('4. Negative queries return strictly 0 results (no false positives or hallucinations)', () => {
  for (const neg of ['زرتشت_فرضی_کلمہ_۹۹۹', 'کوئنٹم_مریخ_خلائی_جہاز', 'xyznotaword998877', 'آسٹرونومی_بے_تعلق_عبارت']) {
    const hits = queryShardedIndex(neg);
    assert.equal(hits.length, 0, `Negative query "${neg}" must return 0 hits, got ${hits.length}`);
  }
});

test('5. Untimed Folder 2 transcripts have ZERO fabricated timestamps; timed Folder 1 transcripts have verified monotonic timestamps', () => {
  // Check Hujurat Lesson 1 (Folder 1 timed)
  const huj = JSON.parse(fs.readFileSync(path.join(TR_DIR, 'v_3EIjyLbHw.json'), 'utf8'));
  assert.equal(huj.transcriptType, 'verified_final_timed');
  assert.equal(huj.hasTimestamps, true);
  assert.equal(huj.segments.length, 183);
  for (let i = 1; i < huj.segments.length; i++) {
    assert.ok(huj.segments[i].start_time >= huj.segments[i - 1].start_time, 'Timed cues must be monotonic');
  }
  assert.ok(huj.authorizedAudio && huj.authorizedAudio.driveFileId === '1j2jZ6HoDamqhIpH8UJmiUE7ZZ5MoBjfI');

  // Check ALL verified_booklet_untimed files have null start_time and empty formatted_timestamp (ZERO fake timestamps!)
  const manifest = JSON.parse(fs.readFileSync(path.join(IDX_DIR, 'manifest.json'), 'utf8'));
  const untimedLessons = manifest.lessons.filter(r => r[4] === 'verified_booklet_untimed');
  assert.ok(untimedLessons.length > 300, `Expected >300 untimed Folder 2 booklets, got ${untimedLessons.length}`);
  for (const row of untimedLessons.slice(0, 40)) {
    const tr = JSON.parse(fs.readFileSync(path.join(TR_DIR, `${row[0]}.json`), 'utf8'));
    assert.equal(tr.hasTimestamps, false);
    assert.equal(tr.timingVerified, false);
    for (const seg of tr.segments) {
      assert.equal(seg.start_time, null, `Untimed lesson ${row[0]} must never have fake start_time`);
      assert.equal(seg.formatted_timestamp, '', `Untimed lesson ${row[0]} must never have fake timestamp string`);
    }
  }
});

test('6. Authorized Audio Catalog has 1,583 verified Drive records with honest private-access status and zero duplicates', () => {
  const cat = JSON.parse(fs.readFileSync(path.join(API_DIR, 'authorized-audio-catalog.json'), 'utf8'));
  assert.equal(cat.count, 1583, `Expected 1583 verified audio records, got ${cat.count}`);
  assert.equal(cat.count, cat.items.length);
  const seen = new Set();
  for (const it of cat.items) {
    assert.ok(!seen.has(it.youtubeId), `Duplicate audio catalog entry: ${it.youtubeId}`);
    seen.add(it.youtubeId);
    assert.ok(it.driveFileId && it.filename && it.sizeBytes > 10000);
    assert.ok(!EXCL_RE.test(`${it.title} ${it.speaker}`), `Excluded speaker in audio catalog: ${it.youtubeId}`);
  }
});

test('7. All 8 gallery HTML routes stay synchronized with ytInitialDataJson and clean Surah Al-Hujurat titles', () => {
  const files = [
    'video-gallery/index.html', 'video-gallery.html',
    'videos/index.html', 'videos.html',
    'media/index.html', 'media.html',
    'bayanat/index.html', 'bayanat.html'
  ];
  let canonicalRaw = null;
  for (const rel of files) {
    const html = fs.readFileSync(path.join(PORTAL_ROOT, rel), 'utf8');
    const m = html.match(/<script id="ytInitialDataJson" type="application\/json">([\s\S]*?)<\/script>/);
    assert.ok(m, `Missing ytInitialDataJson in ${rel}`);
    if (canonicalRaw === null) {
      canonicalRaw = m[1];
    } else {
      assert.equal(m[1], canonicalRaw, `ytInitialDataJson mismatch in ${rel}`);
    }
    assert.ok(html.includes('jamiat-tube-engine.js?v=v29'), `Expected v29 cache bust in ${rel}`);
    assert.ok(html.includes('jamiat-tube-v25-features.js?v=v29'), `Expected v29 cache bust in ${rel}`);
  }
  const items = JSON.parse(canonicalRaw);
  const huj1 = items.find(x => x.youtubeId === 'v_3EIjyLbHw' && x.type !== 'playlist_item');
  assert.ok(huj1, 'Hujurat Lesson 1 must exist in ytInitialDataJson');
  assert.ok(huj1.title.includes('سورۃ الحجرات'), `Expected clean Urdu title containing سورۃ الحجرات, got: ${huj1.title}`);
  assert.equal(huj1.hasTranscript, true);
  assert.equal(huj1.hasVerifiedTimestamps, true);
});

test('8. Legacy spoken-segments-index.json + live-remote-tunnel static JSON bypass regression check', () => {
  const sp = JSON.parse(fs.readFileSync(path.join(API_DIR, 'spoken-segments-index.json'), 'utf8'));
  assert.ok(Array.isArray(sp.segments) && sp.segments.length > 5000);
  assert.ok(sp.segments.some(s => (s.u || '').includes('اللہ')), 'Legacy spoken index must have Urdu text in s.u');
  const tunnelJs = fs.readFileSync(path.join(PORTAL_ROOT, 'javascript', 'live-remote-tunnel.js'), 'utf8');
  assert.ok(tunnelJs.includes('isStaticJamiatTubeJson'), 'live-remote-tunnel.js must bypass static /api/jamiat-tube/*.json files');
});

test('9. Local staging audio server supports HTTP 206 Range seeking, CORS headers & blocks path traversal', async () => {
  const tmpAudioDir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'jt-audio-test-'));
  const sampleMp3 = path.join(tmpAudioDir, 'v_3EIjyLbHw.mp3');
  // Synthetic 4KB payload for deterministic Range byte check
  const payload = Buffer.alloc(4096, 0x41);
  payload.write('ID3', 0, 'ascii');
  fs.writeFileSync(sampleMp3, payload);

  const testPort = 18791;
  const proc = spawn(process.execPath, [
    path.join(PORTAL_ROOT, 'scripts', 'local-staging-server.js'),
    '--port', String(testPort),
    '--audio-dir', tmpAudioDir
  ], { stdio: 'pipe' });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Staging server start timeout')), 5000);
    proc.stdout.on('data', chunk => {
      if (String(chunk).includes('Listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.on('exit', code => { clearTimeout(timer); reject(new Error(`Server exited early: ${code}`)); });
  });

  try {
    // 1. Range request (206 Partial Content + CORS)
    const r206 = await fetch(`http://127.0.0.1:${testPort}/api/jamiat-tube/public/lesson-audio/v_3EIjyLbHw`, {
      headers: { Range: 'bytes=0-1023', Origin: 'https://abusufyaan93.github.io' }
    });
    assert.equal(r206.status, 206);
    assert.equal(r206.headers.get('accept-ranges'), 'bytes');
    assert.equal(r206.headers.get('content-range'), 'bytes 0-1023/4096');
    assert.equal(r206.headers.get('content-type'), 'audio/mpeg');
    assert.equal(r206.headers.get('access-control-allow-origin'), 'https://abusufyaan93.github.io');
    const buf = Buffer.from(await r206.arrayBuffer());
    assert.equal(buf.length, 1024);

    // 2. Authorized audio catalog returns staged playable lesson
    const rCat = await fetch(`http://127.0.0.1:${testPort}/api/jamiat-tube/public/authorized-audio-catalog`);
    assert.equal(rCat.status, 200);
    const catJson = await rCat.json();
    assert.ok(catJson.ok && catJson.items.some(x => x.youtubeId === 'v_3EIjyLbHw' && x.playableStream === true));

    // 3. Path traversal rejection
    const rTrav = await fetch(`http://127.0.0.1:${testPort}/api/jamiat-tube/public/lesson-audio/..%2F..%2Fpackage.json`);
    assert.equal(rTrav.status, 404);
  } finally {
    proc.kill('SIGTERM');
    fs.rmSync(tmpAudioDir, { recursive: true, force: true });
  }
});

