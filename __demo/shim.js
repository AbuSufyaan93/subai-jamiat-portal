/* Subai Jamiat Ahle Hadees Mumbai — v1.1.2 static pages shim (merged into subai-jamiat-portal) (GitHub Pages).
 * Loaded first on every snapshot page. Responsibilities:
 *   1. Map same-origin API GETs to captured JSON snapshots (__api/*.json).
 *   2. Emulate read-only search endpoints client-side with the SAME server logic
 *      (utils/urduArabicNormalize.js + FatawaModel.presearchPublicFatawa + /api/global-search).
 *   3. Block writes (POST/PUT/PATCH/DELETE, form posts, logins) with a clear Urdu notice —
 *      nothing is ever sent anywhere from this static preview.
 *   4. Keep dynamically generated root-relative links/images inside the Pages sub-path.
 *   5. Disable the production service worker on the preview host.
 */
(function () {
  'use strict';
  var BASE = "/subai-jamiat-portal";
  var API = {"/api/library/topics":"a-2548ead33d261354.json"};
  var DEMO_MSG = 'یہ صفحہ GitHub Pages ویب پورٹل پر جامد (Static) شکل میں ہے۔ فارم جمع کرنا، لاگ اِن، فتویٰ/مسجد کی درخواست اور ڈیٹا محفوظ کرنا صرف اصل سرور پر چلتا ہے — یہاں کچھ بھی کہیں نہیں بھیجا جاتا۔';
  var SEARCH_MSG = 'یہ تلاش/ڈیٹا اصل سرور سے آتا ہے اور اس جامد صفحے میں دستیاب نہیں۔';

  // ---------------- verbatim server normalizer (utils/urduArabicNormalize.js) ----------------
  var N = (function () {
    var module = { exports: {} };
    /**
 * Shared Urdu/Arabic Search Normalizer (Phase 4.I).
 *
 * CRITICAL SCHOLARLY RULE:
 *   This module produces a DEDICATED searchable representation ONLY.
 *   Never call this to overwrite, rewrite, or alter stored/displayed religious text.
 *
 * Verified safe normalizations:
 *   - Arabic kaf -> Urdu kaf:              ك (U+0643) -> ک (U+06A9)
 *   - Yeh forms -> Urdu yeh:               ي (U+064A), ى (U+0649), ئ (U+0626) -> ی (U+06CC); ے (U+06D2) -> ی
 *   - Alef variants -> bare alef:          أ إ آ ٱ -> ا
 *   - Waw with hamza -> waw:               ؤ -> و
 *   - Teh marbuta & heh goal variants:     ة (U+0629), ۃ (U+06C3), ۀ (U+06C0), ه (U+0647) -> ہ (U+06C1)
 *     NOTE: Aspirate do-chashmi he (ھ U+06BE) is INTENTIONALLY PRESERVED so Urdu meaning pairs
 *     such as بھول/بول، کھانا/کانا، گھر/گر، کچھ/کچ NEVER collide!
 *   - Arabic diacritics (tashkeel):        U+064B..U+065F, U+0670, U+06D6..U+06ED stripped
 *   - Tatweel / kashida:                   ـ (U+0640) stripped
 *   - ZWNJ (U+200C):                       collapsed to single space; ZWSP/ZWJ/BOM stripped
 *   - Digits:                              Persian/Urdu ۰-۹ (U+06F0..U+06F9) & Arabic ٠-٩ (U+0660..U+0669) -> 0-9
 *   - ASCII lowercasing & whitespace normalization
 */

const DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/g;
const ZERO_WIDTH_STRIP_RE = /[\u200B\u200D\uFEFF]/g;

function normalizeDigits(str) {
  return String(str || '')
    .replace(/[\u06F0-\u06F9]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x06F0 + 48))
    .replace(/[\u0660-\u0669]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x0660 + 48));
}

function normalizeSearchText(input, { foldBariYeh = true, foldTehMarbuta = true } = {}) {
  if (input === null || input === undefined) return '';
  let s = String(input);
  if (!s) return '';

  s = normalizeDigits(s);
  s = s
    .replace(DIACRITICS_RE, '')
    .replace(/\u0640/g, '')               // tatweel
    .replace(ZERO_WIDTH_STRIP_RE, '')
    .replace(/\u200C/g, ' ')              // ZWNJ -> space boundary
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/\u0643/g, 'ک')              // ك -> ک
    .replace(/[\u064A\u0649\u0626]/g, 'ی') // ي ى ئ -> ی
    .replace(/\u0624/g, 'و');             // ؤ -> و

  if (foldBariYeh) {
    s = s.replace(/\u06D2/g, 'ی');        // ے -> ی (safe for plural/oblique queries)
  }
  if (foldTehMarbuta) {
    // Fold Arabic ه / ة / ۃ / ۀ to Urdu ہ — NEVER fold aspirate ھ (U+06BE)
    s = s.replace(/[\u0629\u0647\u06C3\u06C0]/g, 'ہ');
  }

  return s
    .replace(/[^\w\s\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function tokenizeSearchText(input) {
  const n = normalizeSearchText(input);
  return n ? n.split(' ').filter((t) => t.length > 0) : [];
}

/**
 * Checks if `haystack` matches all normalized tokens in `query`.
 * Never mutates either input string.
 */
function matchesNormalized(haystack, query) {
  const normQ = normalizeSearchText(query);
  if (!normQ) return true;
  const normH = normalizeSearchText(haystack);
  if (!normH) return false;
  if (normH.includes(normQ)) return true;
  const tokens = normQ.split(' ').filter((t) => t.length >= 2);
  if (!tokens.length) return false;
  return tokens.every((t) => normH.includes(t));
}

module.exports = { normalizeSearchText, normalizeDigits, tokenizeSearchText, matchesNormalized };

    return module.exports;
  })();

  function stripBase(p) {
    if (p === BASE) return '/';
    if (p.indexOf(BASE + '/') === 0) return p.slice(BASE.length) || '/';
    return p;
  }
  function parse(u) {
    var a;
    try { a = new URL(String(u), location.href); } catch (e) { return null; }
    if (a.origin !== location.origin) return null;
    return { path: stripBase(a.pathname), search: a.search, hash: a.hash, raw: a };
  }
  function jsonResponse(obj, status) {
    return new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  }

  // ---------------- toast ----------------
  var lastToast = 0;
  function toast(msg) {
    var now = Date.now();
    if (now - lastToast < 1500) return;
    lastToast = now;
    function show() {
      var el = document.createElement('div');
      el.setAttribute('role', 'status');
      el.setAttribute('dir', 'rtl');
      el.className = 'sj-demo-toast';
      el.textContent = msg;
      el.style.cssText = 'position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:2147483647;max-width:min(92vw,640px);background:#0f3d2e;color:#fff;padding:14px 18px;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.35);font:16px/1.9 "Noto Nastaliq Urdu","Jameel Noori Nastaleeq",Tahoma,sans-serif;text-align:center';
      document.body.appendChild(el);
      setTimeout(function () { el.style.transition = 'opacity .4s'; el.style.opacity = '0'; }, 6000);
      setTimeout(function () { el.remove(); }, 6600);
    }
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }
  window.__sjDemoToast = toast;

  // ---------------- emulated read-only endpoints ----------------
  var indexPromise = null;
  var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
  function loadIndex() {
    if (!indexPromise) indexPromise = nativeFetch(BASE + '/__demo/search-index.json').then(function (r) { return r.json(); });
    return indexPromise;
  }
  var STOPWORDS = new Set([
    'کے', 'کی', 'کا', 'کو', 'میں', 'سے', 'پر', 'ہے', 'ہیں', 'تھا', 'تھی', 'تھے',
    'اور', 'یا', 'یہ', 'وہ', 'اس', 'ان', 'بارے', 'شرعی', 'حکم', 'مسئلہ', 'سوال',
    'کیا', 'براہ', 'کرم', 'رہنمائی', 'فرمائیں', 'بتائیں', 'ہوتا', 'ہوتی', 'کرنا',
    'في', 'من', 'على', 'عن', 'الى', 'ما', 'هل', 'حكم', 'السؤال'
  ]);
  // Port of FatawaModel.presearchPublicFatawa (db/models/fatawaModel.js) — identical scoring.
  function presearch(idx, query, limit) {
    if (!query || String(query).trim().length < 2) return [];
    var maxItems = Math.min(Math.max(parseInt(limit, 10) || 6, 1), 15);
    var rawQ = String(query).trim();
    var normQ = N.normalizeSearchText(rawQ);
    var allTokens = N.tokenizeSearchText(rawQ);
    var tokens = allTokens.filter(function (t) { return t.length >= 2 && !STOPWORDS.has(t); });
    var searchTokens = tokens.length > 0 ? tokens : allTokens.filter(function (t) { return t.length >= 2; });
    if (!searchTokens.length) return [];
    var scored = [];
    idx.presearchPool.forEach(function (f) {
      var titleNorm = N.normalizeSearchText(f.final_title || f.title || '');
      var qNorm = N.normalizeSearchText(f.polite_formatted_question || f.question || '');
      var aNorm = N.normalizeSearchText(f.answer || '');
      var numNorm = N.normalizeSearchText(f.fatwa_number || '');
      var score = 0;
      if (normQ && (titleNorm.includes(normQ) || numNorm.includes(normQ))) score += 20;
      var matched = 0;
      searchTokens.forEach(function (tok) {
        if (titleNorm.includes(tok)) { score += 5; matched++; }
        else if (qNorm.includes(tok)) { score += 3; matched++; }
        else if (aNorm.includes(tok)) { score += 1; matched++; }
      });
      if (score > 0 && matched > 0) scored.push({ f: f, score: score });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored.slice(0, maxItems).map(function (x) {
      var f = x.f;
      return {
        id: f.id, fatwa_number: f.fatwa_number || '', slug: f.slug || '', title: f.final_title || f.title || '',
        category: f.category || '', date: f.date || '',
        url: BASE + '/fatawa/' + encodeURIComponent(f.id) + '/' + encodeURIComponent(f.slug || '')
      };
    });
  }
  // Port of /api/global-search (utils/siteEnhancer.js) — same sources, order, limits.
  function globalSearch(idx, q) {
    q = String(q || '').trim();
    if (!q) return { status: 'success', query: '', results: [] };
    var out = [];
    var g = idx.global;
    function add(list, cap) {
      var n = 0;
      list.forEach(function (x) {
        if (cap && n >= cap) return;
        if (N.matchesNormalized(x.hay, q)) { var r = Object.assign({}, x.r); r.url = BASE + r.url; out.push(r); n++; }
      });
    }
    add(g.books); add(g.articles); add(g.fatawa, 15); add(g.masajid); add(g.pressReleases);
    return { status: 'success', query: q, count: out.length, results: out.slice(0, 20), emulated: true };
  }
  var EMULATED = {
    '/api/fatawa/presearch': function (sp) {
      return loadIndex().then(function (idx) {
        var q = String(sp.get('q') || '').trim();
        if (q.length < 2) return { success: true, results: [], emulated: true };
        var results = presearch(idx, q, parseInt(sp.get('limit'), 10) || 6);
        return { success: true, count: results.length, results: results, emulated: true };
      });
    },
    '/api/global-search': function (sp) {
      return loadIndex().then(function (idx) { return globalSearch(idx, sp.get('q')); });
    }
  };

  // ---------------- routing decision ----------------
  function route(url, method) {
    var k = parse(url);
    if (!k) return { pass: true };
    method = String(method || 'GET').toUpperCase();
    var apiKey = k.path + k.search;
    if (method !== 'GET' && method !== 'HEAD') {
      if (/^\/api\/analytics\//.test(k.path)) return { silentNoop: true };
      return { blocked: true };
    }
    if (API[apiKey]) return { url: BASE + '/__api/' + API[apiKey] };
    if (EMULATED[k.path]) return { emulate: EMULATED[k.path], params: new URLSearchParams(k.search) };
    if (/^\/api\//.test(k.path) || /^\/fatawa-question/.test(k.path)) return { unavailable: true, path: k.path };
    return { url: BASE + k.path + k.search + k.hash };
  }

  if (navigator && typeof navigator.sendBeacon === 'function') {
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {
      var k = parse(url);
      if (k) return true;
      return origBeacon(url, data);
    };
  }

  // ---------------- fetch ----------------
  if (nativeFetch) {
    window.fetch = function (input, init) {
      var url = (typeof input === 'string' || input instanceof URL) ? String(input) : (input && input.url);
      var method = (init && init.method) || (input && input.method) || 'GET';
      var r = route(url, method);
      if (r.pass) return nativeFetch(input, init);
      if (r.silentNoop) return Promise.resolve(jsonResponse({ success: false, demo: true }, 200));
      if (r.blocked) { toast(DEMO_MSG); return Promise.resolve(jsonResponse({ success: false, status: 'demo', demo: true, message: DEMO_MSG }, 200)); }
      if (r.emulate) return r.emulate(r.params).then(function (obj) { return jsonResponse(obj, 200); });
      if (r.unavailable) {
        if (!/\/auth\//.test(r.path)) toast(SEARCH_MSG);
        return Promise.resolve(jsonResponse({ success: false, authenticated: false, accounts: [], results: [], data: [], demo: true, message: SEARCH_MSG }, 200));
      }
      if (typeof input === 'string' || input instanceof URL) return nativeFetch(r.url, init);
      return nativeFetch(new Request(r.url, input), init);
    };
  }

  // ---------------- XMLHttpRequest ----------------
  var XO = XMLHttpRequest.prototype.open;
  var XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    var r = route(url, method);
    var args = Array.prototype.slice.call(arguments);
    this.__sjRewritten = false;
    if (r.silentNoop || r.blocked || r.unavailable || r.emulate) {
      this.__sjRewritten = true;
      args[0] = 'GET';
      args[1] = BASE + '/__demo/' + (r.blocked ? 'blocked.json' : 'unavailable.json');
      if (r.blocked) toast(DEMO_MSG);
    } else if (!r.pass) {
      args[1] = r.url;
    }
    return XO.apply(this, args);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__sjRewritten) return XS.call(this, null);
    return XS.apply(this, arguments);
  };

  // ---------------- forms ----------------
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    var method = String(form.getAttribute('method') || 'GET').toUpperCase();
    // JS-driven forms (no action, no method) are submitted by the page's own handler via fetch/XHR,
    // which the network shim above blocks with DEMO_MSG. Leave them alone here; see bubble listener below.
    if (!form.hasAttribute('action') && !form.hasAttribute('method')) return;
    var action = form.getAttribute('action') || location.href;
    var k = parse(action);
    if (!k) return; // external form (e.g. search engine) unaffected
    if (method !== 'GET') { e.preventDefault(); e.stopImmediatePropagation(); toast(DEMO_MSG); return; }
    var qs = new URLSearchParams(new FormData(form)).toString();
    var target = k.path.replace(/\/+$/, '') || '/';
    var key = target + (qs ? '?' + qs : '');
    e.preventDefault();
    loadManifest().then(function (m) {
      if (m.pages[key]) { location.href = m.pages[key]; return; }
      if (m.pages[target]) { toast(SEARCH_MSG + ' (' + 'اسی صفحے کا بنیادی ورژن کھولا جا رہا ہے' + ')'); setTimeout(function () { location.href = m.pages[target]; }, 1200); return; }
      toast(SEARCH_MSG);
    });
  }, true);
  if (typeof window.addEventListener === 'function') window.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM' || e.defaultPrevented) return;
    if (form.hasAttribute('action') || form.hasAttribute('method')) return;
    e.preventDefault();
    toast(DEMO_MSG);
  }, false);

  var manifestPromise = null;
  function loadManifest() {
    if (!manifestPromise) manifestPromise = nativeFetch(BASE + '/__demo/manifest.json').then(function (r) { return r.json(); }).catch(function () { return { pages: {}, api: {}, redirects: {} }; });
    return manifestPromise;
  }

  // ---------------- dynamic root-relative URLs ----------------
  function fixAttr(el, attr) {
    var v = el.getAttribute(attr);
    if (!v || v.charAt(0) !== '/' || v.charAt(1) === '/' || v.indexOf(BASE + '/') === 0 || v === BASE) return;
    el.setAttribute(attr, BASE + v);
  }
  function fixTree(root) {
    if (!root || root.nodeType !== 1) return;
    var list = [root].concat(Array.prototype.slice.call(root.querySelectorAll('[href],[src],[action]')));
    list.forEach(function (el) {
      if (el.hasAttribute('href') && el.tagName !== 'LINK') fixAttr(el, 'href');
      if (el.hasAttribute('src')) fixAttr(el, 'src');
      if (el.hasAttribute('action')) fixAttr(el, 'action');
    });
  }
  var mo = new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      if (m.type === 'attributes') fixAttr(m.target, m.attributeName);
      else m.addedNodes.forEach(fixTree);
    });
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'src', 'action'] });

  var nativeOpen = window.open;
  window.open = function (u) {
    var args = Array.prototype.slice.call(arguments);
    if (typeof u === 'string' && u.charAt(0) === '/' && u.charAt(1) !== '/' && u.indexOf(BASE + '/') !== 0) args[0] = BASE + u;
    return nativeOpen.apply(window, args);
  };

  // ---------------- service worker handling ----------------
  var PORTAL_MODE = true;
  if (!PORTAL_MODE && 'serviceWorker' in navigator) {
    try {
      navigator.serviceWorker.register = function () { return Promise.resolve({ scope: BASE + '/', unregister: function () { return Promise.resolve(true); } }); };
      if (navigator.serviceWorker.getRegistrations) navigator.serviceWorker.getRegistrations().then(function (rs) { rs.forEach(function (r) { r.unregister(); }); });
    } catch (e) { /* ignore */ }
  } else if (PORTAL_MODE && 'serviceWorker' in navigator) {
    try {
      // Preserve portal's own sw.js (sjahm-ilmi-pwa-v28); only block root /sw.js called by __v112/javascript/perf-enhancer.js.
      var origSwRegister = navigator.serviceWorker.register ? navigator.serviceWorker.register.bind(navigator.serviceWorker) : null;
      navigator.serviceWorker.register = function (scriptURL, opts) {
        var s = String(scriptURL || '');
        if (s === '/sw.js' || s.indexOf('/__v112/') !== -1) {
          return Promise.resolve({ scope: BASE + '/', unregister: function () { return Promise.resolve(true); } });
        }
        return origSwRegister ? origSwRegister(scriptURL, opts) : Promise.resolve({});
      };
    } catch (e) { /* ignore */ }
  }
})();
