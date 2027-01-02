/**
 * Global Frontend Speed, Top-10 Company Navigation Progress Bar,
 * Speculation Rules Prefetching & Lazy-Loading Enhancer
 * Subai Jamiat Ahle Hadees Mumbai
 */
(function () {
  'use strict';

  // 1. Sleek Top Navigation Progress Bar (YouTube / GitHub / Vercel Style)
  var progressBar = null;
  var progressTimer = null;

  function ensureProgressBar() {
    if (progressBar) return progressBar;
    var style = document.createElement('style');
    style.textContent =
      '#sj-top-progress{position:fixed;top:0;left:0;right:0;height:3px;z-index:999999;pointer-events:none;opacity:0;transition:opacity .2s ease}' +
      '#sj-top-progress-bar{height:100%;width:0%;background:linear-gradient(90deg,#10b981,#0ea5e9,#f59e0b);box-shadow:0 0 10px rgba(16,185,129,.55);transition:width .22s cubic-bezier(.16,1,.3,1)}';
    document.head.appendChild(style);

    var wrap = document.createElement('div');
    wrap.id = 'sj-top-progress';
    wrap.innerHTML = '<div id="sj-top-progress-bar"></div>';
    document.body.appendChild(wrap);
    progressBar = wrap;
    return wrap;
  }

  function startTopProgress() {
    if (!document.body) return;
    var wrap = ensureProgressBar();
    var bar = wrap.firstElementChild;
    clearInterval(progressTimer);
    wrap.style.opacity = '1';
    bar.style.width = '18%';
    var w = 18;
    progressTimer = setInterval(function () {
      if (w < 86) {
        w += (90 - w) * 0.14;
        bar.style.width = w.toFixed(1) + '%';
      }
    }, 140);
  }

  function finishTopProgress() {
    if (!progressBar) return;
    var bar = progressBar.firstElementChild;
    clearInterval(progressTimer);
    bar.style.width = '100%';
    setTimeout(function () {
      if (progressBar) progressBar.style.opacity = '0';
      setTimeout(function () {
        if (bar) bar.style.width = '0%';
      }, 200);
    }, 150);
  }

  // Trigger top progress bar on internal link clicks
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href');
    if (!href || href.charAt(0) === '#' || href.indexOf('javascript:') === 0 || a.target === '_blank' || a.hasAttribute('download')) return;
    if (a.getAttribute('onclick')) return;
    try {
      var targetUrl = new URL(a.href, window.location.origin);
      if (targetUrl.origin === window.location.origin && targetUrl.href !== window.location.href) {
        startTopProgress();
      }
    } catch (_) {}
  });

  window.addEventListener('pageshow', finishTopProgress);

  // 2. Native Browser Speculation Rules API (Safe conservative prefetch; strictly excludes side-effect & auth routes)
  var PREFETCH_BLOCK_RE = /(\/admin|\/dashboard|logout|delete|download|\/api\/|\/fatawa\/|\/fatwa\/|\/library\/read|\/articles\/write|\/articles\/dashboard|\/generate-)/i;
  function injectSpeculationRules() {
    if (HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
      var specScript = document.createElement('script');
      specScript.type = 'speculationrules';
      specScript.textContent = JSON.stringify({
        prefetch: [
          {
            source: 'document',
            where: {
              and: [
                { href_matches: '/*' },
                { not: { href_matches: '/admin*' } },
                { not: { href_matches: '/dashboard*' } },
                { not: { href_matches: '/*logout*' } },
                { not: { href_matches: '/*delete*' } },
                { not: { href_matches: '/*download*' } },
                { not: { href_matches: '/subai-jamiat-portal/api/*' } },
                { not: { href_matches: '/subai-jamiat-portal/fatawa/*' } },
                { not: { href_matches: '/fatwa/*' } },
                { not: { href_matches: '/subai-jamiat-portal/articles/dashboard*' } },
                { not: { href_matches: '/subai-jamiat-portal/articles/write*' } },
                { not: { href_matches: '/subai-jamiat-portal/library/read*' } },
                { not: { href_matches: '/generate-*' } }
              ]
            },
            eagerness: 'conservative'
          }
        ]
      });
      document.head.appendChild(specScript);
    }
  }

  // 3. Automatic Lazy-Loading & Async Decoding for Below-the-Fold Images
  function optimizeImages() {
    var imgs = document.querySelectorAll('img:not([loading])');
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (i > 2 && !img.closest('.logo') && !img.closest('header')) {
        img.setAttribute('loading', 'lazy');
      }
      if (!img.hasAttribute('decoding')) {
        img.setAttribute('decoding', 'async');
      }
    }
  }

  // 4. Instant Page Prefetching Fallback on Hover / Touchstart
  var prefetchedUrls = {};
  function prefetchUrl(url) {
    if (!url || prefetchedUrls[url]) return;
    if (PREFETCH_BLOCK_RE.test(url)) return;
    if (url.indexOf(window.location.origin) !== 0 && url.charAt(0) !== '/') return;
    if (/\/(admin|dashboard|logout|api|delete)/i.test(url)) return;
    prefetchedUrls[url] = true;
    var link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = url;
    link.as = 'document';
    document.head.appendChild(link);
  }

  function initInstantPrefetch() {
    var hoverTimer = null;
    document.addEventListener('mouseover', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href');
      if (!href || href.charAt(0) === '#' || href.indexOf('javascript:') === 0 || a.target === '_blank') return;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(function () {
        prefetchUrl(a.href);
      }, 45);
    }, { passive: true });

    document.addEventListener('touchstart', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href');
      if (!href || href.charAt(0) === '#' || href.indexOf('javascript:') === 0 || a.target === '_blank') return;
      prefetchUrl(a.href);
    }, { passive: true });
  }

  // 5. Register PWA Service Worker
  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('/sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      optimizeImages();
      injectSpeculationRules();
      initInstantPrefetch();
    });
  } else {
    optimizeImages();
    injectSpeculationRules();
    initInstantPrefetch();
  }
  registerServiceWorker();
})();
