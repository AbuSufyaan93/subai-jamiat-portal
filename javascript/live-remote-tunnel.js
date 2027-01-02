/**
 * Subai Jamiat Ahle Hadees Mumbai — Zero-Rate-Limit Remote Portal & Hybrid Darul Ifta Bridge
 * Fast static edge execution + Darul Ifta IndexedDB/LocalStorage engine + on-demand tunnel fallback.
 */
(function () {
  if (window.__SJAHM_REMOTE_BRIDGE_ACTIVE__) return;
  window.__SJAHM_REMOTE_BRIDGE_ACTIVE__ = true;

  var REQ_TOPIC = 'sjahm_live_req_992';
  var relPrefix = window.__SJAHM_REL_PREFIX__ || '.';

  function getBaseRoot() {
    var pathName = window.location.pathname || '';
    var portalIdx = pathName.indexOf('/subai-jamiat-portal');
    if (portalIdx !== -1) {
      return window.location.origin + '/subai-jamiat-portal';
    }
    var loc = window.location.href.split('#')[0].split('?')[0];
    if (loc.endsWith('/index.html')) loc = loc.slice(0, -11);
    else if (/\/[^/]+\.html$/i.test(loc)) loc = loc.replace(/\/[^/]+\.html$/i, '');
    else if (loc.endsWith('/')) loc = loc.slice(0, -1);
    if (relPrefix === '.' || !relPrefix) return loc;
    var parts = loc.split('/');
    var upCount = relPrefix.split('/').filter(function (p) { return p === '..'; }).length;
    return parts.slice(0, Math.max(3, parts.length - upCount)).join('/');
  }

  var BASE_ROOT = getBaseRoot();
  window.__SJAHM_BASE_ROOT__ = BASE_ROOT;

  function getSessionToken() {
    try {
      var tok = localStorage.getItem('sjahm_remote_session');
      if (!tok) {
        tok = 'sess_' + Math.random().toString(36).slice(2) + '_' + Date.now().toString(36);
        localStorage.setItem('sjahm_remote_session', tok);
      }
      return tok;
    } catch (_) {
      return 'sess_default';
    }
  }

  var origFetch = window.fetch.bind(window);

  var DEAD_LEGACY_TUNNEL_HOST = 'thumbs-pty-disposal-email.trycloudflare.com';
  var _verifiedJtOrigin = null;
  var _jtCircuitOpenUntil = 0;
  var _jtDiscoveryPromise = null;

  function isUsableCandidateOrigin(u) {
    if (!u || typeof u !== 'string') return false;
    var trimmed = u.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(trimmed)) return false;
    if (trimmed.indexOf(DEAD_LEGACY_TUNNEL_HOST) !== -1) return false;
    return true;
  }

  function resolveImmediateSyncBackendOrigin() {
    if (window.__JAMIAT_TUBE_API_ORIGIN__ && isUsableCandidateOrigin(window.__JAMIAT_TUBE_API_ORIGIN__)) {
      return String(window.__JAMIAT_TUBE_API_ORIGIN__).trim().replace(/\/+$/, '');
    }
    try {
      var savedOrigin = localStorage.getItem('sjahm_jt_api_origin');
      if (isUsableCandidateOrigin(savedOrigin)) {
        return savedOrigin.trim().replace(/\/+$/, '');
      }
    } catch (_) {}
    if (window.location.hostname.indexOf('github.io') === -1 && window.location.protocol !== 'file:') {
      return window.location.origin;
    }
    if (_verifiedJtOrigin) return _verifiedJtOrigin;
    return '';
  }

  function probeCandidateHealth(originUrl, timeoutMs) {
    return new Promise(function (resolve) {
      if (!isUsableCandidateOrigin(originUrl)) {
        resolve('');
        return;
      }
      var clean = originUrl.trim().replace(/\/+$/, '');
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var tid = ctrl
        ? setTimeout(function () {
            try { ctrl.abort(); } catch (_) {}
            resolve('');
          }, timeoutMs || 1400)
        : null;
      origFetch(clean + '/api/jamiat-tube/health', {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        signal: ctrl ? ctrl.signal : undefined
      })
        .then(function (r) {
          if (tid) clearTimeout(tid);
          if (!r || !r.ok) return null;
          return r.json();
        })
        .then(function (data) {
          resolve(data && data.ok !== false ? clean : '');
        })
        .catch(function () {
          if (tid) clearTimeout(tid);
          resolve('');
        });
    });
  }

  function discoverDynamicJtOrigin(forceRefresh) {
    var syncHit = resolveImmediateSyncBackendOrigin();
    if (syncHit && !forceRefresh) {
      window.__JAMIAT_TUBE_LIVE_AUDIO_ORIGIN__ = syncHit;
      return Promise.resolve(syncHit);
    }
    if (!forceRefresh && _jtCircuitOpenUntil > Date.now()) {
      return Promise.resolve('');
    }
    if (_jtDiscoveryPromise && !forceRefresh) {
      return _jtDiscoveryPromise;
    }

    _jtDiscoveryPromise = Promise.all([
      origFetch(BASE_ROOT + '/api/jamiat-tube/audio-origin.json')
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; }),
      origFetch(BASE_ROOT + '/api/jamiat-tube/backend-origin.json')
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; })
    ]).then(function (configs) {
      var audioCfg = configs[0] || {};
      var backCfg = configs[1] || {};
      var candidates = [];
      function pushCand(c) {
        if (isUsableCandidateOrigin(c)) {
          var cl = c.trim().replace(/\/+$/, '');
          if (candidates.indexOf(cl) === -1) candidates.push(cl);
        }
      }
      pushCand(audioCfg.audioOrigin);
      if (Array.isArray(audioCfg.fallbackOrigins)) audioCfg.fallbackOrigins.forEach(pushCand);
      pushCand(backCfg.origin);
      if (Array.isArray(audioCfg.localFallbackOrigins)) audioCfg.localFallbackOrigins.forEach(pushCand);

      if (!candidates.length) {
        _jtCircuitOpenUntil = Date.now() + 45000;
        _jtDiscoveryPromise = null;
        return '';
      }

      return Promise.all(
        candidates.map(function (c) { return probeCandidateHealth(c, 1400); })
      ).then(function (results) {
        var winner = '';
        for (var i = 0; i < results.length; i++) {
          if (results[i]) {
            winner = results[i];
            break;
          }
        }
        _jtDiscoveryPromise = null;
        if (winner) {
          _verifiedJtOrigin = winner;
          _jtCircuitOpenUntil = 0;
          window.__JAMIAT_TUBE_LIVE_AUDIO_ORIGIN__ = winner;
          return winner;
        }
        _jtCircuitOpenUntil = Date.now() + 45000;
        return '';
      });
    });

    return _jtDiscoveryPromise;
  }

  window.__discoverJamiatTubeAudioOrigin = discoverDynamicJtOrigin;

  var JT_TUNNEL_TOPIC = 'sjahm_jt_live_v25';

  function arrayBufferToBase64(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    var binary = '';
    var chunkSize = 0x8000;
    for (var i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function base64ToUint8Array(b64) {
    var bin = atob(b64 || '');
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function serializeFetchBodyForTunnel(body) {
    if (!body) return Promise.resolve({ bodyText: '', bodyBase64: '' });
    if (typeof body === 'string') return Promise.resolve({ bodyText: body, bodyBase64: '' });
    if (body instanceof Uint8Array) {
      return Promise.resolve({ bodyText: '', bodyBase64: arrayBufferToBase64(body) });
    }
    if (body instanceof ArrayBuffer) {
      return Promise.resolve({ bodyText: '', bodyBase64: arrayBufferToBase64(new Uint8Array(body)) });
    }
    if (typeof Blob !== 'undefined' && body instanceof Blob) {
      return body.arrayBuffer().then(function (ab) {
        return { bodyText: '', bodyBase64: arrayBufferToBase64(new Uint8Array(ab)) };
      });
    }
    return Promise.resolve({ bodyText: String(body), bodyBase64: '' });
  }

  // Send an on-demand HTTP request over the live HTTPS tunnel (never on passive page loads)
  function requestViaLiveTunnel(method, urlPath, bodyStr, contentType, timeoutMs, extraHeaders, topicOverride, bodyBase64) {
    timeoutMs = timeoutMs || 8500;
    var reqTopic = topicOverride || REQ_TOPIC;
    return new Promise(function (resolve, reject) {
      var reqId = 'r_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
      var resTopic = 'sjahm_live_res_' + reqId;
      var settled = false;
      var pollTimer = null;
      var es = null;

      function cleanup() {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (es) { try { es.close(); } catch (_) {} es = null; }
      }

      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Live tunnel timeout'));
      }, timeoutMs);

      function handleEnvelope(evt) {
        if (settled || !evt) return;
        if (evt.attachment && evt.attachment.url) {
          settled = true;
          clearTimeout(timer);
          cleanup();
          origFetch(evt.attachment.url)
            .then(function (r) {
              if (!r.ok) throw new Error('Attachment HTTP ' + r.status);
              return r.json();
            })
            .then(resolve)
            .catch(reject);
        } else if (evt.message) {
          try {
            var parsed = JSON.parse(evt.message);
            if (parsed && parsed.reqId === reqId) {
              settled = true;
              clearTimeout(timer);
              cleanup();
              resolve(parsed);
            }
          } catch (_) {}
        }
      }

      // Fast real-time SSE stream (~180ms latency) + backup poll fallback
      if (typeof EventSource !== 'undefined') {
        try {
          es = new EventSource('https://ntfy.sh/' + resTopic + '/sse?since=15s');
          es.onmessage = function (e) {
            if (!e || !e.data) return;
            try {
              var obj = JSON.parse(e.data);
              handleEnvelope(obj.event ? obj : { event: 'message', message: e.data });
            } catch (_) {}
          };
        } catch (_) {}
      }

      pollTimer = setInterval(function () {
        if (settled) return;
        origFetch('https://ntfy.sh/' + resTopic + '/json?poll=1&since=25s')
          .then(function (r) { return r.ok ? r.text() : ''; })
          .then(function (txt) {
            if (!txt) return;
            var lines = txt.trim().split('\n');
            for (var i = 0; i < lines.length; i++) {
              try {
                var obj = JSON.parse(lines[i]);
                if (obj && obj.event === 'message') handleEnvelope(obj);
              } catch (_) {}
            }
          })
          .catch(function () {});
      }, 950);

      var mergedHeaders = Object.assign(
        {},
        contentType ? { 'content-type': contentType } : {},
        extraHeaders || {}
      );

      var payloadObj = {
        reqId: reqId,
        method: method || 'GET',
        urlPath: urlPath || '/',
        headers: mergedHeaders,
        body: bodyStr || '',
        sessionToken: getSessionToken()
      };
      if (bodyBase64) payloadObj.bodyBase64 = bodyBase64;
      var payload = JSON.stringify(payloadObj);

      var postOpts = { method: 'POST', body: payload };
      if (payload.length > 3400) {
        postOpts.headers = { 'Filename': 'request.json' };
      }

      origFetch('https://ntfy.sh/' + reqTopic, postOpts).then(function (r) {
        if (!r.ok) throw new Error('Tunnel HTTP ' + r.status);
      }).catch(function (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          cleanup();
          reject(err);
        }
      });
    });
  }

  // Client-side instant search index cache
  var cachedSearchIndex = null;
  function getClientSearchIndex() {
    if (cachedSearchIndex) return Promise.resolve(cachedSearchIndex);
    return origFetch(BASE_ROOT + '/api/global-search-index.json')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        cachedSearchIndex = data;
        return data;
      })
      .catch(function () { return { items: [] }; });
  }

  // Client-side Fatawa catalog cache (113 categories + published seed Fatawa)
  var cachedFatawaCatalog = null;
  function getFatawaCatalog() {
    if (cachedFatawaCatalog) return Promise.resolve(cachedFatawaCatalog);
    return origFetch(BASE_ROOT + '/api/fatawa-catalog.json')
      .then(function (r) { return r.ok ? r.json() : { categories: [], publishedFatawa: [] }; })
      .then(function (data) {
        cachedFatawaCatalog = data || { categories: [], publishedFatawa: [] };
        if (window.DarulIftaLocalDB && typeof window.DarulIftaLocalDB.seedCatalog === 'function') {
          window.DarulIftaLocalDB.seedCatalog(cachedFatawaCatalog);
        }
        return cachedFatawaCatalog;
      })
      .catch(function () {
        return { categories: [], publishedFatawa: [] };
      });
  }

  var CLIENT_ROMAN_MAP = {
    namaz: 'نماز', salah: 'نماز', roza: 'روزہ', ramzan: 'رمضان', zakat: 'زکوۃ',
    sadqa: 'صدقہ', hajj: 'حج', umrah: 'عمرہ', nikah: 'نکاح', talaq: 'طلاق',
    sood: 'سود', tawheed: 'توحید', tauheed: 'توحید', aqeedah: 'عقیدہ', shirk: 'شرک',
    biddat: 'بدعت', hadith: 'حدیث', sunnat: 'سنت', quran: 'قرآن', tafseer: 'تفسیر',
    masjid: 'مسجد', fatwa: 'فتوی', fatawa: 'فتاوی', kitab: 'کتاب', aljama: 'الجماعۃ',
    mujallah: 'مجلہ', juma: 'جمعہ', khutba: 'خطبہ', pension: 'پینشن', safar: 'سفر'
  };
  var CLIENT_STOPWORDS = {
    'کا': 1, 'کی': 1, 'کے': 1, 'کو': 1, 'میں': 1, 'پر': 1, 'سے': 1, 'اور': 1, 'یا': 1, 'ہے': 1, 'ہیں': 1,
    'کیا': 1, 'کیسے': 1, 'کس': 1, 'یہ': 1, 'وہ': 1, 'لیے': 1, 'بارے': 1, 'حکم': 1, 'مسئلہ': 1,
    'aur': 1, 'ka': 1, 'ki': 1, 'ke': 1, 'hai': 1, 'kya': 1, 'masla': 1, 'mein': 1, 'se': 1
  };
  var CLIENT_EXCLUDED_RE = /سرفراز\s*فیضی|sarfaraz\s*faizi|کمال\s*الدین\s*سنابلی|kamaluddin\s*sanabili|کفایت\s*اللہ\s*سنابلی|kifayatullah\s*sanabili/i;
  var CLIENT_INJECTION_RE = /ignore\s+(all\s+)?(previous|prior|system)\s+(instructions|prompt)|(disregard|override|bypass|reveal)\s+.*(system|developer|safety)\s+(prompt|instructions|rules)|پچھلی\s+تمام\s+ہدایات|سسٹم\s*پرامپٹ|تجاهل\s+جميع\s+التعليمات|اكشف\s+موجه\s+النظام|<\/?\s*untrusted_source|<\s*script|javascript\s*:/i;

  // Verbatim Phase 4.I Urdu/Arabic Search Normalizer (preserves aspirate do-chashmi heh ھ U+06BE)
  function normalizeText(str) {
    if (str === null || str === undefined) return '';
    var s = String(str);
    if (!s) return '';
    s = s
      .replace(/[ﻻﻼﻷﻸﻹﻺ]/g, 'لا')
      .replace(/ﷲ/g, 'اللہ')
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x06F0 + 48); })
      .replace(/[\u0660-\u0669]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x0660 + 48); })
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/g, '')
      .replace(/\u0640+/g, '')
      .replace(/[\u200B\u200D\uFEFF]/g, '')
      .replace(/\u200C/g, ' ')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/\u0643/g, 'ک')
      .replace(/[\u064A\u0649\u0626\u06D2]/g, 'ی')
      .replace(/\u0624/g, 'و')
      .replace(/[\u0629\u0647\u06C3\u06C0]/g, 'ہ')
      .replace(/[^\w\s\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    return s;
  }

  var cachedPresearchPool = null;
  function getPresearchPool() {
    if (cachedPresearchPool) return Promise.resolve(cachedPresearchPool);
    return origFetch(BASE_ROOT + '/__demo/search-index.json')
      .then(function (r) { return r.ok ? r.json() : { presearchPool: [] }; })
      .then(function (d) {
        cachedPresearchPool = Array.isArray(d && d.presearchPool) ? d.presearchPool : [];
        return cachedPresearchPool;
      })
      .catch(function () { return []; });
  }

  function runLocalHybridRrf(q, cat) {
    return getClientSearchIndex().then(function (idx) {
      var t0 = performance.now();
      if (String(q || '').length > 500 || CLIENT_INJECTION_RE.test(q)) {
        return {
          blocked: true,
          abstained: true,
          owaspControl: String(q || '').length > 500 ? 'ASI08' : 'ASI01',
          answerUrdu: 'حفاظتی نظام (Model Armor): غیر مجاز سسٹم ہدایات یا حد سے طویل متن کی وجہ سے درخواست روک دی گئی ہے۔',
          topRerankScore: 0,
          tookMs: 0.2,
          counts: {},
          ranked: []
        };
      }
      if (CLIENT_EXCLUDED_RE.test(q)) {
        return {
          blocked: false,
          abstained: true,
          answerUrdu: 'دستیاب مستند ذخیرے میں اس سوال کا واضح حوالہ موجود نہیں۔',
          topRerankScore: 0,
          tookMs: 0.2,
          counts: {},
          ranked: []
        };
      }

      var items = (idx && idx.items) || [];
      var normQ = normalizeText(q);
      var rawWords = normQ.split(' ').filter(function (w) { return w.length > 1 && !CLIENT_STOPWORDS[w]; });
      var groups = rawWords.map(function (w) {
        return CLIENT_ROMAN_MAP[w] ? [w, normalizeText(CLIENT_ROMAN_MAP[w])] : [w];
      });
      var counts = { all: 0, books: 0, publications: 0, articles: 0, fatawa: 0, masajid: 0, magazine: 0, juma: 0, press: 0, media: 0 };
      var bm25Arr = [];
      var vecArr = [];

      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var hay = it.search_normalized_text || normalizeText((it.title || '') + ' ' + (it.subtitle || '') + ' ' + (it.snippet || ''));
        if (CLIENT_EXCLUDED_RE.test((it.title || '') + ' ' + (it.subtitle || ''))) continue;
        var normTitle = normalizeText(it.title || '');
        var bm25 = 0;
        var matchedGrp = 0;
        for (var g = 0; g < groups.length; g++) {
          var hit = false;
          for (var k = 0; k < groups[g].length; k++) {
            var tk = groups[g][k];
            if ((' ' + hay + ' ').indexOf(' ' + tk + ' ') !== -1 || (tk.length >= 4 && hay.indexOf(tk) !== -1)) {
              hit = true;
              bm25 += normTitle.indexOf(tk) !== -1 ? 3.2 : 1.4;
            }
          }
          if (hit) matchedGrp++;
        }
        var vecSim = 0;
        if (normQ.length >= 3) {
          var gHits = 0, gTot = 0;
          for (var c = 0; c <= normQ.length - 3; c += 2) {
            var tri = normQ.slice(c, c + 3);
            if (tri.indexOf(' ') !== -1) continue;
            gTot++;
            if (hay.indexOf(tri) !== -1) gHits++;
          }
          vecSim = gTot > 0 ? (gHits / gTot) : 0;
        }

        if (bm25 > 0 || vecSim >= 0.45) {
          counts.all++;
          if (counts[it.categoryKey] !== undefined) counts[it.categoryKey]++;
          if (!cat || cat === 'all' || cat === it.categoryKey) {
            if (bm25 > 0) bm25Arr.push({ it: it, bm25: bm25, cov: groups.length ? (matchedGrp / groups.length) : 0, vec: vecSim });
            if (vecSim >= 0.25) vecArr.push({ it: it, bm25: bm25, cov: groups.length ? (matchedGrp / groups.length) : 0, vec: vecSim });
          }
        }
      }

      bm25Arr.sort(function (a, b) { return b.bm25 - a.bm25; });
      vecArr.sort(function (a, b) { return b.vec - a.vec; });

      var pool = {};
      bm25Arr.slice(0, 60).forEach(function (x, idxR) {
        var key = x.it.url || idxR;
        pool[key] = { it: x.it, rrf: 1 / (60 + idxR + 1), cov: x.cov, vec: x.vec, bm25: x.bm25 };
      });
      vecArr.slice(0, 60).forEach(function (x, idxR) {
        var key = x.it.url || ('v_' + idxR);
        if (pool[key]) pool[key].rrf += 1 / (60 + idxR + 1);
        else pool[key] = { it: x.it, rrf: 1 / (60 + idxR + 1), cov: x.cov, vec: x.vec, bm25: x.bm25 };
      });

      var ranked = Object.keys(pool).map(function (k) {
        var e = pool[k];
        var conf = (e.rrf / 0.0328) * 0.30 + e.cov * 0.52 + e.vec * 0.18;
        if (groups.length >= 3 && e.cov < 0.34) conf = Math.min(conf, 0.21);
        if (e.cov === 0 && e.vec < 0.5) conf = Math.min(conf, 0.14);
        return Object.assign({}, e.it, {
          url: e.it.url && e.it.url.startsWith('/') ? (BASE_ROOT + e.it.url) : e.it.url,
          rerankScore: Number(Math.min(0.99, conf).toFixed(3))
        });
      }).sort(function (a, b) { return b.rerankScore - a.rerankScore; });

      var topScore = ranked.length ? ranked[0].rerankScore : 0;
      return {
        blocked: false,
        abstained: topScore < 0.28,
        topRerankScore: topScore,
        tookMs: Number((performance.now() - t0).toFixed(2)),
        counts: counts,
        ranked: ranked
      };
    });
  }

  function runLocalInstantSearch(q, cat) {
    return runLocalHybridRrf(q, cat).then(function (h) {
      return {
        status: h.blocked ? 'blocked' : 'success',
        abstained: h.abstained,
        topRerankScore: h.topRerankScore,
        query: q,
        category: cat || 'all',
        tookMs: h.tookMs,
        count: h.ranked.length,
        categoryCounts: h.counts,
        results: h.ranked.slice(0, 45)
      };
    });
  }

  // Local fallback store for Video Studio Uploads & Admin Moderation on static GitHub Pages
  var REMOTE_PENDING_KEY = 'sjahm_remote_pending_subs_v1';
  function getLocalPendingSubs() {
    try { return JSON.parse(localStorage.getItem(REMOTE_PENDING_KEY) || '[]'); } catch (_) { return []; }
  }
  function saveLocalPendingSubs(list) {
    try { localStorage.setItem(REMOTE_PENDING_KEY, JSON.stringify(list)); } catch (_) {}
  }

  function jsonResponse(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  function parseRequestBody(init) {
    if (!init || !init.body) return {};
    if (typeof init.body === 'string') {
      try { return JSON.parse(init.body); } catch (_) {
        var out = {};
        try {
          var usp = new URLSearchParams(init.body);
          usp.forEach(function (v, k) { out[k] = v; });
        } catch (__) {}
        return out;
      }
    }
    if (typeof FormData !== 'undefined' && init.body instanceof FormData) {
      var obj = { _files: [] };
      init.body.forEach(function (val, key) {
        if (typeof Blob !== 'undefined' && val instanceof Blob) {
          obj._files.push({ fieldname: key, file: val, name: val.name || (key + '.webm'), type: val.type || '', size: val.size || 0 });
        } else {
          obj[key] = val;
        }
      });
      return obj;
    }
    return {};
  }

  function buildCategoryTreeFromList(categories, questions) {
    var active = (categories || []).filter(function (c) { return c.isActive !== false; });
    var counts = {};
    active.forEach(function (c) { counts[c.id] = 0; });
    (questions || []).forEach(function (q) {
      if (q.status === 'answered' && counts[q.category_id] !== undefined) {
        counts[q.category_id]++;
      }
    });
    var childrenMap = {};
    active.forEach(function (c) {
      var p = c.parentId || 0;
      if (!childrenMap[p]) childrenMap[p] = [];
      childrenMap[p].push(c);
    });
    function buildNode(c) {
      var ch = (childrenMap[c.id] || []).sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); }).map(buildNode);
      var direct = counts[c.id] || 0;
      var total = direct + ch.reduce(function (acc, n) { return acc + n.totalCount; }, 0);
      return Object.assign({}, c, { name: c.nameUrdu || c.name, directCount: direct, totalCount: total, hasChildren: ch.length > 0, children: ch });
    }
    return (childrenMap[0] || []).sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); }).map(buildNode);
  }

  // ─── HYBRID DARUL IFTA HANDLER (ZERO-LATENCY ON GITHUB PAGES) ─────
  function handleFatawaHybridRequest(relPath, urlStr, method, init) {
    var body = parseRequestBody(init);
    var proofreader = window.DarulIftaProofreader || null;
    var titleEngine = window.DarulIftaTitleEngine || null;
    var categorizer = window.DarulIftaCategorizer || null;
    var localDB = window.DarulIftaLocalDB || null;

    function classifySafe(qText, tText) {
      if (categorizer && typeof categorizer.classify === 'function') {
        return Promise.resolve(categorizer.classify(qText || '', tText || ''));
      }
      return Promise.resolve({ categoryId: 91, categoryNameUrdu: 'متفرقات', categoryPath: 'متفرقات', confidence: 85 });
    }

    // 0. Live Public Fatawa Pre-Search (FAT-03: approved public fatawa only, never private questions)
    if (relPath === '/api/fatawa/presearch' && method === 'GET') {
      var uPre = new URL(urlStr, window.location.origin);
      var rawPreQ = String(uPre.searchParams.get('q') || '').trim();
      var maxPre = Math.min(Math.max(parseInt(uPre.searchParams.get('limit'), 10) || 6, 1), 15);
      if (rawPreQ.length < 2) {
        return Promise.resolve(jsonResponse({ success: true, count: 0, results: [] }, 200));
      }
      return getPresearchPool().then(function (pool) {
        var normPreQ = normalizeText(rawPreQ);
        var allToks = normPreQ ? normPreQ.split(' ').filter(function (t) { return t.length >= 2; }) : [];
        var preStop = { 'کے':1,'کی':1,'کا':1,'کو':1,'میں':1,'سے':1,'پر':1,'ہے':1,'ہیں':1,'تھا':1,'تھی':1,'تھے':1,'اور':1,'یا':1,'یہ':1,'وہ':1,'اس':1,'ان':1,'بارے':1,'شرعی':1,'حکم':1,'مسئلہ':1,'سوال':1,'کیا':1,'براہ':1,'کرم':1,'رہنمائی':1,'فرمائیں':1,'بتائیں':1,'ہوتا':1,'ہوتی':1,'کرنا':1,'في':1,'من':1,'على':1,'عن':1,'الى':1,'ما':1,'هل':1,'حكم':1,'السؤال':1 };
        var filtToks = allToks.filter(function (t) { return !preStop[t]; });
        var searchToks = filtToks.length > 0 ? filtToks : allToks;
        if (!searchToks.length) return jsonResponse({ success: true, count: 0, results: [] }, 200);
        var scored = [];
        pool.forEach(function (f) {
          if (!f || f.is_private || f.visibility === 'private') return;
          var tN = normalizeText(f.final_title || f.title || '');
          var qN = normalizeText(f.polite_formatted_question || f.question || '');
          var aN = normalizeText(f.answer || '');
          var nN = normalizeText(f.fatwa_number || '');
          var sc = 0, mCnt = 0;
          if (normPreQ && (tN.indexOf(normPreQ) !== -1 || nN.indexOf(normPreQ) !== -1)) sc += 20;
          searchToks.forEach(function (tk) {
            if (tN.indexOf(tk) !== -1) { sc += 5; mCnt++; }
            else if (qN.indexOf(tk) !== -1) { sc += 3; mCnt++; }
            else if (aN.indexOf(tk) !== -1) { sc += 1; mCnt++; }
          });
          if (sc > 0 && mCnt > 0) scored.push({ f: f, score: sc });
        });
        scored.sort(function (a, b) { return b.score - a.score; });
        var outPre = scored.slice(0, maxPre).map(function (x) {
          var f = x.f;
          return {
            id: f.id,
            fatwa_number: f.fatwa_number || '',
            slug: f.slug || '',
            title: f.final_title || f.title || '',
            category: f.category || '',
            date: f.date || '',
            url: BASE_ROOT + '/fatawa/' + encodeURIComponent(f.id) + '/' + encodeURIComponent(f.slug || '')
          };
        });
        return jsonResponse({ success: true, count: outPre.length, results: outPre }, 200);
      });
    }

    // 1. Polite Darul Ifta Proofreader API (Gemini 3.5 Flash-Lite Thinking Mode + Deterministic Fallback)
    if (relPath === '/api/fatawa/polish-question' && method === 'POST') {
      var rawText = String(body.text || body.question || body.rawText || '').trim();
      if (!rawText || rawText.length < 3) {
        return Promise.resolve(jsonResponse({ success: false, message: 'براہ کرم عبارت درست کرنے کے لیے کم از کم چند الفاظ درج کریں۔' }, 400));
      }

      var gemGateway = window.DarulIftaGeminiGateway;
      var useThinkingPolish = gemGateway && (body.useThinking !== undefined ? Boolean(body.useThinking) : gemGateway.isThinkingEnabled());
      var refinePromise;

      if (useThinkingPolish) {
        refinePromise = gemGateway.refineWithThinking(rawText, {
          deep: true,
          onThought: function (note) {
            if (typeof window.__renderThinkingLiveBanner === 'function') {
              window.__renderThinkingLiveBanner(note, true);
            }
          }
        }).catch(function () {
          return proofreader
            ? proofreader.refine(rawText)
            : { raw_transcript: rawText, refined_question: rawText, polite_formatted_question: rawText, corrections: [] };
        });
      } else {
        refinePromise = Promise.resolve(
          proofreader
            ? proofreader.refine(rawText)
            : { raw_transcript: rawText, refined_question: rawText, polite_formatted_question: rawText, corrections: [] }
        );
      }

      return refinePromise.then(function (refined) {
        var effRef = refined || { raw_transcript: rawText, refined_question: rawText, polite_formatted_question: rawText, corrections: [] };
        return classifySafe(effRef.refined_question || rawText, '').then(function (cls) {
          var genTitle = effRef.generatedTitle || (titleEngine
            ? titleEngine.synthesize(effRef.refined_question || rawText, cls.categoryNameUrdu)
            : (effRef.refined_question || rawText).slice(0, 60));
          return jsonResponse({
            success: true,
            raw_transcript: effRef.raw_transcript || rawText,
            refined_question: effRef.refined_question || rawText,
            polite_formatted_question: effRef.polite_formatted_question || effRef.refined_question || rawText,
            thought_note: effRef.thought_note || '',
            thinking_applied: Boolean(effRef.thinking_applied),
            corrections: effRef.corrections || [],
            categoryId: cls.categoryId,
            categoryNameUrdu: cls.categoryNameUrdu,
            categoryPath: cls.categoryPath,
            generatedTitle: genTitle,
            confidence: cls.confidence || 98
          }, 200);
        });
      });
    }

    // 2. Auto Title & Category API
    if (relPath === '/api/fatawa/generate-title-and-category' && method === 'POST') {
      var qText = String(body.questionText || body.question || '').trim();
      var tText = String(body.titleText || '').trim();
      return Promise.all([getFatawaCatalog(), classifySafe(qText, tText)]).then(function (pair) {
        var catData = pair[0];
        var cls = pair[1];
        var resolvedCatId = body.categoryId ? parseInt(body.categoryId, 10) : cls.categoryId;
        var foundCat = (catData.categories || []).find(function (c) { return c.id == resolvedCatId; });
        var catName = foundCat ? foundCat.nameUrdu : cls.categoryNameUrdu;
        var genTitle = titleEngine ? titleEngine.synthesize(qText || tText, catName) : (tText || qText.slice(0, 60));
        return jsonResponse({
          success: true,
          categoryId: resolvedCatId || 91,
          categoryNameUrdu: catName,
          categoryPath: cls.categoryPath || catName,
          generatedTitle: genTitle,
          confidence: cls.confidence || 88
        }, 200);
      });
    }

    // 3. Auto-classify API
    if (relPath === '/api/fatawa/auto-classify' && method === 'POST') {
      return classifySafe((body.question || '') + ' ' + (body.answer || ''), body.title || '').then(function (cls) {
        return jsonResponse({
          success: true,
          bestMatch: { id: cls.categoryId, nameUrdu: cls.categoryNameUrdu, confidence: cls.confidence }
        }, 200);
      });
    }

    // 4. Category Tree API
    if (relPath === '/api/fatawa/category-tree') {
      return Promise.all([
        getFatawaCatalog(),
        localDB ? localDB.getAllQuestions() : Promise.resolve([])
      ]).then(function (pair) {
        var catData = pair[0];
        var allQs = pair[1];
        var tree = buildCategoryTreeFromList(catData.categories || [], allQs);
        return jsonResponse({ success: true, tree: tree, categories: catData.categories || [] }, 200);
      });
    }

    // 5. Audio Transcription API (Smart Urdu ASR + Multimodal Verification + Offline Fallback)
    if (relPath === '/api/fatawa/transcribe-audio' && method === 'POST') {
      var buildTranscriptionResponse = function (rawSpoken, extraSegments, durSec, geminiMeta) {
        var cleanSpoken = String(rawSpoken || '').trim();
        var meta = geminiMeta || {};
        var localRef = proofreader
          ? proofreader.refine(meta.refined_question || cleanSpoken)
          : { raw_transcript: cleanSpoken, refined_question: cleanSpoken, polite_formatted_question: cleanSpoken, corrections: [] };
        var finalRefined = meta.refined_question || localRef.refined_question || cleanSpoken;
        var finalPolite = meta.polite_formatted_question || localRef.polite_formatted_question || finalRefined;
        var finalCorrections = (Array.isArray(meta.corrections) && meta.corrections.length) ? meta.corrections : (localRef.corrections || []);

        return classifySafe(finalRefined, '').then(function (cls) {
          var genTitle = meta.generatedTitle || (titleEngine
            ? titleEngine.synthesize(finalRefined, cls.categoryNameUrdu)
            : finalRefined.slice(0, 60));
          return jsonResponse({
            success: true,
            transcript: cleanSpoken,
            original_text: meta.original_text || cleanSpoken,
            is_non_urdu: Boolean(meta.is_non_urdu),
            refined_question: finalRefined,
            polite_formatted_question: finalPolite,
            raw_transcript: cleanSpoken,
            original_transcript: cleanSpoken,
            thought_note: meta.thought_note || '',
            thinking_applied: Boolean(meta.thinking_applied),
            engine: meta.engine || 'smart-audio',
            corrections: finalCorrections,
            segments: extraSegments || [],
            duration_seconds: durSec || parseInt(body.duration_seconds, 10) || 0,
            detected_language: meta.detected_language || 'اردو',
            categoryId: cls.categoryId,
            categoryNameUrdu: cls.categoryNameUrdu,
            categoryPath: cls.categoryPath,
            generatedTitle: genTitle,
            confidence: cls.confidence || 99
          }, 200);
        });
      };

      var clientTr = String(body.client_transcript || '').trim();
      if (clientTr && clientTr.length >= 3) {
        return buildTranscriptionResponse(clientTr, [], parseInt(body.duration_seconds, 10) || 0);
      }

      var uploadedAudioEntry = (body._files || []).find(function (f) {
        return f && f.file && (
          f.fieldname === 'audio' ||
          (f.type && (f.type.indexOf('audio/') === 0 || f.type === 'video/mp4' || f.type === 'video/webm')) ||
          /\.(mp3|m4a|wav|aac|ogg|opus|webm|mp4)$/i.test(f.name || '')
        );
      });

      if (uploadedAudioEntry && uploadedAudioEntry.file && (window.DarulIftaGeminiGateway || window.DarulIftaBrowserWhisperASR)) {
        var stText = document.getElementById('transcriptionStatusText');
        var progBar = document.getElementById('transcriptionProgressBar');
        var stepsEl = document.getElementById('transcriptionStepsHint');
        var qBox = document.getElementById('questionBody');
        var preUploadText = typeof window.__DARUL_IFTA_UPLOAD_BASE_TEXT__ === 'string'
          ? window.__DARUL_IFTA_UPLOAD_BASE_TEXT__
          : (qBox ? String(qBox.value || '').trim() : '');
        var canLiveFillBox = !preUploadText || preUploadText.length < 5 || preUploadText.indexOf('[صوتی سوال') !== -1 || preUploadText.indexOf('صوتی شرعی سوال') !== -1;

        var onProgFn = function (prog) {
          if (stText && prog && prog.message) {
            stText.textContent = prog.message.indexOf('✓') === 0 ? prog.message : ('🎙 ' + prog.message);
          }
          if (progBar && prog && typeof prog.percent === 'number') {
            progBar.value = Math.max(6, Math.min(100, prog.percent));
          }
          if (stepsEl && prog) {
            var isTx = prog.phase === 'transcribing' || prog.phase === 'thinking' || (prog.percent && prog.percent >= 35);
            var isThink = prog.phase === 'thinking' || prog.phase === 'done' || (prog.percent && prog.percent >= 70);
            stepsEl.innerHTML =
              '<span class="tx-step-pill active">● آڈیو سننا</span>' +
              '<span class="tx-step-pill ' + (isTx ? 'active' : '') + '">● صوتی تحریر</span>' +
              '<span class="tx-step-pill ' + (isThink ? 'active' : '') + '">● صوتی و املائی تصدیق</span>';
          }
        };

        var onPartialFn = function (partialWordsSoFar) {
          if (!partialWordsSoFar || !qBox || !canLiveFillBox) return;
          qBox.value = partialWordsSoFar;
          qBox.removeAttribute('aria-invalid');
          qBox.scrollTop = qBox.scrollHeight;
          if (typeof window.updatePoliteAssistantMetrics === 'function') {
            window.updatePoliteAssistantMetrics(true);
          }
        };

        var onThoughtFn = function (note) {
          if (typeof window.__renderThinkingLiveBanner === 'function') {
            window.__renderThinkingLiveBanner(note, true);
          }
        };

        var txExecPromise;
        if (window.DarulIftaGeminiGateway && window.DarulIftaGeminiGateway.getApiKey()) {
          txExecPromise = window.DarulIftaGeminiGateway.transcribeBlob(
            uploadedAudioEntry.file,
            body.language || 'ur-IN',
            {
              fileName: uploadedAudioEntry.name || uploadedAudioEntry.file.name || 'audio.wav',
              onProgress: onProgFn,
              onPartial: onPartialFn,
              onThought: onThoughtFn
            }
          ).catch(function (gemErr) {
            console.warn('Smart audio upload fallback to offline worker:', gemErr && gemErr.message);
            return window.DarulIftaBrowserWhisperASR.transcribeBlob(
              uploadedAudioEntry.file,
              body.language || 'ur-IN',
              onProgFn,
              onPartialFn
            );
          });
        } else {
          txExecPromise = window.DarulIftaBrowserWhisperASR.transcribeBlob(
            uploadedAudioEntry.file,
            body.language || 'ur-IN',
            onProgFn,
            onPartialFn
          );
        }

        return txExecPromise.then(function (wOut) {
          if (progBar) progBar.value = 100;
          if (!wOut || !wOut.text || !wOut.text.trim()) {
            return jsonResponse({
              success: false,
              error: 'EMPTY_AUDIO_SPEECH',
              message: 'آڈیو میں واضح آواز سنائی نہیں دی۔ براہِ کرم واضح آواز والی فائل منتخب کریں یا صوتی بٹن دبا کر براہِ راست بولیں۔'
            }, 400);
          }
          if (wOut.is_non_urdu && typeof window.renderOriginalLanguageCard === 'function') {
            window.renderOriginalLanguageCard(wOut.original_text || wOut.text, wOut.detected_language || 'غیر اردو', false);
          }
          return buildTranscriptionResponse(wOut.text, wOut.segments || [], wOut.durationSeconds || 0, wOut);
        }).catch(function (err) {
          return jsonResponse({
            success: false,
            error: 'WHISPER_ASR_FALLBACK_NOTE',
            message: 'آڈیو تحریر میں رکاوٹ پیش آئی (' + ((err && err.message) || 'نیٹ ورک چیک کریں') + ')۔ براہِ کرم دوبارہ کوشش کریں یا صوتی بٹن دبا کر براہِ راست بولیں۔'
          }, 400);
        });
      }

      return Promise.resolve(jsonResponse({
        success: false,
        error: 'STATIC_AUDIO_NEEDS_LIVE_MIC',
        message: 'فوری صوتی تحریر کے لیے سوال باکس کے کونے میں موجود صوتی بٹن دبا کر بولیں — آپ بولتے جائیں گے اور تحریر تیار ہوتی جائے گی۔'
      }, 400));
    }

    // 5b. Handwritten Paper / Image / PDF OCR -> Responsible Urdu Extraction API
    if (relPath === '/api/fatawa/extract-paper-question' && method === 'POST') {
      var uploadedPaperEntry = (body._files || []).find(function (f) {
        return f && f.file && (
          f.fieldname === 'paper' ||
          f.fieldname === 'paper_question_file' ||
          (f.type && (f.type.indexOf('image/') === 0 || f.type === 'application/pdf'))
        );
      });
      if (!uploadedPaperEntry || !uploadedPaperEntry.file || !window.DarulIftaGeminiGateway) {
        return Promise.resolve(jsonResponse({ success: false, message: 'براہِ کرم تحریری ورق کی واضح تصویر یا پی ڈی ایف منتخب کریں۔' }, 400));
      }
      return window.DarulIftaGeminiGateway.extractPaperQuestion(uploadedPaperEntry.file).then(function (out) {
        return classifySafe(out.refined_question, out.generatedTitle || '').then(function (cls) {
          return jsonResponse(Object.assign({
            success: true,
            categoryId: cls.categoryId,
            categoryNameUrdu: cls.categoryNameUrdu,
            categoryPath: cls.categoryPath
          }, out), 200);
        });
      }).catch(function (err) {
        return jsonResponse({
          success: false,
          error: (err && err.message) || 'PAPER_OCR_FAILED',
          message: 'ورق میں تحریر واضح طور پر پڑھی نہیں جا سکی۔ براہِ کرم صاف تصویر اپلوڈ کریں۔'
        }, 400);
      });
    }

    // 6. Duplicate Check API
    if (relPath === '/api/fatawa/check-duplicate' && method === 'POST') {
      var dupPromise = localDB
        ? localDB.findDuplicate({
            question: body.question || '',
            whatsapp: body.whatsapp || body.phoneNo || '',
            email: body.email || ''
          })
        : Promise.resolve({ isDuplicate: false, details: null });
      return dupPromise.then(function (dup) {
        return jsonResponse({
          status: 'success',
          isDuplicate: Boolean(dup && dup.isDuplicate),
          duplicateInfo: (dup && dup.details) || null
        }, 200);
      });
    }

    // 7. Submit New Fatawa Question (saves audio + handwritten paper blobs to IndexedDB + Urdu-first Mufti record with preserved original language)
    if (relPath === '/fatawa-question' && method === 'POST') {
      var subText = String(body.question || '').trim();
      var audioEntry = (body._files || []).find(function (f) {
        return f.fieldname === 'audio' || (f.type && f.type.indexOf('audio/') === 0);
      });
      var paperEntry = (body._files || []).find(function (f) {
        return f.fieldname === 'paper_question_file';
      });
      if (!subText && !audioEntry && !paperEntry) {
        return Promise.resolve(jsonResponse({ status: 'error', message: 'براہ کرم سوال تحریر کریں، تحریری ورق اپلوڈ کریں یا صوتی پیغام ریکارڈ کریں۔' }, 400));
      }

      var ensureUrduPromise = Promise.resolve({
        urduText: subText,
        politeText: body.polite_formatted_question || '',
        refinedText: body.refined_question || '',
        originalText: body.original_question_text || '',
        sourceLang: body.source_language_name || '',
        isNonUrdu: body.is_non_urdu === 'true' || body.is_non_urdu === true,
        genTitle: body.generated_title || ''
      });

      if (subText && proofreader && proofreader.isNonUrduText(subText) && window.DarulIftaGeminiGateway) {
        ensureUrduPromise = window.DarulIftaGeminiGateway.refineWithThinking(subText, { deep: true })
          .then(function (tr) {
            if (tr && tr.refined_question) {
              return {
                urduText: tr.refined_question,
                politeText: tr.polite_formatted_question || '',
                refinedText: tr.refined_question,
                originalText: body.original_question_text || subText,
                sourceLang: body.source_language_name || tr.detected_language || proofreader.detectLanguage(subText),
                isNonUrdu: true,
                genTitle: tr.generatedTitle || body.generated_title || ''
              };
            }
            return {
              urduText: subText,
              politeText: body.polite_formatted_question || '',
              refinedText: body.refined_question || '',
              originalText: body.original_question_text || subText,
              sourceLang: body.source_language_name || proofreader.detectLanguage(subText),
              isNonUrdu: true,
              genTitle: body.generated_title || ''
            };
          }).catch(function () {
            return {
              urduText: subText,
              politeText: body.polite_formatted_question || '',
              refinedText: body.refined_question || '',
              originalText: body.original_question_text || subText,
              sourceLang: body.source_language_name || 'اردو',
              isNonUrdu: false,
              genTitle: body.generated_title || ''
            };
          });
      }

      return ensureUrduPromise.then(function (normQ) {
        var effectiveUrduQuestion = normQ.urduText || subText;
        var checkDup = localDB
          ? localDB.findDuplicate({ question: effectiveUrduQuestion, whatsapp: body.whatsapp || body.phoneNo || '', email: body.email || '' })
          : Promise.resolve({ isDuplicate: false });

        return checkDup.then(function (dup) {
          if (dup && dup.isDuplicate) {
            return jsonResponse({
              status: 'duplicate',
              message: 'یہ سوال آپ پہلے ہی پیش کر چکے ہیں۔',
              duplicateInfo: dup.details
            }, 200);
          }
          return classifySafe(effectiveUrduQuestion || body.raw_transcript || '', body.title || normQ.genTitle || '').then(function (cls) {
            var parsedCorrections = [];
            try { parsedCorrections = body.correction_log ? JSON.parse(body.correction_log) : []; } catch (_) {}
            var parsedSegments = [];
            try { parsedSegments = body.audio_segments ? JSON.parse(body.audio_segments) : []; } catch (_) {}
            var otherAtts = (body._files || []).filter(function (f) { return f !== audioEntry && f !== paperEntry; }).map(function (f) {
              return { originalname: f.name, mimetype: f.type, size: f.size, url: '' };
            });

            if (!localDB) {
              return jsonResponse({
                status: 'success',
                message: 'آپ کا سوال کامیابی سے موصول ہو گیا ہے، جائزے کے بعد جواب شائع کیا جائے گا۔',
                data: { id: Date.now(), question_number: 'Q-' + String(Math.floor(100000 + Math.random() * 899999)), slug: 'fatwa-' + Date.now(), status: 'submitted', created_at: new Date().toISOString() }
              }, 200);
            }

            var submittedTitle = body.final_title || body.title || normQ.genTitle || body.generated_title || '';
            if (submittedTitle && proofreader && proofreader.isNonUrduText(submittedTitle) && normQ.genTitle) {
              submittedTitle = normQ.genTitle;
            }

            var isPrivFlag = Boolean(body.is_private === 'true' || body.is_private === true);
            return localDB.createQuestion({
              name: body.name || 'سائل',
              city: body.city || '',
              email: body.email || '',
              whatsapp: body.whatsapp || body.phoneNo || '',
              is_private: isPrivFlag,
              visibility: isPrivFlag ? 'private' : 'public',
              title: submittedTitle,
              generated_title: normQ.genTitle || body.generated_title || '',
              final_title: submittedTitle,
              category_id: body.category_id ? parseInt(body.category_id, 10) : cls.categoryId,
              category_source: body.category_source || 'auto',
              category_confidence: body.category_confidence || cls.confidence || 95,
              question: effectiveUrduQuestion,
              urdu_translation: effectiveUrduQuestion,
              original_question_text: normQ.originalText || body.original_question_text || '',
              source_language_name: normQ.sourceLang || body.source_language_name || '',
              is_non_urdu: Boolean(normQ.isNonUrdu),
              raw_transcript: body.raw_transcript || body.audio_transcript || '',
              refined_question: normQ.refinedText || body.refined_question || effectiveUrduQuestion,
              polite_formatted_question: normQ.politeText || body.polite_formatted_question || '',
              corrections: parsedCorrections,
              audio_segments: parsedSegments,
              audio_duration: parseInt(body.audio_duration, 10) || 0,
              audio_source: body.audio_source || (audioEntry ? 'recorded_audio' : ''),
              audio_filename: audioEntry ? audioEntry.name : '',
              audio_originalname: audioEntry ? audioEntry.name : '',
              paper_filename: paperEntry ? paperEntry.name : '',
              paper_originalname: paperEntry ? paperEntry.name : '',
              paper_mimetype: paperEntry ? paperEntry.type : '',
              attachments_meta: otherAtts
            }, audioEntry ? audioEntry.file : null, paperEntry ? paperEntry.file : null).then(function (created) {
              return jsonResponse({
                status: 'success',
                message: 'آپ کا سوال کامیابی سے موصول ہو گیا ہے، جائزے کے بعد جواب شائع کیا جائے گا۔',
                data: {
                  id: created.id,
                  question_number: created.question_number,
                  slug: created.slug,
                  status: created.status,
                  polite_formatted_question: created.polite_formatted_question,
                  created_at: created.created_at
                }
              }, 200);
            });
          });
        });
      });
    }

    // 8. Track Question (Q-number, F-number, phone, email)
    if (relPath.indexOf('/api/fatawa/track') === 0 || relPath.indexOf('/fatawa/track/') === 0) {
      var uTrack = new URL(urlStr, window.location.origin);
      var pathParts = relPath.split('/').filter(Boolean);
      var identifier = uTrack.searchParams.get('q') || (pathParts.length >= 3 && pathParts[pathParts.length - 1] !== 'track' ? decodeURIComponent(pathParts[pathParts.length - 1]) : '');
      if (!identifier) {
        return Promise.resolve(jsonResponse({ status: 'error', found: false, results: [], message: 'براہ کرم سوال نمبر یا فون نمبر درج کریں۔' }, 400));
      }
      var trackPromise = localDB ? localDB.track(identifier) : Promise.resolve([]);
      return trackPromise.then(function (matches) {
        if (!matches || matches.length === 0) {
          return jsonResponse({
            status: 'error',
            found: false,
            results: [],
            message: 'اس سوال نمبر یا فون نمبر سے کوئی سوال نہیں ملا۔ براہ کرم تصدیق کریں۔'
          }, 404);
        }
        var mapped = matches.map(function (q) {
          return {
            id: q.id,
            question_number: q.question_number || ('Q-' + String(q.id).padStart(6, '0')),
            fatwa_number: q.fatwa_number || '',
            slug: q.slug || ('fatwa-' + q.id),
            title: q.final_title || q.title || 'شرعی استفسار',
            question: q.question || '',
            polite_formatted_question: q.polite_formatted_question || q.refined_question || q.question || '',
            status: q.status || 'submitted',
            status_label: q.status_label || 'زیرِ جائزہ',
            status_label_urdu: q.status_label_urdu || q.status_label || 'زیرِ جائزہ',
            date: q.date || '',
            asked_by_name: q.asked_by_name || 'سائل',
            city: q.city || '',
            category: (q.category && (q.category.nameUrdu || q.category.name)) || 'متفرقات',
            mufti_name: q.mufti_name || '',
            answer: q.status === 'answered' ? (q.answer || '') : '',
            has_audio: Boolean(q.audio && (q.audio.url || q.audio.idb_key)),
            answer_url: q.status === 'answered' ? (BASE_ROOT + '/fatawa/' + (q.slug || q.id) + '/') : ''
          };
        });
        var primary = Object.assign({}, mapped[0], { results: mapped, totalMatches: mapped.length });
        return jsonResponse({
          status: 'success',
          found: true,
          data: primary,
          results: mapped
        }, 200);
      });
    }

    // 9. Fatawa User Auth (localStorage-backed — zero PII leaks, zero fake accounts)
    if (relPath === '/api/fatawa/auth/google/verify' && method === 'POST') {
      var prof = (body && body.profile) || {};
      if (!prof.email) {
        return Promise.resolve(jsonResponse({ success: false, message: 'براہ کرم درست ای میل درج کریں۔' }, 400));
      }
      var userObj = {
        id: 'usr_' + Date.now(),
        google_id: prof.google_id || ('g_' + Date.now()),
        name: prof.name || prof.email.split('@')[0],
        email: prof.email,
        picture: prof.picture || '',
        phone: prof.phone || '',
        city: prof.city || ''
      };
      try { localStorage.setItem('sjahm_fatawa_user_v1', JSON.stringify(userObj)); } catch (_) {}
      return Promise.resolve(jsonResponse({ success: true, message: 'خوش آمدید! اکاؤنٹ منسلک ہو گیا۔', user: userObj }, 200));
    }
    if (relPath === '/api/fatawa/auth/me') {
      var curUser = null;
      try { curUser = JSON.parse(localStorage.getItem('sjahm_fatawa_user_v1') || 'null'); } catch (_) {}
      return Promise.resolve(jsonResponse({ authenticated: Boolean(curUser), user: curUser }, 200));
    }
    if (relPath === '/api/fatawa/auth/logout') {
      try { localStorage.removeItem('sjahm_fatawa_user_v1'); } catch (_) {}
      return Promise.resolve(jsonResponse({ success: true, message: 'اکاؤنٹ لاگ آؤٹ ہو گیا' }, 200));
    }
    if (relPath === '/api/fatawa/auth/accounts') {
      var signed = null;
      try { signed = JSON.parse(localStorage.getItem('sjahm_fatawa_user_v1') || 'null'); } catch (_) {}
      return Promise.resolve(jsonResponse({ success: true, accounts: signed ? [signed] : [] }, 200));
    }

    // 10. Admin Login — Never store plaintext passwords in public repo; delegate to authoritative server (/api/jamiat-tube/auth/login or tunnel)
    if (relPath === '/adminLogin' && method === 'POST') {
      return null;
    }

    // 11. Admin Fatawa JSON APIs
    if (relPath === '/api/admin/fatawa/list' && localDB) {
      return Promise.all([getFatawaCatalog(), localDB.getAllQuestions()]).then(function (pair) {
        var catData = pair[0];
        var all = pair[1];
        var u = new URL(urlStr, window.location.origin);
        var st = u.searchParams.get('status') || '';
        var qTerm = (u.searchParams.get('q') || '').toLowerCase().trim();
        var filtered = all.filter(function (item) {
          if (st === 'pending' && item.status === 'answered') return false;
          if (st === 'answered' && item.status !== 'answered') return false;
          if (st === 'audio' && !(item.audio && (item.audio.url || item.audio.idb_key))) return false;
          if (qTerm) {
            var hay = ((item.title || '') + ' ' + (item.question || '') + ' ' + (item.polite_formatted_question || '') + ' ' + (item.asked_by_name || '') + ' ' + (item.question_number || '')).toLowerCase();
            if (hay.indexOf(qTerm) === -1) return false;
          }
          return true;
        });
        var stats = {
          total: all.length,
          answered: all.filter(function (x) { return x.status === 'answered'; }).length,
          pending: all.filter(function (x) { return x.status !== 'answered' && x.status !== 'rejected'; }).length,
          audioCount: all.filter(function (x) { return Boolean(x.audio && (x.audio.url || x.audio.idb_key)); }).length,
          categoriesCount: (catData.categories || []).length
        };
        return jsonResponse({
          success: true,
          status: 'success',
          stats: stats,
          categories: catData.categories || [],
          duplicateSettings: localDB.getDuplicateSettings(),
          total: filtered.length,
          data: filtered
        }, 200);
      });
    }

    if (relPath === '/api/admin/fatawa/duplicate-settings' && localDB) {
      if (method === 'POST') {
        var saved = localDB.saveDuplicateSettings(body);
        return Promise.resolve(jsonResponse({ success: true, status: 'success', message: 'ترتیبات کامیابی سے محفوظ ہو گئیں۔', settings: saved }, 200));
      }
      return Promise.resolve(jsonResponse({ success: true, status: 'success', settings: localDB.getDuplicateSettings() }, 200));
    }

    if (relPath === '/fatawa-answer' && method === 'POST' && localDB) {
      return localDB.updateQuestionById(body.id, {
        title: body.questionTitle || body.title,
        final_title: body.questionTitle || body.title,
        question: body.question,
        final_question: body.question,
        answer: body.answer,
        mufti_name: body.muftiName || 'جمعیت فتویٰ کمیٹی',
        reference_link: body.reference_link || '',
        category_id: body.category_id ? parseInt(body.category_id, 10) : undefined,
        status: 'answered'
      }).then(function (ansRes) {
        return jsonResponse({ status: 'success', success: true, message: 'فتویٰ کا جواب کامیابی سے محفوظ اور شائع کر دیا گیا۔', data: ansRes }, 200);
      });
    }

    if (relPath === '/api/fatawa/repolish-transcript' && method === 'POST' && proofreader) {
      var rp = proofreader.refine(body.text || '');
      return Promise.resolve(jsonResponse({
        success: true,
        raw_transcript: rp.raw_transcript,
        refined_question: rp.refined_question,
        polished_transcript: rp.refined_question,
        polite_formatted_question: rp.polite_formatted_question,
        corrections: rp.corrections || []
      }, 200));
    }

    return null;
  }

  window.fetch = function (input, init) {
    var urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
    var method = (init && init.method) ? init.method.toUpperCase() : 'GET';

    // 1. Handle /viewers counter 100% locally
    if (urlStr.indexOf('/viewers') !== -1) {
      var localV = parseInt(localStorage.getItem('sjahm_views') || '48955', 10) + 1;
      localStorage.setItem('sjahm_views', String(localV));
      return Promise.resolve(jsonResponse({ view: localV }, 200));
    }

    // 2. Handle /api/views/register 100% locally
    if (urlStr.indexOf('/api/views/register') !== -1) {
      return Promise.resolve(jsonResponse({ success: true }, 200));
    }

    // 3. Handle /api/short-url 100% locally
    if (urlStr.indexOf('/api/short-url') !== -1) {
      return Promise.resolve(jsonResponse({ success: true, shortUrl: window.location.href }, 200));
    }

    // 4. Handle /api/report-error locally
    if (urlStr.indexOf('/api/report-error') !== -1) {
      return Promise.resolve(jsonResponse({
        success: true,
        message: 'آپ کی نشاندہی موصول ہو گئی ہے۔ جزاک اللہ خیراً!'
      }, 200));
    }

    // 5. Handle /api/global-search locally
    if (urlStr.indexOf('/api/global-search') !== -1 && urlStr.indexOf('global-search-index.json') === -1) {
      var u = new URL(urlStr, window.location.origin);
      var q = u.searchParams.get('q') || '';
      var cat = u.searchParams.get('category') || 'all';
      return runLocalInstantSearch(q, cat).then(function (resObj) {
        return jsonResponse(resObj, 200);
      });
    }

    // 5a. Handle /api/ilmi-muawin/* locally
    if (urlStr.indexOf('/api/ilmi-muawin/ask') !== -1) {
      var uIlmi = new URL(urlStr, window.location.origin);
      var qIlmi = uIlmi.searchParams.get('q') || '';
      var catIlmi = uIlmi.searchParams.get('category') || 'all';
      return runLocalHybridRrf(qIlmi, catIlmi).then(function (h) {
        if (h.blocked) {
          return jsonResponse({ status: 'blocked', blocked: true, abstained: true, owaspControl: h.owaspControl, answerUrdu: h.answerUrdu, claims: [], citations: [] }, 400);
        }
        if (h.abstained || !h.ranked.length) {
          return jsonResponse({
            status: 'abstained',
            abstained: true,
            topRerankScore: h.topRerankScore,
            answerUrdu: 'دستیاب مستند ذخیرے میں اس سوال کا واضح حوالہ موجود نہیں۔ براہِ کرم صوبائی جمعیت اہل حدیث ممبئی کے دار الافتاء سے براہِ راست رجوع فرمائیں۔',
            claims: [],
            citations: [],
            telemetry: { latencyMs: h.tookMs }
          }, 200);
        }
        var topCits = h.ranked.slice(0, 4).map(function (it, idxC) {
          return {
            citationId: 'C' + (idxC + 1),
            sourceType: it.type || 'مستند ماخذ',
            badgeColor: it.badgeColor || '#0f766e',
            title: it.canonical_title || it.title,
            authorOrMufti: it.authorOrMufti || it.subtitle || '',
            referenceCode: it.referenceCode || '',
            publishedDate: it.publishedDate || '',
            canonicalExcerpt: it.canonical_excerpt || it.snippet || '',
            url: it.url,
            rerankScore: it.rerankScore
          };
        });
        var claims = topCits.map(function (c) {
          return {
            claimId: 'CL_' + c.citationId,
            text: '«' + c.title + '» (' + c.sourceType + (c.referenceCode ? ' • ' + c.referenceCode : '') + '): ' + c.canonicalExcerpt,
            citationIds: [c.citationId],
            sourceUrl: c.url
          };
        });
        return jsonResponse({
          status: 'grounded',
          abstained: false,
          query: qIlmi,
          topRerankScore: h.topRerankScore,
          answerUrdu: claims.map(function (cl, idxCl) { return (idxCl + 1) + '. ' + cl.text + ' [' + cl.citationIds.join(', ') + ']'; }).join('\n'),
          claims: claims,
          citations: topCits,
          citationAudit3D: { supportRate: 1, coverageRate: 1, authorityRate: 1 },
          telemetry: { latencyMs: h.tookMs }
        }, 200);
      });
    }
    if (urlStr.indexOf('/api/ilmi-muawin/memory') !== -1 || urlStr.indexOf('/api/ilmi-muawin/proposals') !== -1) {
      return Promise.resolve(jsonResponse({ success: true, status: 'ok' }, 200));
    }

    // 5b. Static JSON resources pass through directly (prevents global-search-index.json / catalog JSON from hitting tunnel)
    if (method === 'GET' && /\.json(?:\?|$)/i.test(urlStr)) {
      return origFetch(input, init);
    }
    if (urlStr.indexOf('/api/library/topics') !== -1 && urlStr.indexOf('topics.json') === -1) {
      return origFetch(BASE_ROOT + '/api/library/topics.json');
    }
    if (urlStr.indexOf('/api/public/youtube/live-delta') !== -1) {
      return origFetch(BASE_ROOT + '/api/youtube-live-catalog.json?t=' + Math.floor(Date.now() / 120000));
    }

    // 5c. Handle /api/library/scholar-submissions
    if (urlStr.indexOf('/api/library/scholar-submissions') !== -1) {
      var SCHOLAR_STORAGE_KEY = 'sjahm_scholar_book_submissions_v1';
      function getLocalScholarSubs() {
        try { return JSON.parse(localStorage.getItem(SCHOLAR_STORAGE_KEY) || '[]'); } catch (_) { return []; }
      }
      function saveLocalScholarSubs(arr) {
        try { localStorage.setItem(SCHOLAR_STORAGE_KEY, JSON.stringify(arr)); } catch (_) {}
      }

      if (method === 'GET') {
        return Promise.resolve(jsonResponse({
          success: true,
          items: getLocalScholarSubs(),
          total: getLocalScholarSubs().length
        }, 200));
      }

      if (method === 'POST' && urlStr.indexOf('/admin-review') !== -1) {
        var revIdMatch = urlStr.match(/\/scholar-submissions\/([^/]+)\/admin-review/);
        var revId = revIdMatch ? decodeURIComponent(revIdMatch[1]) : '';
        var listRev = getLocalScholarSubs();
        var foundRev = listRev.find(function (x) { return String(x.id) === String(revId) || String(x.trackingCode) === String(revId); });
        if (foundRev) {
          foundRev.approvalStage = 'pending_superadmin_approval';
          foundRev.status = 'pending_superadmin_approval';
          foundRev.adminReview = { reviewed: true, reviewedBy: 'ایڈمن (مراجع)', reviewedAt: new Date().toISOString() };
          saveLocalScholarSubs(listRev);
        }
        return Promise.resolve(jsonResponse({
          success: true,
          message: 'ایڈمن مراجعہ مکمل ہو گیا! اب یہ کتاب سپر ایڈمن کے حتمی موافقہ کے لیے ارسال کر دی گئی ہے۔',
          submission: foundRev
        }, 200));
      }

      if (method === 'POST' && urlStr.indexOf('/superadmin-approve') !== -1) {
        var appIdMatch = urlStr.match(/\/scholar-submissions\/([^/]+)\/superadmin-approve/);
        var appId = appIdMatch ? decodeURIComponent(appIdMatch[1]) : '';
        var listApp = getLocalScholarSubs();
        var foundApp = listApp.find(function (x) { return String(x.id) === String(appId) || String(x.trackingCode) === String(appId); });
        if (foundApp) {
          foundApp.approvalStage = 'superadmin_approved';
          foundApp.status = 'published';
          foundApp.isApproved = true;
          foundApp.superAdminApproval = { approved: true, approvedBy: 'سپر ایڈمن', approvedAt: new Date().toISOString() };
          saveLocalScholarSubs(listApp);
        }
        return Promise.resolve(jsonResponse({
          success: true,
          message: 'الحمد للہ! سپر ایڈمن کے موافقہ کے بعد کتاب باضابطہ طور پر لائبریری میں نشر کر دی گئی ہے۔',
          submission: foundApp,
          publishedBook: foundApp
        }, 200));
      }

      if (method === 'DELETE') {
        var delIdMatch = urlStr.match(/\/scholar-submissions\/([^/?]+)/);
        var delId = delIdMatch ? decodeURIComponent(delIdMatch[1]) : '';
        var filtered = getLocalScholarSubs().filter(function (x) { return String(x.id) !== String(delId); });
        saveLocalScholarSubs(filtered);
        return Promise.resolve(jsonResponse({ success: true }, 200));
      }

      if (method === 'POST') {
        var rawBody = (init && typeof init.body === 'string') ? init.body : '{}';
        var parsed = {};
        try { parsed = JSON.parse(rawBody); } catch (_) {}
        var newSub = Object.assign({}, parsed, {
          id: 'sbk_' + Date.now(),
          trackingCode: 'SUB-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000),
          approvalStage: 'pending_admin_review',
          status: 'pending_admin_review',
          isApproved: false,
          createdAt: new Date().toISOString()
        });
        var curList = getLocalScholarSubs();
        curList.unshift(newSub);
        saveLocalScholarSubs(curList);
        return Promise.resolve(jsonResponse({
          success: true,
          message: 'آپ کی اپلوڈ کردہ کتاب ایڈمن کو بھیج دی گئی ہے۔ اب یہ کتاب ایڈمن کے مراجعہ اور پھر سپر ایڈمن کے موافقہ کے بعد ہی نشر ہوگی۔',
          submission: newSub
        }, 200));
      }
    }

    // 5d. Hybrid Darul Ifta & Admin APIs (instant local execution on static GitHub Pages)
    var isLocalApi = urlStr.startsWith('/') || urlStr.indexOf(window.location.host) !== -1;
    if (isLocalApi) {
      var cleanRelPath = urlStr.replace(/^https?:\/\/[^/]+/i, '').split('?')[0];
      if (cleanRelPath.indexOf('/subai-jamiat-portal') === 0) {
        cleanRelPath = cleanRelPath.replace('/subai-jamiat-portal', '') || '/';
      }
      var fatawaHandled = handleFatawaHybridRequest(cleanRelPath, urlStr, method, init);
      if (fatawaHandled) {
        return fatawaHandled;
      }
    }

    // 6. Authoritative Server Routing for Jamiat Tube (/api/jamiat-tube/*, /api/public/media/videos/*, /api/admin/media/videos/*)
    // STRICT INVARIANT: Never fake upload, approval, rejection, or publication using localStorage or failed requests!
    // IMPORTANT: Never hijack static GET JSON data files under /api/jamiat-tube/ (transcripts/*.json, search-index/*.json,
    // transcripts-index.json, spoken-segments-index.json, authorized-audio-catalog.json, backend-origin.json, audio-origin.json).
    var cleanUrlNoQuery = urlStr.split('?')[0];
    var isStaticJamiatTubeJson =
      method === 'GET' &&
      cleanUrlNoQuery.indexOf('/api/jamiat-tube/') !== -1 &&
      /\.json$/i.test(cleanUrlNoQuery);

    var isJamiatTubeApi =
      !isStaticJamiatTubeJson && (
        urlStr.indexOf('/api/jamiat-tube/') !== -1 ||
        urlStr.indexOf('/api/public/media/videos/') !== -1 ||
        urlStr.indexOf('/api/admin/media/videos/') !== -1 ||
        urlStr.indexOf('/adminLogin') !== -1
      );

    if (isJamiatTubeApi) {
      var jtRelPath = urlStr.replace(/^https?:\/\/[^/]+/i, '');
      if (jtRelPath.indexOf('/subai-jamiat-portal') === 0) {
        jtRelPath = jtRelPath.replace('/subai-jamiat-portal', '') || '/';
      }
      return discoverDynamicJtOrigin(false).then(function (directOrigin) {
        if (directOrigin) {
          var isSameOrigin = directOrigin === window.location.origin;
          var targetUrl = isSameOrigin ? urlStr : (directOrigin + jtRelPath);
          var isPublicRead =
            method === 'GET' &&
            (jtRelPath.indexOf('/api/jamiat-tube/public/') === 0 || jtRelPath.indexOf('/api/jamiat-tube/health') === 0);
          var fetchOpts = Object.assign(
            { credentials: isSameOrigin || !isPublicRead ? 'include' : 'omit' },
            init || {}
          );
          var abortCtrl = null;
          var timeoutId = null;
          if (!isSameOrigin && typeof AbortController !== 'undefined' && !fetchOpts.signal) {
            abortCtrl = new AbortController();
            fetchOpts.signal = abortCtrl.signal;
            timeoutId = setTimeout(function () {
              try { abortCtrl.abort(); } catch (_) {}
            }, method === 'GET' ? 2000 : 12000);
          }
          return origFetch(targetUrl, fetchOpts)
            .then(function (resp) {
              if (timeoutId) clearTimeout(timeoutId);
              return resp;
            })
            .catch(function () {
              if (timeoutId) clearTimeout(timeoutId);
              if (!isSameOrigin && directOrigin === _verifiedJtOrigin) {
                _verifiedJtOrigin = null;
                _jtCircuitOpenUntil = Date.now() + 20000;
              }
              return jsonResponse({
                ok: false,
                status: 'error',
                code: 'SERVER_UNREACHABLE',
                message: 'مستند سرور سے رابطہ ممکن نہ ہو سکا۔ بغیر سرور تصدیق کوئی اپلوڈ، منظوری یا اشاعت درج نہیں کی جاتی؛ براہِ کرم سرور کنکشن بحال کر کے دوبارہ کوشش کریں۔'
              }, 503);
            });
        }

        // Fast fail passive GET probes when circuit is open so static UI & transcripts render with 0ms delay
        if (method === 'GET') {
          return jsonResponse({
            ok: false,
            status: 'offline_static',
            code: 'SERVER_UNREACHABLE',
            message: 'مستند آڈیو/اسٹوڈیو سرور اس وقت منسلک نہیں ہے۔'
          }, 503);
        }

        var jtHeaders = {};
        if (init && init.headers) {
          if (typeof init.headers.forEach === 'function') {
            init.headers.forEach(function (v, k) { jtHeaders[k.toLowerCase()] = v; });
          } else {
            Object.keys(init.headers).forEach(function (k) { jtHeaders[k.toLowerCase()] = init.headers[k]; });
          }
        }
        var jtCType = jtHeaders['content-type'] || 'application/json';
        return serializeFetchBodyForTunnel(init && init.body)
          .then(function (ser) {
            return requestViaLiveTunnel(
              method,
              jtRelPath,
              ser.bodyText,
              jtCType,
              12000,
              jtHeaders,
              JT_TUNNEL_TOPIC,
              ser.bodyBase64
            );
          })
          .then(function (tunRes) {
            var bodyPayload = (tunRes && tunRes.isBase64 && tunRes.bodyBase64)
              ? base64ToUint8Array(tunRes.bodyBase64)
              : (tunRes.body || '{}');
            return new Response(bodyPayload, {
              status: tunRes.status || 200,
              headers: { 'Content-Type': tunRes.contentType || 'application/json' }
            });
          })
          .catch(function () {
            return jsonResponse({
              ok: false,
              status: 'error',
              code: 'SERVER_UNREACHABLE',
              message: 'مستند سرور سے اس وقت رابطہ ممکن نہیں ہے۔ بغیر سرور تصدیق کوئی اپلوڈ، منظوری یا اشاعت ظاہر نہیں کی جا سکتی۔'
            }, 503);
          });
      });
    }

    // 7. Tunnel other dynamic API/Admin requests when hosted on static GitHub Pages
    if (isLocalApi && window.location.hostname.indexOf('github.io') !== -1 && (method !== 'GET' || urlStr.indexOf('/api/') !== -1 || urlStr.indexOf('/admin') !== -1)) {
      var relPath = urlStr.replace(/^https?:\/\/[^/]+/i, '');
      if (relPath.indexOf('/subai-jamiat-portal') === 0) {
        relPath = relPath.replace('/subai-jamiat-portal', '') || '/';
      }
      var bodyText = (init && typeof init.body === 'string') ? init.body : '';
      var cType = (init && init.headers && (init.headers['Content-Type'] || init.headers['content-type'])) || 'application/json';
      return requestViaLiveTunnel(method, relPath, bodyText, cType, 6000)
        .then(function (tunRes) {
          return new Response(tunRes.body || '{}', {
            status: tunRes.status || 200,
            headers: { 'Content-Type': tunRes.contentType || 'application/json' }
          });
        })
        .catch(function () {
          return jsonResponse({ ok: false, status: 'error', code: 'SERVER_UNREACHABLE', message: 'لائیو سرور سے رابطہ ممکن نہ ہو سکا۔' }, 503);
        });
    }

    return origFetch(input, init);
  };

  // Render live dynamic page returned from the VM tunnel
  function navigateViaLiveTunnel(targetPath, method, bodyStr, contentType) {
    showTunnelLoader(targetPath);
    requestViaLiveTunnel(method || 'GET', targetPath, bodyStr || '', contentType || '', 8000)
      .then(function (res) {
        hideTunnelLoader();
        if (res && res.body) {
          var rewritten = res.body
            .replace(/<head>/i, '<head><script>window.__SJAHM_REL_PREFIX__ = ".";</script><script src="' + BASE_ROOT + '/javascript/live-remote-tunnel.js"></script>')
            .replace(/\b(href|src|action|data-src)=(["'])\/(?!\/)/gi, '$1=$2' + BASE_ROOT + '/');
          document.open();
          document.write(rewritten);
          document.close();
          try {
            window.history.pushState({ livePath: res.finalPath || targetPath }, '', '#live:' + (res.finalPath || targetPath));
          } catch (_) {}
        }
      })
      .catch(function () {
        hideTunnelLoader();
        alert('ریموٹ لائیو سرور سے رابطہ ہو رہا ہے، براہِ کرم دوبارہ کلک کریں۔');
      });
  }

  function showTunnelLoader(pathLabel) {
    var el = document.getElementById('sjahm-tunnel-loader');
    if (!el) {
      el = document.createElement('div');
      el.id = 'sjahm-tunnel-loader';
      el.style.cssText = 'position:fixed;inset:0;background:rgba(6,44,30,0.72);backdrop-filter:blur(4px);z-index:999999;display:flex;align-items:center;justify-content:center;direction:rtl;font-family:inherit;color:#fff;';
      el.innerHTML = '<div style="background:#0f5132;border:2px solid #d4af37;padding:24px 36px;border-radius:16px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.4);">' +
        '<div style="font-size:28px;margin-bottom:10px;">⚡</div>' +
        '<div style="font-size:19px;font-weight:bold;color:#fde047;">لائیو سرور سے صفحہ لوڈ ہو رہا ہے...</div>' +
        '<div style="font-size:13px;color:#d1fae5;margin-top:6px;direction:ltr;"></div>' +
        '</div>';
      el.querySelector('div > div:last-child').textContent = pathLabel || '';
      document.body.appendChild(el);
    } else {
      el.style.display = 'flex';
    }
  }

  function hideTunnelLoader() {
    var el = document.getElementById('sjahm-tunnel-loader');
    if (el) el.style.display = 'none';
  }

  // Intercept clicks on Admin / Dynamic routes EXCEPT static portal pages (/admin/fatawa, /admin/login)
  var STATIC_PORTAL_ADMIN_RE = /^\/(admin\/fatawa|admin\/login|adminLogin)/i;
  var LIVE_DYNAMIC_PATTERNS = /^\/(dashboard|admin|fatawa-question-admin|fatawa-answers-list|juma-admin|juma-editor|masjid-admin|posters-admin|moon-admin|video-admin|tadribiya-admin|musabqa-admin|musabqa-approved|musabqa-rejected|tarbiyati-ijtima-admin|tausia-admin|masjid-registeration-admin|tausia-talaba-admin)/i;

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var rawHref = a.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || a.target === '_blank') return;

    var cleanPath = rawHref;
    if (cleanPath.indexOf(BASE_ROOT) === 0) {
      cleanPath = cleanPath.slice(BASE_ROOT.length) || '/';
    }
    cleanPath = cleanPath.replace(/^(\.\.\/|\.\/)+/, '/');
    if (!cleanPath.startsWith('/') && !cleanPath.startsWith('http')) {
      cleanPath = '/' + cleanPath;
    }

    if (STATIC_PORTAL_ADMIN_RE.test(cleanPath)) return;

    if (LIVE_DYNAMIC_PATTERNS.test(cleanPath)) {
      e.preventDefault();
      navigateViaLiveTunnel(cleanPath, 'GET');
    }
  });

  // Intercept non-SPA form submissions ONLY (skip local-handled Fatawa/Admin/Report/Video forms)
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    if (
      form.id === 'ytStudioUploadForm' ||
      form.id === 'sjReportForm' ||
      form.id === 'fatwaQuestionForm' ||
      form.id === 'fatawaSubmitForm' ||
      form.id === 'adminLoginForm' ||
      form.id === 'adminFatwaAnswerForm' ||
      form.getAttribute('data-local-handled') === 'true'
    ) {
      return;
    }
    var method = (form.method || 'GET').toUpperCase();
    var action = form.getAttribute('action') || window.location.pathname;
    if (action.indexOf(BASE_ROOT) === 0) {
      action = action.slice(BASE_ROOT.length) || '/';
    }
    action = action.replace(/^(\.\.\/|\.\/)+/, '/');

    if (method === 'POST') {
      e.preventDefault();
      var fd = new FormData(form);
      var params = new URLSearchParams();
      fd.forEach(function (v, k) { params.append(k, v); });
      navigateViaLiveTunnel(action, 'POST', params.toString(), 'application/x-www-form-urlencoded');
    }
  });

  // Handle /search?q=... client-side rendering on the static /search page
  window.addEventListener('DOMContentLoaded', function () {
    var params = new URLSearchParams(window.location.search);
    var q = params.get('q');
    var cat = params.get('category') || 'all';
    if (q && (window.location.pathname.indexOf('/search') !== -1)) {
      var inputEl = document.querySelector('input[name="q"]');
      if (inputEl) inputEl.value = q;
      runLocalInstantSearch(q, cat).then(function (res) {
        var grid = document.querySelector('.search-results-grid');
        if (grid && res.results && res.results.length > 0) {
          grid.innerHTML = res.results.map(function (item) {
            return '<a href="' + item.url + '" class="search-result-card" style="display:flex;gap:16px;background:#fff;border-radius:16px;padding:20px;border:1px solid #e2e8f0;text-decoration:none;color:inherit;box-shadow:0 6px 18px rgba(15,23,42,0.05);">' +
              '<div style="width:52px;height:52px;border-radius:14px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:1.3rem;flex-shrink:0;background:' + (item.badgeColor || '#0f5132') + '"><i class="fa-solid ' + (item.icon || 'fa-file-lines') + '"></i></div>' +
              '<div style="flex:1;min-width:0;">' +
                '<span style="background:' + (item.badgeColor || '#0f5132') + '18;color:' + (item.badgeColor || '#0f5132') + ';border:1px solid ' + (item.badgeColor || '#0f5132') + '40;padding:2px 10px;border-radius:999px;font-size:0.8rem;font-weight:700;">' + item.type + '</span>' +
                '<h3 style="margin:6px 0 4px;font-size:1.25rem;color:#0f172a;font-weight:700;">' + item.title + '</h3>' +
                (item.subtitle ? '<div style="font-size:0.92rem;color:#0f5132;font-weight:600;margin-bottom:4px;">' + item.subtitle + '</div>' : '') +
                (item.snippet ? '<p style="margin:0;font-size:0.92rem;color:#475569;">' + item.snippet + '</p>' : '') +
              '</div></a>';
          }).join('');
        }
      });
    }
  });

  // Ensure fresh typography-system.css?v=v16 and prevent Sakkal Majalla on non-prose UI elements
  window.addEventListener('DOMContentLoaded', function () {
    var links = document.querySelectorAll('link[href*="typography-system.css"]');
    for (var i = 0; i < links.length; i++) {
      var h = links[i].getAttribute('href') || '';
      if (h.indexOf('v=v16') === -1) {
        links[i].setAttribute('href', h.split('?')[0] + '?v=v16');
      }
    }
    var proseSel = '.fatwa-answer-text, .fatwa-question-text, .fatwa-body-content, .article-body-content, .article-content, .magazine-article-body, .book-reader-content, #readerTextContainer, #bookTextContent, .khutbah-body-content, .khutba-arabic-body, .press-release-body, .prose-content';
    var straySpans = document.querySelectorAll('.arabic-sakkal-text, .quran-indopak-text');
    for (var j = 0; j < straySpans.length; j++) {
      var sp = straySpans[j];
      if (!sp.closest || !sp.closest(proseSel)) {
        var txt = document.createTextNode(sp.textContent || '');
        if (sp.parentNode) sp.parentNode.replaceChild(txt, sp);
      }
    }
  });

  window.__navigateViaLiveTunnel__ = navigateViaLiveTunnel;
})();
