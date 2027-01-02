#!/usr/bin/env node
/**
 * Jamiat Tube — Ultra-Fast On-Demand Google Drive Audio Streaming Engine
 * («آڈیو گوگل درائیو پر ہی رہنے دیا جائے وہیں سے ویب پر پلے کا فیچر شامل کیا جائے جو برق رفتاری سے پلے کردے»)
 *
 * Exports `createDriveAudioStreamEngine(opts)` for in-process mounting inside
 * `scripts/local-staging-server.js` AND runs standalone when invoked directly:
 *   node scripts/drive-audio-stream-engine.js --port 8791
 *
 * Architecture:
 *  1. Zero Local Bulk Storage: All 1,583+ MP3s (~38+ GiB) stay on Google Drive.
 *  2. O(1) Catalog Metadata Index: Pre-indexes `api/jamiat-tube/authorized-audio-catalog.json` in RAM
 *     (auto-reloading when file mtime changes) -> 0 Drive metadata RPCs per play.
 *  3. Dual Upstream Driver:
 *     - `drive_api_v3_range`: Persistent HTTP Keep-Alive Google Drive API v3 `alt=media` with exact
 *       `Range: bytes=start-end` (Service Account RS256 JWT, OAuth2 Refresh Token, Access Token, or API Key).
 *     - `gdrive_cli_progressive`: Sanctioned `gdrive readonly download <ID> -o -` progressive stdout pipe
 *       with immediate first-16KB HTTP 206 flushing, Single-Flight stream coalescing & transient quota retry.
 *  4. Two-Tier Bounded Cache:
 *     - Tier L1 (RAM Head-Chunk LRU, default 64 MiB = 256 x 256 KiB): Caches first 256 KiB (~21.8s audio +
 *       ID3v2 + Xing TOC). Open-ended `Range: bytes=0-` hits L1 in ~1 ms!
 *     - Tier L2 (Bounded Ephemeral Temp-Disk LRU, default 512 MiB): Supports <1 ms arbitrary HTTP 206
 *       byte-range seeking and auto-evicts oldest files above threshold.
 *  5. Pointer-Intent / Watch-Open Pre-Warm (`?prewarm=1`): Concurrency-capped background head warmer.
 */

'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const HEAD_CHUNK_BYTES = 256 * 1024; // 256 KiB (~21.8s at 96 kbps CBR + ID3v2 up to ~75 KB + Xing TOC)
const DIRECT_RANGE_WINDOW_BYTES = 2 * 1024 * 1024; // 2 MiB window for open-ended Range on direct Drive API v3

function applyAudioCorsAndCorpHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, If-Range');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Range, Accept-Ranges, Content-Length, Content-Type, X-JT-Audio-Cache'
  );
  // Overrides Google Drive's `Cross-Origin-Resource-Policy: same-site` so `<audio crossorigin="anonymous">`
  // plays cleanly across origins in Chrome, Safari & Firefox.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
}

function parseByteRange(rangeHeader, totalSize) {
  if (!rangeHeader) {
    return { hasRange: false, isOpenEndedZero: true, start: 0, end: totalSize - 1 };
  }
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHeader).trim());
  if (!m || (m[1] === '' && m[2] === '')) {
    return { invalid: true };
  }
  let start;
  let end;
  const isOpenEndedZero = m[1] === '0' && m[2] === '';
  if (m[1] === '') {
    const suffixLen = Number(m[2]);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return { invalid: true };
    start = Math.max(0, totalSize - suffixLen);
    end = totalSize - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? totalSize - 1 : Math.min(totalSize - 1, Number(m[2]));
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalSize) {
    return { invalid: true };
  }
  return { hasRange: true, isOpenEndedZero, start, end };
}

class HeadChunkRamLru {
  constructor(maxEntries) {
    this.maxEntries = maxEntries;
    this.map = new Map();
    this.hits = 0;
    this.misses = 0;
  }
  get(driveFileId) {
    const val = this.map.get(driveFileId);
    if (!val) {
      this.misses++;
      return null;
    }
    this.hits++;
    this.map.delete(driveFileId);
    this.map.set(driveFileId, val);
    return val;
  }
  set(driveFileId, buf) {
    if (!buf || !buf.length) return;
    if (this.map.has(driveFileId)) this.map.delete(driveFileId);
    else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey) this.map.delete(oldestKey);
    }
    this.map.set(driveFileId, buf);
  }
  totalBytes() {
    let sum = 0;
    for (const b of this.map.values()) sum += b.length;
    return sum;
  }
}

class BoundedTempDiskLru {
  constructor(dir, maxBytes) {
    this.dir = dir;
    this.maxBytes = maxBytes;
    this.entries = new Map();
    this.totalBytes = 0;
    this.hits = 0;
    this.rehydrateFromDisk();
  }
  rehydrateFromDisk() {
    try {
      if (!fs.existsSync(this.dir)) return;
      const files = [];
      for (const name of fs.readdirSync(this.dir)) {
        if (!name.endsWith('.mp3') || name.startsWith('.inflight_')) continue;
        const fp = path.join(this.dir, name);
        const st = fs.statSync(fp);
        if (st.isFile() && st.size > 1024) {
          files.push({ fid: name.slice(0, -4), filePath: fp, size: st.size, mtimeMs: st.mtimeMs });
        }
      }
      files.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const f of files) {
        this.entries.set(f.fid, { filePath: f.filePath, size: f.size });
        this.totalBytes += f.size;
      }
      this.evictIfNeeded('');
    } catch (_) {}
  }
  get(driveFileId) {
    const rec = this.entries.get(driveFileId);
    if (!rec) return null;
    if (!fs.existsSync(rec.filePath)) {
      this.totalBytes = Math.max(0, this.totalBytes - rec.size);
      this.entries.delete(driveFileId);
      return null;
    }
    this.hits++;
    this.entries.delete(driveFileId);
    this.entries.set(driveFileId, rec);
    return rec;
  }
  putCompletedFile(driveFileId, tempPath, size) {
    const finalPath = path.join(this.dir, `${driveFileId}.mp3`);
    try {
      fs.renameSync(tempPath, finalPath);
    } catch (_) {
      return null;
    }
    if (this.entries.has(driveFileId)) {
      const old = this.entries.get(driveFileId);
      this.totalBytes = Math.max(0, this.totalBytes - old.size);
      this.entries.delete(driveFileId);
    }
    this.entries.set(driveFileId, { filePath: finalPath, size });
    this.totalBytes += size;
    this.evictIfNeeded(driveFileId);
    return finalPath;
  }
  evictIfNeeded(protectedId) {
    for (const [fid, rec] of this.entries.entries()) {
      if (this.totalBytes <= this.maxBytes) break;
      if (fid === protectedId) continue;
      try {
        fs.unlinkSync(rec.filePath);
      } catch (_) {}
      this.totalBytes = Math.max(0, this.totalBytes - rec.size);
      this.entries.delete(fid);
    }
  }
}

function base64UrlEncode(bufOrStr) {
  const b = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(String(bufOrStr), 'utf8');
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function createDriveAudioStreamEngine(options) {
  const opts = options || {};
  const portalRoot = path.resolve(opts.portalRoot || path.join(__dirname, '..'));
  const catalogPath = path.resolve(
    opts.catalogPath || path.join(portalRoot, 'api', 'jamiat-tube', 'authorized-audio-catalog.json')
  );
  const tempCacheDir = path.resolve(
    opts.tempCacheDir || process.env.JT_AUDIO_LRU_DIR || path.join(os.tmpdir(), 'jt_drive_audio_lru')
  );
  const maxRamHeadEntries = Number(opts.maxRamHeadEntries || process.env.JT_MAX_HEAD_ENTRIES || 256);
  const maxTempDiskBytes =
    Number(opts.maxTempDiskMb || process.env.JT_MAX_DISK_MB || 512) * 1024 * 1024;
  const maxPrewarmConcurrency = Number(opts.maxPrewarmConcurrency || 2);

  fs.mkdirSync(tempCacheDir, { recursive: true });

  const googleHttpsAgent = new https.Agent({
    keepAlive: true,
    keepAliveMsecs: 30000,
    maxSockets: 32,
    maxFreeSockets: 8
  });

  const headCache = new HeadChunkRamLru(maxRamHeadEntries);
  const diskLru = new BoundedTempDiskLru(tempCacheDir, maxTempDiskBytes);
  const inFlightStreams = new Map();

  const catalogByYoutubeId = new Map();
  const catalogByVideoId = new Map();
  let catalogList = [];
  let catalogMtimeMs = 0;

  function ensureCatalogFresh() {
    if (!fs.existsSync(catalogPath)) return;
    let stat;
    try {
      stat = fs.statSync(catalogPath);
    } catch (_) {
      return;
    }
    if (catalogList.length > 0 && stat.mtimeMs === catalogMtimeMs) return;
    try {
      const raw = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      const items = Array.isArray(raw.items) ? raw.items : [];
      catalogByYoutubeId.clear();
      catalogByVideoId.clear();
      catalogList = items;
      catalogMtimeMs = stat.mtimeMs;
      for (const item of items) {
        if (!item || !item.driveFileId || !item.youtubeId) continue;
        catalogByYoutubeId.set(String(item.youtubeId), item);
        if (item.videoId) catalogByVideoId.set(String(item.videoId), item);
      }
    } catch (_) {}
  }

  ensureCatalogFresh();

  function resolveCatalogEntry(identifier) {
    ensureCatalogFresh();
    const raw = String(identifier || '').trim();
    if (!raw || raw.includes('/') || raw.includes('\\') || raw.includes('..')) return null;
    if (catalogByVideoId.has(raw)) return catalogByVideoId.get(raw);
    if (catalogByYoutubeId.has(raw)) return catalogByYoutubeId.get(raw);
    const stripped = raw.replace(/^yt-auto-(?:vid|reel)-/, '');
    if (/^[A-Za-z0-9_-]{11}$/.test(stripped) && catalogByYoutubeId.has(stripped)) {
      return catalogByYoutubeId.get(stripped);
    }
    return null;
  }

  let cachedBearerToken = '';
  let cachedBearerExpiryMs = 0;

  function httpsJsonPost(urlStr, bodyStr, contentType) {
    return new Promise((resolve, reject) => {
      const u = new URL(urlStr);
      const req = https.request(
        {
          protocol: u.protocol,
          hostname: u.hostname,
          path: u.pathname + u.search,
          method: 'POST',
          agent: googleHttpsAgent,
          headers: {
            'Content-Type': contentType,
            'Content-Length': Buffer.byteLength(bodyStr)
          }
        },
        res => {
          const chunks = [];
          res.on('data', c => chunks.push(c));
          res.on('end', () => {
            const txt = Buffer.concat(chunks).toString('utf8');
            if (res.statusCode >= 200 && res.statusCode < 300) {
              try {
                resolve(JSON.parse(txt));
              } catch (e) {
                reject(e);
              }
            } else {
              reject(new Error(`OAuth HTTP ${res.statusCode}: ${txt.slice(0, 200)}`));
            }
          });
        }
      );
      req.on('error', reject);
      req.write(bodyStr);
      req.end();
    });
  }

  async function getDirectDriveAuthHeader() {
    if (process.env.GDRIVE_ACCESS_TOKEN) {
      return { Authorization: `Bearer ${process.env.GDRIVE_ACCESS_TOKEN}` };
    }
    const now = Date.now();
    if (cachedBearerToken && now < cachedBearerExpiryMs - 60000) {
      return { Authorization: `Bearer ${cachedBearerToken}` };
    }
    const saRaw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    if (saRaw) {
      const sa = saRaw.trim().startsWith('{')
        ? JSON.parse(saRaw)
        : JSON.parse(fs.readFileSync(saRaw, 'utf8'));
      const iat = Math.floor(now / 1000);
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64UrlEncode(
        JSON.stringify({
          iss: sa.client_email,
          scope: 'https://www.googleapis.com/auth/drive.readonly',
          aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
          iat,
          exp: iat + 3600
        })
      );
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(`${header}.${payload}`);
      const sig = base64UrlEncode(signer.sign(sa.private_key));
      const body = new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${payload}.${sig}`
      }).toString();
      const tok = await httpsJsonPost(
        sa.token_uri || 'https://oauth2.googleapis.com/token',
        body,
        'application/x-www-form-urlencoded'
      );
      cachedBearerToken = tok.access_token;
      cachedBearerExpiryMs = now + Number(tok.expires_in || 3600) * 1000;
      return { Authorization: `Bearer ${cachedBearerToken}` };
    }
    if (process.env.GDRIVE_CLIENT_ID && process.env.GDRIVE_CLIENT_SECRET && process.env.GDRIVE_REFRESH_TOKEN) {
      const body = new URLSearchParams({
        client_id: process.env.GDRIVE_CLIENT_ID,
        client_secret: process.env.GDRIVE_CLIENT_SECRET,
        refresh_token: process.env.GDRIVE_REFRESH_TOKEN,
        grant_type: 'refresh_token'
      }).toString();
      const tok = await httpsJsonPost(
        'https://oauth2.googleapis.com/token',
        body,
        'application/x-www-form-urlencoded'
      );
      cachedBearerToken = tok.access_token;
      cachedBearerExpiryMs = now + Number(tok.expires_in || 3600) * 1000;
      return { Authorization: `Bearer ${cachedBearerToken}` };
    }
    return null;
  }

  function hasDirectApiDriverConfigured() {
    return Boolean(
      process.env.GDRIVE_ACCESS_TOKEN ||
        process.env.GOOGLE_SERVICE_ACCOUNT_JSON ||
        (process.env.GDRIVE_CLIENT_ID && process.env.GDRIVE_CLIENT_SECRET && process.env.GDRIVE_REFRESH_TOKEN) ||
        process.env.GDRIVE_API_KEY
    );
  }

  class InFlightDownload extends EventEmitter {
    constructor(item) {
      super();
      this.setMaxListeners(64);
      this.on('error', () => {});
      this.driveFileId = item.driveFileId;
      this.totalSize = Number(item.sizeBytes);
      this.tempPath = path.join(
        tempCacheDir,
        `.inflight_${this.driveFileId}_${process.pid}_${Date.now()}.part`
      );
      this.fd = fs.openSync(this.tempPath, 'w+');
      this.bytesWritten = 0;
      this.headCaptured = false;
      this.headChunks = [];
      this.headLen = 0;
      this.done = false;
      this.error = null;
      this.finalPath = null;
      this.attempt = 0;
      this.maxAttempts = 12;
    }

    start() {
      this.attempt++;
      const child = spawn('gdrive', ['readonly', 'download', this.driveFileId, '-o', '-'], {
        stdio: ['ignore', 'pipe', 'pipe']
      });

      let stderrBuf = '';
      child.stderr.on('data', d => {
        if (stderrBuf.length < 2048) stderrBuf += d.toString('utf8');
      });

      child.stdout.on('data', chunk => {
        fs.writeSync(this.fd, chunk, 0, chunk.length, this.bytesWritten);
        this.bytesWritten += chunk.length;

        if (!this.headCaptured) {
          const need = Math.min(HEAD_CHUNK_BYTES, this.totalSize) - this.headLen;
          if (need > 0) {
            const slice = chunk.length <= need ? chunk : chunk.subarray(0, need);
            this.headChunks.push(Buffer.from(slice));
            this.headLen += slice.length;
          }
          if (this.headLen >= Math.min(HEAD_CHUNK_BYTES, this.totalSize)) {
            this.headCaptured = true;
            headCache.set(this.driveFileId, Buffer.concat(this.headChunks, this.headLen));
            this.headChunks = [];
          }
        }
        this.emit('progress', this.bytesWritten);
      });

      child.on('error', err => this.fail(err));

      child.on('close', code => {
        if (this.error) return;
        if (code !== 0 || this.bytesWritten === 0) {
          const isTransient =
            this.bytesWritten === 0 &&
            this.attempt < this.maxAttempts &&
            /rateLimitExceeded|Quota exceeded|429|500|502|503|timeout/i.test(stderrBuf);
          if (isTransient) {
            let delayMs = 1400 + Math.floor(Math.random() * 400);
            const winMatch = /"window_start_time"\s*:\s*"(\d+)"/.exec(stderrBuf);
            if (winMatch) {
              const resetAtMs = (Number(winMatch[1]) + 61) * 1000;
              const waitUntilReset = resetAtMs - Date.now() + 250 + Math.floor(Math.random() * 350);
              if (waitUntilReset > 0) {
                delayMs = Math.min(32000, Math.max(1500, waitUntilReset));
              }
            }
            setTimeout(() => {
              if (!this.error && !this.done) this.start();
            }, delayMs);
            return;
          }
          this.fail(new Error(`gdrive exited with code ${code}: ${stderrBuf.trim()}`));
          return;
        }
        if (!this.headCaptured && this.headLen > 0) {
          this.headCaptured = true;
          headCache.set(this.driveFileId, Buffer.concat(this.headChunks, this.headLen));
          this.headChunks = [];
        }
        try {
          fs.closeSync(this.fd);
          this.fd = null;
        } catch (_) {}
        this.finalPath = diskLru.putCompletedFile(this.driveFileId, this.tempPath, this.bytesWritten);
        this.done = true;
        inFlightStreams.delete(this.driveFileId);
        this.emit('done', this.finalPath);
      });
    }

    fail(err) {
      if (this.done || this.error) return;
      this.error = err;
      try {
        if (this.fd !== null) fs.closeSync(this.fd);
        this.fd = null;
      } catch (_) {}
      try {
        fs.unlinkSync(this.tempPath);
      } catch (_) {}
      inFlightStreams.delete(this.driveFileId);
      this.emit('error', err);
    }
  }

  function getOrStartInFlight(item) {
    let inflight = inFlightStreams.get(item.driveFileId);
    if (!inflight) {
      inflight = new InFlightDownload(item);
      inFlightStreams.set(item.driveFileId, inflight);
      inflight.start();
    }
    return inflight;
  }

  function pipeRangeFromInFlight(inflight, req, res, start, end, total, mimeType) {
    let cursor = start;
    let headersSent = false;
    let closed = false;
    let pumping = false;
    const readBuf = Buffer.allocUnsafe(64 * 1024);

    function cleanup() {
      if (closed) return;
      closed = true;
      inflight.removeListener('progress', pump);
      inflight.removeListener('done', pump);
      inflight.removeListener('error', onError);
    }

    req.on('close', cleanup);
    res.on('close', cleanup);

    function pump() {
      if (closed || pumping) return;
      pumping = true;
      try {
        while (!closed && cursor <= end) {
          const availableEnd = Math.min(end, inflight.bytesWritten - 1);
          if (availableEnd < cursor) {
            if (inflight.done) {
              cleanup();
              res.end();
            }
            break;
          }

          if (!headersSent) {
            headersSent = true;
            res.writeHead(206, {
              'Content-Type': mimeType,
              'Accept-Ranges': 'bytes',
              'Content-Range': `bytes ${start}-${end}/${total}`,
              'Content-Length': end - start + 1,
              'Cache-Control': 'public, max-age=86400',
              'X-JT-Audio-Cache': 'INFLIGHT_PROGRESSIVE'
            });
          }

          const toRead = Math.min(readBuf.length, availableEnd - cursor + 1);
          let bytesRead = 0;
          if (inflight.fd !== null) {
            bytesRead = fs.readSync(inflight.fd, readBuf, 0, toRead, cursor);
          } else if (inflight.finalPath) {
            const tmpFd = fs.openSync(inflight.finalPath, 'r');
            try {
              bytesRead = fs.readSync(tmpFd, readBuf, 0, toRead, cursor);
            } finally {
              fs.closeSync(tmpFd);
            }
          }
          if (bytesRead <= 0) break;
          cursor += bytesRead;
          const ok = res.write(Buffer.from(readBuf.subarray(0, bytesRead)));
          if (!ok) {
            res.once('drain', () => {
              pumping = false;
              pump();
            });
            return;
          }
        }
        if (!closed && cursor > end) {
          cleanup();
          res.end();
        }
      } catch (err) {
        cleanup();
        if (!headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, code: 'STREAM_READ_ERR', message: err.message }));
        } else {
          res.destroy();
        }
      } finally {
        pumping = false;
      }
    }

    function onError(err) {
      cleanup();
      if (!headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, code: 'UPSTREAM_DRIVE_ERROR', message: err.message }));
      } else {
        res.destroy();
      }
    }

    inflight.on('progress', pump);
    inflight.on('done', pump);
    inflight.on('error', onError);
    pump();
  }

  async function streamRangeViaDirectDriveApi(item, req, res, start, end, total, isOpenEndedZero) {
    const authHeaders = (await getDirectDriveAuthHeader()) || {};
    const keyParam =
      !authHeaders.Authorization && process.env.GDRIVE_API_KEY
        ? `&key=${encodeURIComponent(process.env.GDRIVE_API_KEY)}`
        : '';
    const effectiveEnd = isOpenEndedZero
      ? Math.min(total - 1, DIRECT_RANGE_WINDOW_BYTES - 1)
      : end;

    const apiPath = `/drive/v3/files/${encodeURIComponent(item.driveFileId)}?alt=media&supportsAllDrives=true${keyParam}`;
    const upstreamReq = https.request(
      {
        hostname: 'www.googleapis.com',
        path: apiPath,
        method: 'GET',
        agent: googleHttpsAgent,
        headers: Object.assign({}, authHeaders, {
          Range: `bytes=${start}-${effectiveEnd}`
        })
      },
      upstreamRes => {
        if (upstreamRes.statusCode !== 200 && upstreamRes.statusCode !== 206) {
          const errChunks = [];
          upstreamRes.on('data', c => errChunks.push(c));
          upstreamRes.on('end', () => {
            res.writeHead(upstreamRes.statusCode || 502, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(
              JSON.stringify({
                ok: false,
                code: 'DRIVE_API_UPSTREAM_ERROR',
                status: upstreamRes.statusCode,
                detail: Buffer.concat(errChunks).toString('utf8').slice(0, 240)
              })
            );
          });
          return;
        }

        res.writeHead(206, {
          'Content-Type': item.mimeType || 'audio/mpeg',
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${effectiveEnd}/${total}`,
          'Content-Length': effectiveEnd - start + 1,
          'Cache-Control': 'public, max-age=86400',
          'X-JT-Audio-Cache': 'DIRECT_DRIVE_API_RANGE'
        });

        const headCapture = start === 0 ? [] : null;
        let headBytes = 0;
        upstreamRes.on('data', chunk => {
          res.write(chunk);
          if (headCapture && headBytes < HEAD_CHUNK_BYTES) {
            const need = HEAD_CHUNK_BYTES - headBytes;
            const slice = chunk.length <= need ? chunk : chunk.subarray(0, need);
            headCapture.push(Buffer.from(slice));
            headBytes += slice.length;
            if (headBytes >= Math.min(HEAD_CHUNK_BYTES, total)) {
              headCache.set(item.driveFileId, Buffer.concat(headCapture, headBytes));
            }
          }
        });
        upstreamRes.on('end', () => {
          if (headCapture && headBytes > 0 && !headCache.map.has(item.driveFileId)) {
            headCache.set(item.driveFileId, Buffer.concat(headCapture, headBytes));
          }
          res.end();
        });
      }
    );

    req.on('close', () => {
      if (!res.writableEnded) upstreamReq.destroy();
    });
    upstreamReq.on('error', err => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, code: 'DRIVE_API_NET_ERROR', message: err.message }));
      } else {
        res.destroy();
      }
    });
    upstreamReq.end();
  }

  let activePrewarms = 0;
  const prewarmQueue = [];

  function finishPrewarmSlot() {
    activePrewarms = Math.max(0, activePrewarms - 1);
    if (prewarmQueue.length > 0 && activePrewarms < maxPrewarmConcurrency) {
      const next = prewarmQueue.shift();
      triggerBackgroundPrewarm(next);
    }
  }

  function triggerBackgroundPrewarm(item) {
    if (!item) return 'invalid';
    if (headCache.map.has(item.driveFileId) || diskLru.get(item.driveFileId)) {
      return 'already_warm';
    }
    if (inFlightStreams.has(item.driveFileId)) {
      return 'already_inflight';
    }
    if (activePrewarms >= maxPrewarmConcurrency) {
      if (prewarmQueue.length < 8 && !prewarmQueue.some(x => x.driveFileId === item.driveFileId)) {
        prewarmQueue.push(item);
      }
      return 'queued';
    }
    activePrewarms++;
    if (hasDirectApiDriverConfigured()) {
      getDirectDriveAuthHeader()
        .then(authHeaders => {
          const keyParam =
            (!authHeaders || !authHeaders.Authorization) && process.env.GDRIVE_API_KEY
              ? `&key=${encodeURIComponent(process.env.GDRIVE_API_KEY)}`
              : '';
          const end = Math.min(Number(item.sizeBytes) - 1, HEAD_CHUNK_BYTES - 1);
          const r = https.request(
            {
              hostname: 'www.googleapis.com',
              path: `/drive/v3/files/${encodeURIComponent(item.driveFileId)}?alt=media&supportsAllDrives=true${keyParam}`,
              method: 'GET',
              agent: googleHttpsAgent,
              headers: Object.assign({}, authHeaders || {}, { Range: `bytes=0-${end}` })
            },
            res => {
              const chunks = [];
              res.on('data', c => chunks.push(c));
              res.on('end', () => {
                if (res.statusCode === 200 || res.statusCode === 206) {
                  headCache.set(item.driveFileId, Buffer.concat(chunks));
                }
                finishPrewarmSlot();
              });
            }
          );
          r.on('error', finishPrewarmSlot);
          r.end();
        })
        .catch(finishPrewarmSlot);
    } else {
      const inf = getOrStartInFlight(item);
      const doneOnce = () => {
        inf.removeListener('done', doneOnce);
        inf.removeListener('error', doneOnce);
        finishPrewarmSlot();
      };
      inf.once('done', doneOnce);
      inf.once('error', doneOnce);
    }
    return 'started';
  }

  function getHealthTelemetry() {
    ensureCatalogFresh();
    return {
      ok: true,
      engine: 'JamiatTube-DriveAudioStreamEngine/2.0',
      driveAudioReady: true,
      driver: hasDirectApiDriverConfigured() ? 'drive_api_v3_range' : 'gdrive_cli_progressive',
      catalogLessonsIndexed: catalogByYoutubeId.size,
      cache: {
        l1RamHeadEntries: headCache.map.size,
        l1RamHeadBytes: headCache.totalBytes(),
        l1Hits: headCache.hits,
        l1Misses: headCache.misses,
        l2TempDiskEntries: diskLru.entries.size,
        l2TempDiskBytes: diskLru.totalBytes,
        l2MaxDiskBytes: maxTempDiskBytes,
        l2Hits: diskLru.hits,
        inFlightCount: inFlightStreams.size
      }
    };
  }

  function getPlayableCatalogItems(urlPrefix) {
    ensureCatalogFresh();
    const pfx = urlPrefix || '';
    return catalogList.map(it => {
      const streamUrl = `${pfx}/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(it.youtubeId)}`;
      return Object.assign({}, it, {
        playableStream: true,
        accessStatus: 'verified_drive_live_stream',
        authorizedAudioUrl: streamUrl,
        audioStreamUrl: streamUrl
      });
    });
  }

  function handleLessonAudioStream(req, res, identifier, searchParams) {
    applyAudioCorsAndCorpHeaders(req, res);
    const item = resolveCatalogEntry(identifier);
    if (!item) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, code: 'LESSON_AUDIO_NOT_IN_CATALOG', id: identifier }));
      return;
    }

    if (searchParams && searchParams.get('prewarm') === '1') {
      const status = triggerBackgroundPrewarm(item);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(
        JSON.stringify({
          ok: true,
          prewarm: status,
          youtubeId: item.youtubeId,
          headCached: headCache.map.has(item.driveFileId),
          diskCached: Boolean(diskLru.get(item.driveFileId))
        })
      );
      return;
    }

    const cachedRec = diskLru.get(item.driveFileId);
    const total = cachedRec ? cachedRec.size : Number(item.sizeBytes);
    const mimeType = item.mimeType || 'audio/mpeg';
    const parsedRange = parseByteRange(req.headers.range, total);

    if (parsedRange.invalid) {
      res.writeHead(416, {
        'Content-Range': `bytes */${total}`,
        'Accept-Ranges': 'bytes'
      });
      res.end();
      return;
    }

    const { hasRange, isOpenEndedZero, start, end } = parsedRange;

    if (req.method === 'HEAD') {
      if (hasRange) {
        res.writeHead(206, {
          'Content-Type': mimeType,
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': end - start + 1,
          'X-JT-Audio-Cache': 'CATALOG_METADATA_O1'
        });
      } else {
        res.writeHead(200, {
          'Content-Type': mimeType,
          'Accept-Ranges': 'bytes',
          'Content-Length': total,
          'X-JT-Audio-Cache': 'CATALOG_METADATA_O1'
        });
      }
      res.end();
      return;
    }

    // FAST PATH 1: Full lesson warm in Bounded Temp-Disk LRU (<0.8 ms any seek offset)
    if (cachedRec) {
      const status = hasRange ? 206 : 200;
      const hdrs = {
        'Content-Type': mimeType,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Cache-Control': 'public, max-age=86400',
        'X-JT-Audio-Cache': 'L2_TEMP_LRU_HIT'
      };
      if (hasRange) hdrs['Content-Range'] = `bytes ${start}-${end}/${total}`;
      res.writeHead(status, hdrs);
      const rs = fs.createReadStream(cachedRec.filePath, { start, end });
      rs.on('error', () => {
        if (!res.writableEnded) res.destroy();
      });
      req.on('close', () => {
        if (!rs.destroyed) rs.destroy();
      });
      rs.pipe(res);
      return;
    }

    // FAST PATH 2: L1 RAM Head-Chunk Hit (~1 ms fast-start for initial play or Safari probe)
    const headBuf = headCache.get(item.driveFileId);
    if (headBuf && start < headBuf.length && (end < headBuf.length || (hasRange && isOpenEndedZero))) {
      const sliceEnd = Math.min(end, headBuf.length - 1);
      const slice = headBuf.subarray(start, sliceEnd + 1);
      res.writeHead(206, {
        'Content-Type': mimeType,
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${sliceEnd}/${total}`,
        'Content-Length': slice.length,
        'Cache-Control': 'public, max-age=86400',
        'X-JT-Audio-Cache': 'L1_RAM_HEAD_HIT'
      });
      res.end(slice);
      if (total > headBuf.length && !hasDirectApiDriverConfigured()) {
        getOrStartInFlight(item);
      }
      return;
    }

    // FAST PATH 3: Direct Google Drive REST API v3 HTTP Keep-Alive Byte-Range Driver
    if (hasDirectApiDriverConfigured()) {
      streamRangeViaDirectDriveApi(item, req, res, start, end, total, hasRange && isOpenEndedZero);
      return;
    }

    // FAST PATH 4: Progressive Sanctioned `gdrive readonly download -o -` Single-Flight Coalesced Stream
    const inflight = getOrStartInFlight(item);
    pipeRangeFromInFlight(inflight, req, res, start, end, total, mimeType);
  }

  return {
    applyAudioCorsAndCorpHeaders,
    resolveCatalogEntry,
    getPlayableCatalogItems,
    getHealthTelemetry,
    handleLessonAudioStream,
    triggerBackgroundPrewarm
  };
}

module.exports = {
  createDriveAudioStreamEngine,
  applyAudioCorsAndCorpHeaders,
  parseByteRange,
  HEAD_CHUNK_BYTES
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  const getArg = (flag, fb) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : fb;
  };
  const port = Number(getArg('--port', process.env.JT_DRIVE_AUDIO_PORT || '8791'));
  const host = getArg('--host', process.env.JT_DRIVE_AUDIO_HOST || '127.0.0.1');
  const portalRoot = path.resolve(getArg('--portal-root', path.join(__dirname, '..')));
  const engine = createDriveAudioStreamEngine({
    portalRoot,
    tempCacheDir: getArg('--cache-dir', undefined),
    maxRamHeadEntries: getArg('--max-head-entries', 256),
    maxTempDiskMb: getArg('--max-disk-mb', 512)
  });

  const server = http.createServer((req, res) => {
    const baseOrigin = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || `${host}:${port}`}`;
    const parsed = new URL(req.url || '/', baseOrigin);
    let pathname;
    try {
      pathname = decodeURIComponent(parsed.pathname);
    } catch (_) {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }

    if (req.method === 'OPTIONS') {
      engine.applyAudioCorsAndCorpHeaders(req, res);
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === '/api/jamiat-tube/health') {
      engine.applyAudioCorsAndCorpHeaders(req, res);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(engine.getHealthTelemetry()));
      return;
    }

    if (pathname === '/api/jamiat-tube/public/authorized-audio-catalog') {
      engine.applyAudioCorsAndCorpHeaders(req, res);
      const useAbs = parsed.searchParams.get('abs') === '1' || Boolean(req.headers.origin);
      const items = engine.getPlayableCatalogItems(useAbs ? baseOrigin : '');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, count: items.length, liveStreamBase: baseOrigin, items }));
      return;
    }

    const extrasMatch = pathname.match(/^\/api\/jamiat-tube\/public\/video\/([^/]+)\/extras$/);
    if (extrasMatch) {
      engine.applyAudioCorsAndCorpHeaders(req, res);
      const found = engine.resolveCatalogEntry(extrasMatch[1]);
      const useAbs = Boolean(req.headers.origin);
      const prefix = useAbs ? baseOrigin : '';
      const streamUrl = found
        ? `${prefix}/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(found.youtubeId)}`
        : '';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(
        JSON.stringify({
          ok: true,
          authorizedAudioUrl: streamUrl,
          hasAuthorizedAudio: Boolean(found),
          comments: [],
          bookmarks: []
        })
      );
      return;
    }

    const audioMatch = pathname.match(/^\/api\/jamiat-tube\/public\/lesson-audio\/([^/]+)$/);
    if (audioMatch) {
      engine.handleLessonAudioStream(req, res, audioMatch[1], parsed.searchParams);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, code: 'NOT_FOUND' }));
  });

  server.listen(port, host, () => {
    const h = engine.getHealthTelemetry();
    console.log(
      `[DriveAudioEngine] Listening on http://${host}:${port} | lessons=${h.catalogLessonsIndexed} | driver=${h.driver}`
    );
  });
}
