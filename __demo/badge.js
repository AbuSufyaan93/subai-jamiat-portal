(function () {
  'use strict';
  var BASE = "/subai-jamiat-portal";
  try { if (sessionStorage.getItem('sjPreviewBadgeHidden') === '1') return; } catch (e) { /* storage blocked */ }
  var wrap = document.createElement('div');
  wrap.className = 'sj-preview-badge';
  wrap.setAttribute('role', 'complementary');
  wrap.setAttribute('aria-label', 'v1.1.2 نیا صفحہ');
  var a = document.createElement('a');
  a.className = 'sj-pb-main';
  a.href = BASE + '/changes';
  a.innerHTML = '<span class="sj-pb-tag">v1.1.2</span><span>نیا صفحہ · کیا نیا ہے؟</span>';
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'sj-pb-close';
  b.setAttribute('aria-label', 'یہ نشان چھپائیں');
  b.textContent = '×';
  b.addEventListener('click', function () {
    wrap.remove();
    try { sessionStorage.setItem('sjPreviewBadgeHidden', '1'); } catch (e) { /* ignore */ }
  });
  wrap.appendChild(a);
  wrap.appendChild(b);
  document.body.appendChild(wrap);
})();
