/**
 * Local Staging Preview & Live Google Drive Audio Streaming Server for Jamiat Tube
 *
 * Serves the static portal AND mounts `drive-audio-stream-engine.js` in-process so a single
 * daemon on port 8787 live-streams all 1,583+ verified Google Drive audio files directly from
 * Google Drive with HTTP 206 Partial Content (`Accept-Ranges: bytes`), L1 64 MiB RAM Head-LRU,
 * L2 512 MiB Bounded Temp-LRU, Single-Flight coalescing, `?prewarm=1`, CORS, and
 * `Cross-Origin-Resource-Policy: cross-origin` — while also honoring `--audio-dir` local staged
 * file overrides for deterministic offline unit tests.
 *
 * Usage:
 *   node scripts/local-staging-server.js --port 8787
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createDriveAudioStreamEngine } = require('./drive-audio-stream-engine');

const args = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const PORT = Number(getArg('--port', process.env.JT_STAGING_PORT || '8787'));
const HOST = getArg('--host', '127.0.0.1');
const ROOT = path.resolve(__dirname, '..');
const AUDIO_DIR = path.resolve(getArg('--audio-dir', process.env.JT_STAGING_AUDIO_DIR || path.join(ROOT, '.staging_audio')));

const driveEngine = createDriveAudioStreamEngine({
  portalRoot: ROOT,
  maxRamHeadEntries: Number(getArg('--max-head-entries', '256')),
  maxTempDiskMb: Number(getArg('--max-disk-mb', '512'))
});

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.vtt': 'text/vtt; charset=utf-8',
  '.srt': 'application/x-subrip; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function findStagedAudioFile(ytOrVideoId) {
  const raw = String(ytOrVideoId || '').trim();
  if (!raw || raw.includes('/') || raw.includes('\\') || raw.includes('..')) return null;
  const cleanId = raw.replace(/^yt-auto-(?:vid|reel)-/, '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(cleanId)) return null;
  if (!fs.existsSync(AUDIO_DIR)) return null;
  for (const ext of ['.mp3', '.m4a', '.ogg', '.wav']) {
    const cand = path.resolve(AUDIO_DIR, `${cleanId}${ext}`);
    if (cand.startsWith(AUDIO_DIR + path.sep) && fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return { filePath: cand, ext, youtubeId: cleanId };
    }
  }
  return null;
}

function setCorsHeaders(req, res) {
  driveEngine.applyAudioCorsAndCorpHeaders(req, res);
}

function streamStagedFileWithRange(req, res, filePath, ext) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const contentType = MIME_TYPES[ext] || 'audio/mpeg';
  setCorsHeaders(req, res);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=3600');

  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (!m || (m[1] === '' && m[2] === '')) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    const start = m[1] === '' ? Math.max(0, total - Number(m[2])) : Number(m[1]);
    const end = m[2] === '' ? total - 1 : Math.min(total - 1, Number(m[2]));
    if (isNaN(start) || isNaN(end) || start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': chunkSize,
      'X-JT-Audio-Cache': 'LOCAL_STAGED_FILE'
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const rs = fs.createReadStream(filePath, { start, end });
    rs.on('error', () => { if (!res.writableEnded) res.destroy(); });
    req.on('close', () => { if (!rs.destroyed) rs.destroy(); });
    rs.pipe(res);
    return;
  }

  res.writeHead(200, { 'Content-Length': total, 'X-JT-Audio-Cache': 'LOCAL_STAGED_FILE' });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const rs = fs.createReadStream(filePath);
  rs.on('error', () => { if (!res.writableEnded) res.destroy(); });
  req.on('close', () => { if (!rs.destroyed) rs.destroy(); });
  rs.pipe(res);
}

const server = http.createServer((req, res) => {
  const baseOrigin = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || `${HOST}:${PORT}`}`;
  const parsed = new URL(req.url || '/', baseOrigin);
  let pathname;
  try {
    pathname = decodeURIComponent(parsed.pathname);
  } catch (_) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (req.method === 'OPTIONS') {
    setCorsHeaders(req, res);
    res.writeHead(204);
    res.end();
    return;
  }

  // 1. Health & Drive Audio Telemetry endpoint
  if (pathname === '/api/jamiat-tube/health') {
    setCorsHeaders(req, res);
    const telemetry = driveEngine.getHealthTelemetry();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      JSON.stringify(
        Object.assign({}, telemetry, {
          mode: 'local_staging_plus_live_drive_stream',
          audioDirExists: fs.existsSync(AUDIO_DIR)
        })
      )
    );
    return;
  }

  // 2. Authorized Audio Catalog: returns ALL 1,583+ Google Drive audio lessons as playable streams
  //    (plus marks any local `--audio-dir` override as `staging_local_verified_stream`).
  if (pathname === '/api/jamiat-tube/public/authorized-audio-catalog') {
    setCorsHeaders(req, res);
    const isCrossOrigin =
      parsed.searchParams.get('abs') === '1' ||
      (req.headers.origin && req.headers.origin !== baseOrigin);
    const prefix = isCrossOrigin ? baseOrigin : '';
    const items = driveEngine.getPlayableCatalogItems(prefix).map(item => {
      const staged = findStagedAudioFile(item.youtubeId);
      if (staged) {
        return Object.assign({}, item, {
          playableStream: true,
          accessStatus: 'staging_local_verified_stream'
        });
      }
      return item;
    });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, count: items.length, liveStreamBase: baseOrigin, items }));
    return;
  }

  // 3. Per-lesson extras (resolves local staged file first, then live Google Drive audio stream)
  const extrasMatch = pathname.match(/^\/api\/jamiat-tube\/public\/video\/([^/]+)\/extras$/);
  if (extrasMatch) {
    setCorsHeaders(req, res);
    const rawId = extrasMatch[1];
    const staged = findStagedAudioFile(rawId);
    const driveHit = staged ? null : driveEngine.resolveCatalogEntry(rawId);
    const resolvedYt = staged ? staged.youtubeId : driveHit ? driveHit.youtubeId : '';
    const isCrossOrigin = req.headers.origin && req.headers.origin !== baseOrigin;
    const prefix = isCrossOrigin ? baseOrigin : '';
    const authorizedAudioUrl = resolvedYt
      ? `${prefix}/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(resolvedYt)}`
      : '';

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      JSON.stringify({
        ok: true,
        authorizedAudioUrl,
        hasAuthorizedAudio: Boolean(resolvedYt),
        comments: [],
        bookmarks: []
      })
    );
    return;
  }

  // 4. Range-capable lesson audio stream (local staged override -> live on-demand Google Drive stream!)
  const audioMatch = pathname.match(/^\/api\/jamiat-tube\/public\/lesson-audio\/([^/]+)$/);
  if (audioMatch) {
    const rawId = audioMatch[1];
    const staged = findStagedAudioFile(rawId);
    if (staged) {
      if (parsed.searchParams.get('prewarm') === '1') {
        setCorsHeaders(req, res);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, prewarm: 'staged_local', youtubeId: staged.youtubeId }));
        return;
      }
      streamStagedFileWithRange(req, res, staged.filePath, staged.ext);
      return;
    }
    driveEngine.handleLessonAudioStream(req, res, rawId, parsed.searchParams);
    return;
  }

  // 5. Static portal files (strictly rooted inside ROOT)
  let relPath = pathname === '/' ? '/index.html' : pathname;
  if (relPath.startsWith('/subai-jamiat-portal/')) {
    relPath = relPath.slice('/subai-jamiat-portal'.length) || '/index.html';
  }
  let filePath = path.resolve(ROOT, '.' + relPath);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  } else if (!fs.existsSync(filePath) && fs.existsSync(filePath + '.html')) {
    filePath = filePath + '.html';
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (pathname === '/api/jamiat-tube/auth/me') {
        setCorsHeaders(req, res);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(req.method === 'HEAD' ? '' : JSON.stringify({ ok: true, authenticated: false, user: null }));
        return;
      }
      if (/^\/api\/jamiat-tube\/(?:public\/published|courses|community|fawaid|clips|istifta|comments|notifications|submissions)(?:\/|$)/.test(pathname)) {
        setCorsHeaders(req, res);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(
          req.method === 'HEAD'
            ? ''
            : JSON.stringify({
                ok: true,
                items: [],
                published: [],
                submissions: [],
                courses: [],
                posts: [],
                announcements: [],
                polls: [],
                clips: [],
                questions: [],
                istifta: [],
                fawaid: [],
                comments: [],
                notifications: [],
                unreadCount: 0
              })
        );
        return;
      }
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const ctype = MIME_TYPES[ext] || 'application/octet-stream';
  setCorsHeaders(req, res);
  res.writeHead(200, { 'Content-Type': ctype, 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const rs = fs.createReadStream(filePath);
  rs.on('error', () => { if (!res.writableEnded) res.destroy(); });
  req.on('close', () => { if (!rs.destroyed) rs.destroy(); });
  rs.pipe(res);
});

server.listen(PORT, HOST, () => {
  const h = driveEngine.getHealthTelemetry();
  console.log(
    `[JamiatTubeStaging] Listening at http://${HOST}:${PORT} (audioDir=${AUDIO_DIR}, driveCatalog=${h.catalogLessonsIndexed}, driver=${h.driver})`
  );
});
