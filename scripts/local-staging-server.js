/**
 * Local Staging Preview & QA Server for Jamiat Tube (Isolated Branch)
 *
 * Serves the static portal AND provides a strict, path-traversal-safe,
 * HTTP 206 Partial Content (Accept-Ranges: bytes) + CORS audio streaming
 * endpoint for verified authorized audio files staged locally for QA.
 *
 * Usage:
 *   node scripts/local-staging-server.js --port 8787 --audio-dir /path/to/staged/audio
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = args.indexOf(flag);
  return (idx !== -1 && args[idx + 1]) ? args[idx + 1] : fallback;
}

const PORT = Number(getArg('--port', process.env.JT_STAGING_PORT || '8787'));
const HOST = getArg('--host', '127.0.0.1');
const ROOT = path.resolve(__dirname, '..');
const AUDIO_DIR = path.resolve(getArg('--audio-dir', process.env.JT_STAGING_AUDIO_DIR || path.join(ROOT, '.staging_audio')));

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

function loadStaticAudioCatalog() {
  const p = path.join(ROOT, 'api', 'jamiat-tube', 'authorized-audio-catalog.json');
  if (!fs.existsSync(p)) return [];
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    return Array.isArray(j.items) ? j.items : [];
  } catch (_) {
    return [];
  }
}

function findStagedAudioFile(ytOrVideoId) {
  const cleanId = String(ytOrVideoId || '').replace(/^yt-auto-vid-/, '').trim();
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
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, Content-Type');
}

function streamAudioWithRange(req, res, filePath, ext) {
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
    if (!m) {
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
      'Content-Length': chunkSize
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, { 'Content-Length': total });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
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

  // Staging health endpoint
  if (pathname === '/api/jamiat-tube/health') {
    setCorsHeaders(req, res);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, mode: 'local_staging_qa', audioDirExists: fs.existsSync(AUDIO_DIR) }));
    return;
  }

  // Staging authorized audio catalog (returns playable URLs ONLY for verified staged audio files!)
  if (pathname === '/api/jamiat-tube/public/authorized-audio-catalog') {
    setCorsHeaders(req, res);
    const catalog = loadStaticAudioCatalog();
    const playable = [];
    for (const item of catalog) {
      const found = findStagedAudioFile(item.youtubeId);
      if (found) {
        playable.push(Object.assign({}, item, {
          playableStream: true,
          accessStatus: 'staging_local_verified_stream',
          authorizedAudioUrl: `/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(item.youtubeId)}`,
          audioStreamUrl: `/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(item.youtubeId)}`
        }));
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, count: playable.length, items: playable }));
    return;
  }

  // Staging per-lesson extras
  const extrasMatch = pathname.match(/^\/api\/jamiat-tube\/public\/video\/([^/]+)\/extras$/);
  if (extrasMatch) {
    setCorsHeaders(req, res);
    const found = findStagedAudioFile(extrasMatch[1]);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      ok: true,
      authorizedAudioUrl: found ? `/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(found.youtubeId)}` : '',
      comments: [],
      bookmarks: []
    }));
    return;
  }

  // Authorized audio Range-capable stream endpoint
  const audioMatch = pathname.match(/^\/api\/jamiat-tube\/public\/lesson-audio\/([^/]+)$/);
  if (audioMatch) {
    const found = findStagedAudioFile(audioMatch[1]);
    if (!found) {
      setCorsHeaders(req, res);
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, code: 'AUDIO_NOT_STAGED', message: 'Staged authorized audio not found' }));
      return;
    }
    streamAudioWithRange(req, res, found.filePath, found.ext);
    return;
  }

  // Static portal files (strictly rooted inside ROOT)
  if (pathname === '/') pathname = '/index.html';
  let filePath = path.resolve(ROOT, '.' + pathname);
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
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`[JamiatTubeStaging] Listening at http://${HOST}:${PORT} (audioDir=${AUDIO_DIR})`);
});
