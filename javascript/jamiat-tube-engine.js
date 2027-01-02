/**
 * ============================================================================
 * جمعیت ٹیوب (JAMIAT TUBE) — AUTHORITATIVE STUDIO, STUDY WORKSPACE & 5-TAB ENGINE
 * Subai Jamiat Ahle Hadees Mumbai (@SubaiJamiatAhleHadeesMumbai)
 * Permanent Official Channel ID: UCa1cAEfNGnpPnaIqNa_-BJw
 *
 * Integrates verified capabilities from Salafi Tube & Faqih Tube with strict
 * server-authoritative Rust/SQLite workflow, RBAC, resumable chunked uploads,
 * time-synced Urdu/Arabic transcripts, A-B loop, resume playback, strict
 * separate-file Audio-Only guard, 5-tab Scholar & Media Admin panels,
 * combinable search/filters, notifications, and human-reviewed summaries.
 * ============================================================================
 */
(function () {
  'use strict';

  const OFFICIAL_CHANNEL_ID = 'UCa1cAEfNGnpPnaIqNa_-BJw';
  const OFFICIAL_CHANNEL_HANDLE = '@SubaiJamiatAhleHadeesMumbai';
  const CHUNK_SIZE_BYTES = 256 * 1024; // 256 KB resumable chunks

  const JT_STORAGE = {
    AUTH_TOKEN: 'jt_auth_session_tok_v1',
    PLAY_PROGRESS: 'jt_playback_positions_v1',
    BOOKMARKS: 'jt_timestamp_bookmarks_v1',
    STUDY_NOTES: 'jt_timestamp_notes_v1',
    TRACK_COMPLETED: 'jt_learning_tracks_done_v1',
    UPLOAD_RESUME_MAP: 'jt_resumable_uploads_v1'
  };

  const state = {
    health: null,
    user: null,
    token: '',
    unreadCount: 0,
    notifications: [],
    // Upload / Revision state
    revisionSubmissionId: null,
    revisionOriginal: null,
    uploadPausedForTest: false,
    activeUploadAbort: null,
    // Scholar 5-tab panel state
    scholarTab: 'all',
    scholarPage: 1,
    scholarData: null,
    focusedSubmissionId: '',
    // Admin 5-tab panel & studio state
    adminSection: 'submissions', // submissions | comments | reports | summaries | stats
    adminTab: 'all',
    adminPage: 1,
    adminFilters: {
      q: '',
      scholar: '',
      title: '',
      period: '',
      date_from: '',
      date_to: '',
      status: '',
      video_format: ''
    },
    adminData: null,
    adminSelectedDetail: null,
    adminOverview: null,
    // Watch Theater & Study Workspace state
    activeVideoId: '',
    activeYoutubeId: '',
    transcript: null,
    transcriptTrack: 'ur', // ur | ar | both
    transcriptFontPx: 17,
    transcriptAutoScroll: true,
    transcriptQuery: '',
    transcriptTagFilter: 'all', // all | quran | hadith
    subtitlesMode: 'off', // off | ur | ar
    audioOnlyActive: false,
    playbackQuality: 'auto',
    abLoop: { a: null, b: null, active: false },
    lastSavedProgressSec: 0,
    lastObservedTimeSec: 0,
    manualScrollCooldownUntil: 0,
    isProgrammaticTranscriptScroll: false,
    shortYoutubeId: '',
    shortTranscript: null,
    videoExtras: { comments: [], scholarlySummary: null },
    autoRefreshTimer: null
  };

  function core() {
    return window.JamiatTubeCore || null;
  }

  function esc(str) {
    const c = core();
    if (c && c.escapeHtml) return c.escapeHtml(str);
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function urNum(val) {
    const c = core();
    if (c && c.toUrduDigits) return c.toUrduDigits(val);
    return String(val === undefined || val === null ? '' : val).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
  }

  function toast(msg) {
    if (window.showYtToast) window.showYtToast(msg);
  }

  function readLocal(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeLocal(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  // Diacritic-insensitive, ZWNJ-aware & Urdu/Arabic orthographic variant normalizer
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

  function canonicalizeUrduArabicToken(tok) {
    if (!tok) return '';
    return ORTHO_ALIAS_MAP[tok] || tok;
  }

  function expandTokenVariants(tok) {
    const canon = canonicalizeUrduArabicToken(tok);
    const out = [canon];
    if (canon !== tok) out.push(tok);
    // Definite-article ال tolerance: الحجرات <-> حجرات, التوحید <-> توحید (never strip اللہ / الہ / الذین)
    if (canon.length >= 4 && canon.startsWith('ال') && !AL_KEEP_SET.has(canon)) {
      const stripped = canonicalizeUrduArabicToken(canon.slice(2));
      if (stripped.length >= 2 && !out.includes(stripped)) out.push(stripped);
    } else if (canon.length >= 3 && /^[\u0600-\u06FF]+$/.test(canon) && !canon.startsWith('ال')) {
      const withAl = 'ال' + canon;
      if (!out.includes(withAl)) out.push(withAl);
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
    return raw.split(' ').map(canonicalizeUrduArabicToken).join(' ');
  }

  // Upgrade global normalizer used by video-gallery.html inline filterListByQuery too
  window.normalizeUrduArabicSearch = normalizeSearch;
  window.expandUrduArabicTokenVariants = expandTokenVariants;

  function matchesDiacriticAware(haystack, query) {
    const qNorm = normalizeSearch(query);
    if (!qNorm) return true;
    const hNorm = normalizeSearch(haystack);
    if (!hNorm) return false;
    const hWords = hNorm.split(' ');
    const hSet = new Set(hWords);
    // Also index ال-stripped words of haystack for fast token matching
    hWords.forEach(w => {
      if (w.length >= 4 && w.startsWith('ال') && !AL_KEEP_SET.has(w)) {
        hSet.add(canonicalizeUrduArabicToken(w.slice(2)));
      }
    });
    return qNorm.split(' ').every(tok => {
      if (hNorm.includes(tok)) return true;
      const variants = expandTokenVariants(tok);
      return variants.some(v => hSet.has(v) || hNorm.includes(v));
    });
  }

  function formatMmSs(sec, urdu) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = n => (n < 10 ? '0' + n : String(n));
    const txt = hrs > 0 ? `${hrs}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
    return urdu ? urNum(txt) : txt;
  }

  function formatIsoDateTimeUr(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return esc(iso);
    const months = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
    const pad = n => (n < 10 ? '0' + n : String(n));
    const datePart = `${urNum(d.getDate())} ${months[d.getMonth()]} ${urNum(d.getFullYear())}ء`;
    const timePart = urNum(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
    return `${datePart} • ${timePart}`;
  }

  function randomIdemKey(prefix) {
    const arr = new Uint8Array(12);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    const hex = Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
    return `${prefix || 'jt'}_${Date.now()}_${hex}`;
  }

  // ==========================================================================
  // 1. AUTHORITATIVE API CLIENT (NEVER FAKES SUCCESS FROM LOCALSTORAGE)
  // ==========================================================================

  function getAuthHeaders(extra) {
    const h = Object.assign({}, extra || {});
    const tok = state.token || sessionStorage.getItem(JT_STORAGE.AUTH_TOKEN) || '';
    if (tok) {
      h['Authorization'] = `Bearer ${tok}`;
    }
    return h;
  }

  async function apiFetchJson(path, options) {
    const opts = Object.assign({ credentials: 'include' }, options || {});
    opts.headers = getAuthHeaders(opts.headers || {});
    if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData) && !(opts.body instanceof Blob) && !(opts.body instanceof ArrayBuffer) && !(opts.body instanceof Uint8Array)) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const resp = await fetch(path, opts);
    let data = null;
    try {
      data = await resp.json();
    } catch (_) {
      data = { ok: false, message: `سرور جواب قابلِ قراءت نہیں (HTTP ${resp.status})` };
    }
    return { status: resp.status, ok: resp.ok && data && data.ok !== false, data: data || {} };
  }

  async function loadServerHealthAndSession() {
    try {
      const h = await apiFetchJson('/api/jamiat-tube/health');
      if (h.ok) {
        state.health = h.data;
        updateUploadModeNoticeUi();
      }
    } catch (_) {}

    const savedTok = sessionStorage.getItem(JT_STORAGE.AUTH_TOKEN) || '';
    if (savedTok) state.token = savedTok;

    try {
      const me = await apiFetchJson('/api/jamiat-tube/auth/me');
      if (me.ok && me.data.authenticated && me.data.user) {
        state.user = me.data.user;
        state.unreadCount = Number(me.data.unreadNotifications || 0);
      } else {
        state.user = null;
        state.unreadCount = 0;
      }
    } catch (_) {
      state.user = null;
    }

    renderAuthAndNotificationHeader();
    await syncPublishedItemsFromServer();
    if (state.user) {
      await refreshNotificationsSilent();
      if (state.user.role === 'media_admin') {
        window.refreshAdminPendingQueue(true);
      } else {
        window.renderMyPendingSubmissionsBox();
      }
    }
  }

  async function syncPublishedItemsFromServer() {
    try {
      const res = await apiFetchJson('/api/jamiat-tube/public/published');
      if (res.ok && Array.isArray(res.data.items)) {
        const c = core();
        if (c && c.syncAuthoritativePublishedItems) {
          c.syncAuthoritativePublishedItems(res.data.items);
        }
      }
    } catch (_) {}
  }

  function updateUploadModeNoticeUi() {
    const noticeEl = document.getElementById('jtUploadPipelineNotice');
    if (!noticeEl || !state.health) return;
    const isDirect = Boolean(state.health.directYoutubeOauthConfigured);
    noticeEl.innerHTML = `
      <div style="display:flex; align-items:flex-start; gap:9px;">
        <i class="fas ${isDirect ? 'fa-youtube' : 'fa-shield-alt'}" style="color:${isDirect ? '#dc2626' : '#0a5c36'}; margin-top:4px; font-size:1.05rem;"></i>
        <div>
          <div style="font-weight:700; color:var(--yt-emerald);">
            سرکاری چینل قفل: ${esc(state.health.officialChannelName || 'صوبائی جمعیت اہل حدیث ممبئی')}
            (<span dir="ltr">${esc(state.health.officialChannelHandle || OFFICIAL_CHANNEL_HANDLE)} • ${esc(state.health.officialChannelId || OFFICIAL_CHANNEL_ID)}</span>)
          </div>
          <div style="font-size:0.83rem; margin-top:2px;">${esc(state.health.uploadModeNoticeUr || '')}</div>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // 2. AUTHENTICATION, HEADER CONTROLS & NOTIFICATIONS
  // ==========================================================================

  function renderAuthAndNotificationHeader() {
    const slot = document.getElementById('jtTopbarAuthSlot');
    const adminHeroBtn = document.getElementById('ytAdminModerationBtn');
    const scholarHeroBtn = document.getElementById('jtHeroMyVideosBtn');
    const uploaderInput = document.getElementById('studioUploaderName');
    const speakerInput = document.getElementById('studioSpeaker');

    if (uploaderInput) {
      if (state.user) {
        uploaderInput.value = state.user.display_name_ur;
        uploaderInput.readOnly = true;
        uploaderInput.title = 'درخواست کی ملکیت لاگ اِن اکاؤنٹ سے خودکار طے ہوتی ہے';
        if (speakerInput && state.user.scholar_canonical_name && !state.revisionSubmissionId) {
          speakerInput.value = state.user.scholar_canonical_name;
        }
      } else {
        uploaderInput.value = '';
        uploaderInput.readOnly = true;
        uploaderInput.placeholder = 'لاگ اِن کے بعد خودکار درج ہو گا';
      }
    }

    if (adminHeroBtn) {
      adminHeroBtn.style.display = (state.user && state.user.role === 'media_admin') ? 'inline-flex' : 'none';
    }
    if (scholarHeroBtn) {
      scholarHeroBtn.style.display = (state.user && state.user.role === 'scholar') ? 'inline-flex' : 'none';
    }

    if (!slot) return;

    if (!state.user) {
      slot.innerHTML = `
        <button type="button" id="jtScholarRegisterOpenBtn" class="yt-icon-pill" onclick="openJtAuthModal(null, 'register')" title="نئے عالمِ دین کی جامع رجسٹریشن" style="border-color:rgba(10,92,54,0.38); font-weight:700;">
          <i class="fas fa-user-plus" style="color:var(--yt-emerald);"></i> عالم رجسٹریشن
        </button>
        <button type="button" id="jtLoginOpenBtn" class="yt-icon-pill" onclick="openJtAuthModal(null, 'login')" title="پہلے سے رجسٹرڈ عالم یا میڈیا ایڈمن لاگ اِن">
          <i class="fas fa-user-lock" style="color:var(--yt-emerald);"></i> لاگ اِن
        </button>
      `;
      return;
    }

    const isAdmin = state.user.role === 'media_admin';
    const isVerifiedScholar = isAdmin || state.user.verification_status === 'verified';
    const unreadCls = state.unreadCount > 0 ? 'jt-unread-badge has-unread' : 'jt-unread-badge';
    const uidBadge = (!isAdmin && state.user.unique_scholar_id)
      ? `<span style="font-family:monospace; font-size:0.75rem; background:rgba(201,168,76,0.2); border:1px solid rgba(201,168,76,0.55); padding:1px 7px; border-radius:999px; color:var(--yt-emerald);">${esc(state.user.unique_scholar_id)}</span>`
      : (!isAdmin ? `<span style="font-size:0.74rem; background:#fef3c7; color:#92400e; padding:1px 7px; border-radius:999px;">⏳ زیرِ تصدیق</span>` : '');

    slot.innerHTML = `
      <div class="jt-notif-wrap">
        <button type="button" id="jtNotificationsBtn" class="yt-icon-pill" onclick="openJtNotificationsModal()" title="اطلاعات اور فیصلے">
          <i class="fas fa-bell" style="color:${state.unreadCount > 0 ? '#dc2626' : 'var(--yt-emerald)'};"></i>
          <span>اطلاعات</span>
          <span id="jtUnreadNotifBadge" class="${unreadCls}">${urNum(state.unreadCount)}</span>
        </button>
      </div>
      ${isAdmin ? `
        <button type="button" id="jtTopAdminPanelBtn" class="yt-icon-pill" onclick="openAdminModerationModal('submissions')" style="border-color:rgba(10,92,54,0.4); font-weight:700;">
          <i class="fas fa-user-shield" style="color:var(--yt-emerald);"></i> تمام علما کی ویڈیوز اور ریلز
        </button>
        <button type="button" id="jtTopAdminScholarsBtn" class="yt-icon-pill" onclick="openAdminModerationModal('scholars')" title="علماء کی رجسٹریشن، تصدیق اور اختیارات">
          <i class="fas fa-user-check" style="color:#c9a84c;"></i> علماء تصدیق
        </button>
      ` : `
        <button type="button" id="jtTopMyVideosBtn" class="yt-icon-pill" onclick="openScholarMyVideosModal('${isVerifiedScholar ? 'all' : 'profile'}')" style="border-color:rgba(10,92,54,0.4); font-weight:700;">
          <i class="fas fa-video" style="color:var(--yt-emerald);"></i> میری ویڈیوز و پینل
        </button>
      `}
      <span class="jt-role-pill" style="cursor:pointer;" onclick="${isAdmin ? "openAdminModerationModal('scholars')" : "openScholarMyVideosModal('profile')"}" title="ذاتی پروفائل اور شناخت دیکھیں">
        <i class="fas ${isAdmin ? 'fa-shield-alt' : 'fa-user-graduate'}"></i>
        <span>${esc(state.user.display_name_ur)}</span>
        ${uidBadge}
      </span>
      <button type="button" id="jtLogoutBtn" class="yt-icon-pill" onclick="logoutJtUser()" title="لاگ آؤٹ کریں" style="color:#dc2626;">
        <i class="fas fa-sign-out-alt"></i>
      </button>
    `;
  }

  let _afterLoginCallback = null;

  window.openJtAuthModal = function (afterLoginCb, preferredTab) {
    _afterLoginCallback = typeof afterLoginCb === 'function' ? afterLoginCb : null;
    const targetTab = preferredTab || 'login';
    if (window.switchJtOnboardTab) {
      window.switchJtOnboardTab(targetTab);
    }
    const modal = document.getElementById('jtAuthModal');
    if (modal) {
      modal.classList.add('open');
      const errEl = document.getElementById('jtAuthErrorBox');
      if (errEl) errEl.style.display = 'none';
      const regErr = document.getElementById('jtRegErrorBox');
      if (regErr) regErr.style.display = 'none';
      setTimeout(() => {
        const focusId = targetTab === 'register' ? 'jtRegFullNameUr' : (targetTab === 'recover' ? 'jtRecIdentifier' : 'jtAuthUsername');
        const el = document.getElementById(focusId);
        if (el) el.focus();
      }, 60);
    }
  };

  window.closeJtAuthModal = function () {
    const modal = document.getElementById('jtAuthModal');
    if (modal) modal.classList.remove('open');
  };

  window.submitJtAuthLogin = async function (ev) {
    ev.preventDefault();
    const uEl = document.getElementById('jtAuthUsername');
    const pEl = document.getElementById('jtAuthPassword');
    const btn = document.getElementById('jtAuthSubmitBtn');
    const errBox = document.getElementById('jtAuthErrorBox');

    const username = (uEl ? uEl.value : '').trim();
    const password = pEl ? pEl.value : '';
    if (!username || !password) {
      if (errBox) {
        errBox.textContent = 'براہِ کرم منفرد عالم آئی ڈی / صارف نام اور پاس ورڈ دونوں درج کریں۔';
        errBox.style.display = 'block';
      }
      return;
    }

    if (btn) btn.disabled = true;
    try {
      const res = await apiFetchJson('/api/jamiat-tube/auth/login', {
        method: 'POST',
        body: { username, password }
      });
      if (!res.ok) {
        if (errBox) {
          errBox.textContent = res.data.message || 'لاگ اِن ناکام رہا؛ شناخت یا پاس ورڈ چیک کریں یا سرور کنکشن یقینی بنائیں۔';
          errBox.style.display = 'block';
        }
        return;
      }

      state.user = res.data.user;
      state.token = res.data.token || '';
      if (state.token) {
        sessionStorage.setItem(JT_STORAGE.AUTH_TOKEN, state.token);
      }
      if (pEl) pEl.value = '';
      closeJtAuthModal();
      await refreshNotificationsSilent();
      renderAuthAndNotificationHeader();
      toast(`خوش آمدید! ${state.user.display_name_ur}${state.user.unique_scholar_id ? ' (' + state.user.unique_scholar_id + ')' : ''} کامیابی سے لاگ اِن ہو گئے`);

      if (state.user.role === 'media_admin') {
        window.refreshAdminPendingQueue(true);
      } else {
        window.renderMyPendingSubmissionsBox();
      }

      if (_afterLoginCallback) {
        const cb = _afterLoginCallback;
        _afterLoginCallback = null;
        cb();
      }
    } catch (_) {
      if (errBox) {
        errBox.textContent = 'مستند جمعیت ٹیوب سرور سے رابطہ ممکن نہ ہو سکا۔';
        errBox.style.display = 'block';
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.logoutJtUser = async function () {
    try {
      await apiFetchJson('/api/jamiat-tube/auth/logout', { method: 'POST' });
    } catch (_) {}
    state.user = null;
    state.token = '';
    state.unreadCount = 0;
    state.notifications = [];
    sessionStorage.removeItem(JT_STORAGE.AUTH_TOKEN);
    closeScholarMyVideosModal();
    window.closeAdminModerationModal();
    renderAuthAndNotificationHeader();
    toast('کامیابی سے لاگ آؤٹ ہو گیا');
  };

  async function refreshNotificationsSilent() {
    if (!state.user) return;
    try {
      const res = await apiFetchJson('/api/jamiat-tube/notifications');
      if (res.ok) {
        state.notifications = Array.isArray(res.data.notifications) ? res.data.notifications : [];
        state.unreadCount = Number(res.data.unreadCount || 0);
        renderAuthAndNotificationHeader();
      }
    } catch (_) {}
  }

  window.openJtNotificationsModal = async function () {
    if (!state.user) {
      openJtAuthModal(() => window.openJtNotificationsModal(), 'login');
      return;
    }
    const modal = document.getElementById('jtNotificationsModal');
    if (modal) modal.classList.add('open');
    await refreshNotificationsSilent();
    renderNotificationsList();
  };

  window.closeJtNotificationsModal = function () {
    const modal = document.getElementById('jtNotificationsModal');
    if (modal) modal.classList.remove('open');
  };

  function renderNotificationsList() {
    const box = document.getElementById('jtNotificationsListContainer');
    if (!box) return;
    if (!state.notifications.length) {
      box.innerHTML = `
        <div style="padding:32px; text-align:center; color:var(--yt-text-muted);">
          <i class="far fa-bell-slash" style="font-size:2rem; margin-bottom:8px; display:block;"></i>
          اس وقت کوئی اطلاع موجود نہیں ہے۔
        </div>
      `;
      return;
    }

    box.innerHTML = state.notifications.map(n => `
      <div class="jt-notif-item ${n.is_read ? '' : 'unread'}" data-notif-id="${n.id}" onclick="handleNotificationClick(${n.id}, '${esc(n.submission_id || '')}', '${esc(n.event_type || '')}')">
        <div style="flex:1;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
            ${!n.is_read ? '<span style="background:#dc2626; color:#fff; font-size:0.7rem; font-weight:800; padding:1px 7px; border-radius:999px;">نئی اطلاع</span>' : ''}
            <strong>${esc(n.title || 'اطلاع')}</strong>
            ${n.decision_label ? `<span class="jt-badge ${n.event_type.includes('reject') ? 'rejected' : (n.event_type.includes('publish') || n.event_type.includes('verif') ? 'published' : 'under_review')}">${esc(n.decision_label)}</span>` : ''}
          </div>
          <div style="font-size:0.88rem; line-height:1.7;">${esc(n.message)}</div>
          <div style="font-size:0.76rem; color:var(--yt-text-muted); margin-top:4px;">
            <i class="far fa-clock"></i> ${formatIsoDateTimeUr(n.created_at)}
            ${n.submission_id ? '<span style="color:var(--yt-emerald); font-weight:700; margin-right:8px;">← کلک کر کے متعلقہ درخواست کھولیں</span>' : ''}
          </div>
        </div>
      </div>
    `).join('');
  }

  window.markAllJtNotificationsRead = async function () {
    await apiFetchJson('/api/jamiat-tube/notifications/read-all', { method: 'POST' });
    await refreshNotificationsSilent();
    renderNotificationsList();
  };

  window.handleNotificationClick = async function (notifId, submissionId, eventType) {
    try {
      await apiFetchJson(`/api/jamiat-tube/notifications/${notifId}/read`, { method: 'POST' });
    } catch (_) {}
    await refreshNotificationsSilent();
    closeJtNotificationsModal();

    if (!state.user) return;
    if (!submissionId) {
      if (String(eventType || '').includes('scholar')) {
        if (state.user.role === 'media_admin') {
          await window.openAdminModerationModal('scholars');
        } else {
          await window.openScholarMyVideosModal('profile');
        }
      }
      return;
    }
    state.focusedSubmissionId = submissionId;
    if (state.user.role === 'media_admin') {
      await window.openAdminModerationModal('submissions', 'all', submissionId);
    } else {
      await window.openScholarMyVideosModal('all', submissionId);
    }
  };

  // ==========================================================================
  // 3. RESUMABLE CHUNKED FILE UPLOAD + UNIFIED UPLOAD & REVISION STUDIO
  // ==========================================================================

  function computeClientFileKey(file, kind) {
    return `${kind}:${file.name}:${file.size}:${file.lastModified || 0}:${state.user ? state.user.id : 0}`;
  }

  async function uploadFileResumable(file, fileKind, onProgress) {
    const resumeMap = readLocal(JT_STORAGE.UPLOAD_RESUME_MAP, {});
    const fileKey = computeClientFileKey(file, fileKind);
    let uploadId = resumeMap[fileKey] || '';
    let offset = 0;

    if (uploadId) {
      const st = await apiFetchJson(`/api/jamiat-tube/uploads/${encodeURIComponent(uploadId)}/status`);
      if (st.ok && Number(st.data.totalSize) === file.size) {
        if (st.data.completed) {
          if (onProgress) onProgress(file.size, file.size, uploadId, true);
          return uploadId;
        }
        offset = Number(st.data.receivedBytes || 0);
      } else {
        uploadId = '';
      }
    }

    if (!uploadId) {
      const initRes = await apiFetchJson('/api/jamiat-tube/uploads/init', {
        method: 'POST',
        body: {
          file_kind: fileKind,
          filename: file.name,
          mime_type: file.type || (fileKind === 'thumbnail' ? 'image/jpeg' : (fileKind === 'audio' ? 'audio/mpeg' : 'video/mp4')),
          total_size: file.size
        }
      });
      if (!initRes.ok || !initRes.data.uploadId) {
        throw new Error((initRes.data && initRes.data.message) || 'اپ لوڈ سیشن شروع کرنے میں خرابی پیش آئی۔');
      }
      uploadId = initRes.data.uploadId;
      offset = Number(initRes.data.receivedBytes || 0);
      resumeMap[fileKey] = uploadId;
      writeLocal(JT_STORAGE.UPLOAD_RESUME_MAP, resumeMap);
    }

    while (offset < file.size) {
      if (state.uploadPausedForTest) {
        throw new Error('UPLOAD_INTERRUPTED_NETWORK');
      }
      const end = Math.min(file.size, offset + CHUNK_SIZE_BYTES);
      const slice = file.slice(offset, end);
      const buf = await slice.arrayBuffer();

      const resp = await fetch(`/api/jamiat-tube/uploads/${encodeURIComponent(uploadId)}/chunk`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getAuthHeaders({
          'Content-Type': 'application/octet-stream',
          'X-Chunk-Offset': String(offset)
        }),
        body: buf
      });

      let payload = {};
      try {
        payload = await resp.json();
      } catch (_) {}

      if (resp.status === 409 && payload && typeof payload.expectedOffset === 'number') {
        // Auto-recover to server's exact saved byte offset!
        offset = payload.expectedOffset;
        continue;
      }
      if (!resp.ok || payload.ok === false) {
        throw new Error(payload.message || `اپ لوڈ کے دوران کنکشن منقطع ہوا (HTTP ${resp.status})`);
      }

      offset = Number(payload.receivedBytes || end);
      if (onProgress) onProgress(offset, file.size, uploadId, Boolean(payload.completed));
    }

    return uploadId;
  }

  // Expose controlled hook for E2E interrupted-upload & auto-resume verification
  window.__jtSetUploadInterruptionSimulation = function (paused) {
    state.uploadPausedForTest = Boolean(paused);
  };

  window.openStudioUploadModal = function (mode, revisionSub) {
    const normalizedMode = mode === 'video' ? 'video' : 'reel';
    if (!state.user) {
      // Prompt §2: First-time click on "+ اپلوڈ کریں" presents Comprehensive Scholar Registration Form!
      openJtAuthModal(() => window.openStudioUploadModal(normalizedMode, revisionSub), 'register');
      return;
    }

    if (state.user.role === 'scholar' && state.user.verification_status !== 'verified') {
      toast('🔒 آپ کی رجسٹریشن زیرِ تصدیق ہے — میڈیا ایڈمن کی منظوری اور منفرد عالم آئی ڈی جاری ہونے کے بعد ہی اپلوڈ اسٹوڈیو کھلتا ہے');
      window.openScholarMyVideosModal('profile');
      return;
    }

    if (state.user.role === 'scholar') {
      if (normalizedMode === 'video' && state.user.can_upload_video === false) {
        toast('⚠️ آپ کے اکاؤنٹ پر اس وقت ویڈیو اپلوڈ کی اجازت غیر فعال ہے — براہِ کرم میڈیا ایڈمن سے رابطہ کریں');
        return;
      }
      if (normalizedMode === 'reel' && state.user.can_upload_reel === false) {
        toast('⚠️ آپ کے اکاؤنٹ پر اس وقت ریل اپلوڈ کی اجازت غیر فعال ہے — براہِ کرم میڈیا ایڈمن سے رابطہ کریں');
        return;
      }
    }

    const modal = document.getElementById('ytStudioModal');
    const revBanner = document.getElementById('jtRevisionModeBanner');
    const submitBtn = document.getElementById('studioSubmitBtn');
    const progressWrap = document.getElementById('jtUploadProgressWrap');
    if (progressWrap) progressWrap.classList.remove('active');

    if (revisionSub && revisionSub.id) {
      state.revisionSubmissionId = revisionSub.id;
      state.revisionOriginal = revisionSub;
      window.setStudioUploadMode(revisionSub.video_format === 'video' ? 'video' : 'reel');
      document.getElementById('studioTitle').value = revisionSub.title || '';
      document.getElementById('studioSpeaker').value = revisionSub.speaker || '';
      document.getElementById('studioCategory').value = revisionSub.category || 'عقیدہ و منہجِ سلف';
      document.getElementById('studioDuration').value = revisionSub.duration || '42:15';
      document.getElementById('studioLocation').value = revisionSub.location || '';
      document.getElementById('studioDescription').value = revisionSub.description || '';
      document.getElementById('studioVideoUrl').value = revisionSub.has_private_video ? '' : (revisionSub.youtube_url || '');
      const tagsEl = document.getElementById('studioTagsInput');
      if (tagsEl) tagsEl.value = revisionSub.tags || '';
      const plSel = document.getElementById('studioTargetPlaylistId');
      if (plSel) plSel.value = revisionSub.target_playlist_id || '';
      const revNotesEl = document.getElementById('jtRevisionNotesInput');
      if (revNotesEl) revNotesEl.value = '';

      if (revBanner) {
        revBanner.style.display = 'block';
        revBanner.innerHTML = `
          <div style="font-weight:800; color:#991b1b; margin-bottom:4px;">
            <i class="fas fa-edit"></i> اصلاح و دوبارہ ارسال موڈ — کوڈ: ${esc(revisionSub.tracking_code)} (موجودہ نسخہ v${urNum(revisionSub.current_version_number)})
          </div>
          <div style="margin-bottom:6px;"><strong>میڈیا ایڈمن کی جانب سے استرداد کی وجہ:</strong> ${esc(revisionSub.rejection_reason || 'اصلاح مطلوب ہے')}</div>
          <div style="font-size:0.82rem; color:#065f46;">
            <i class="fas fa-info-circle"></i> صرف عنوان/تفصیل/معلومات بدلنے پر فائل دوبارہ منتخب کرنے کی ضرورت نہیں۔ اگر نئی فائل منتخب کریں گے تو نیا نجی نسخہ (v${urNum(Number(revisionSub.current_version_number || 1) + 1)}) اسی درخواست سے جڑ جائے گا اور پرانا نسخہ نجی رہے گا۔
          </div>
        `;
      }
      const revNotesWrap = document.getElementById('jtRevisionNotesGroup');
      if (revNotesWrap) revNotesWrap.style.display = 'block';
      if (submitBtn) {
        submitBtn.innerHTML = '<i class="fas fa-paper-plane"></i> دوبارہ منظوری کے لیے بھیجیں';
      }
    } else {
      state.revisionSubmissionId = null;
      state.revisionOriginal = null;
      const form = document.getElementById('ytStudioUploadForm');
      if (form) form.reset();
      const prev = document.getElementById('studioSelectedFilePreview');
      if (prev) prev.style.display = 'none';
      if (revBanner) revBanner.style.display = 'none';
      const revNotesWrap = document.getElementById('jtRevisionNotesGroup');
      if (revNotesWrap) revNotesWrap.style.display = 'none';
      window.setStudioUploadMode(normalizedMode);
      if (submitBtn) {
        submitBtn.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> نجی طور پر جمع کریں (برائے ایڈمن منظوری)';
      }
    }

    renderAuthAndNotificationHeader();
    updateUploadModeNoticeUi();
    if (modal) modal.classList.add('open');
    window.renderMyPendingSubmissionsBox();
  };
  window.openUploadStudioModal = window.openStudioUploadModal;

  let _activeFormIdempotencyKey = '';

  window.submitStudioUploadForm = async function (e) {
    e.preventDefault();
    if (!state.user) {
      openJtAuthModal();
      return;
    }

    const submitBtn = document.getElementById('studioSubmitBtn');
    const mode = (document.getElementById('studioVideoFormat').value || 'reel') === 'video' ? 'video' : 'reel';
    const title = (document.getElementById('studioTitle').value || '').trim();
    const speaker = (document.getElementById('studioSpeaker').value || '').trim();
    const category = document.getElementById('studioCategory').value || 'عقیدہ و منہجِ سلف';
    const duration = (document.getElementById('studioDuration').value || '').trim() || (mode === 'reel' ? '0:55' : '42:15');
    const videoUrl = (document.getElementById('studioVideoUrl').value || '').trim();
    const description = (document.getElementById('studioDescription').value || '').trim();
    const location = (document.getElementById('studioLocation').value || '').trim();
    const plSelect = document.getElementById('studioTargetPlaylistId');
    const targetPlaylistId = plSelect ? (plSelect.value === 'none' ? '' : plSelect.value) : '';
    let targetPlaylistTitle = '';
    if (plSelect && targetPlaylistId && plSelect.selectedIndex >= 0) {
      targetPlaylistTitle = (plSelect.options[plSelect.selectedIndex].text || '').replace(/^📚\s*/, '').trim();
    }
    const tags = ((document.getElementById('studioTagsInput') || {}).value || '').trim();
    const revisionNotes = ((document.getElementById('jtRevisionNotesInput') || {}).value || '').trim();

    const tosChk = document.getElementById('jtConsentYoutubeTos');
    const rightsChk = document.getElementById('jtConsentRightsManhaj');
    if ((tosChk && !tosChk.checked) || (rightsChk && !rightsChk.checked)) {
      toast('⚠️ یوٹیوب شرائطِ استعمال، رازداری اور منہجی و ادارتی حقوق کی تصدیق لازمی ہے');
      return;
    }

    const videoFile = ((document.getElementById('studioVideoFileInput') || {}).files || [])[0] || null;
    const thumbFile = ((document.getElementById('studioThumbnailFile') || {}).files || [])[0] || null;
    const audioFile = ((document.getElementById('studioAudioFileInput') || {}).files || [])[0] || null;

    if (!title || title.length < 3) {
      toast('⚠️ براہِ کرم کم از کم ۳ حروف کا واضح عنوان درج کریں');
      return;
    }

    const isRevision = Boolean(state.revisionSubmissionId);
    if (!isRevision && !videoFile && !videoUrl) {
      toast('⚠️ براہِ کرم ویڈیو/ریل فائل منتخب کریں یا سرکاری یوٹیوب چینل کا لنک درج کریں');
      return;
    }

    if (!_activeFormIdempotencyKey) {
      _activeFormIdempotencyKey = randomIdemKey(isRevision ? 'rev' : 'sub');
    }

    const progressWrap = document.getElementById('jtUploadProgressWrap');
    const progressBar = document.getElementById('jtUploadProgressBar');
    const progressLbl = document.getElementById('jtUploadProgressText');

    const updateProgUi = (label, received, total) => {
      if (!progressWrap) return;
      progressWrap.classList.add('active');
      const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
      if (progressBar) progressBar.style.width = `${pct}%`;
      if (progressLbl) {
        const recMb = (received / (1024 * 1024)).toFixed(2);
        const totMb = (total / (1024 * 1024)).toFixed(2);
        progressLbl.textContent = `${label} — ${urNum(pct)}٪ (${recMb} MB / ${totMb} MB)`;
      }
    };

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> سرور پر محفوظ ترسیل جاری ہے...';
    }

    try {
      let videoUploadId = '';
      let thumbUploadId = '';
      let audioUploadId = '';

      if (videoFile) {
        updateProgUi('ویڈیو/ریل فائل اپ لوڈ ہو رہی ہے', 0, videoFile.size);
        videoUploadId = await uploadFileResumable(videoFile, 'video', (rec, tot) => {
          updateProgUi('ویڈیو/ریل فائل اپ لوڈ ہو رہی ہے', rec, tot);
        });
      }
      if (thumbFile) {
        updateProgUi('کسٹم تھمب نیل اپ لوڈ ہو رہا ہے', 0, thumbFile.size);
        thumbUploadId = await uploadFileResumable(thumbFile, 'thumbnail', (rec, tot) => {
          updateProgUi('کسٹم تھمب نیل اپ لوڈ ہو رہا ہے', rec, tot);
        });
      }
      if (audioFile) {
        updateProgUi('مجاز اصل آڈیو فائل اپ لوڈ ہو رہی ہے', 0, audioFile.size);
        audioUploadId = await uploadFileResumable(audioFile, 'audio', (rec, tot) => {
          updateProgUi('مجاز اصل آڈیو فائل اپ لوڈ ہو رہی ہے', rec, tot);
        });
      }

      let res;
      if (isRevision) {
        res = await apiFetchJson(`/api/jamiat-tube/submissions/${encodeURIComponent(state.revisionSubmissionId)}/revise`, {
          method: 'PUT',
          headers: { 'X-Idempotency-Key': _activeFormIdempotencyKey },
          body: {
            title,
            description,
            speaker,
            category,
            location,
            duration,
            target_playlist_id: targetPlaylistId,
            target_playlist_title: targetPlaylistTitle,
            tags,
            video_upload_id: videoUploadId,
            thumbnail_upload_id: thumbUploadId,
            audio_upload_id: audioUploadId,
            video_url: videoUrl,
            revision_notes: revisionNotes
          }
        });
      } else {
        res = await apiFetchJson('/api/jamiat-tube/submissions', {
          method: 'POST',
          headers: { 'X-Idempotency-Key': _activeFormIdempotencyKey },
          body: {
            video_format: mode,
            title,
            description,
            speaker,
            category,
            location,
            duration,
            target_playlist_id: targetPlaylistId,
            target_playlist_title: targetPlaylistTitle,
            tags,
            video_upload_id: videoUploadId,
            thumbnail_upload_id: thumbUploadId,
            audio_upload_id: audioUploadId,
            video_url: videoUrl,
            consent_youtube_tos: true,
            consent_rights_manhaj: true,
            idempotency_key: _activeFormIdempotencyKey
          }
        });
      }

      if (!res.ok) {
        toast(`⚠️ ${res.data.message || 'درخواست محفوظ نہیں ہو سکی'}`);
        return;
      }

      _activeFormIdempotencyKey = '';
      state.revisionSubmissionId = null;
      state.revisionOriginal = null;
      toast(res.data.message || 'الحمد للہ! درخواست «زیرِ جائزہ» حیثیت میں محفوظ ہو گئی۔');

      const form = document.getElementById('ytStudioUploadForm');
      if (form) form.reset();
      const prev = document.getElementById('studioSelectedFilePreview');
      if (prev) prev.style.display = 'none';
      if (progressWrap) progressWrap.classList.remove('active');

      await refreshNotificationsSilent();
      await window.renderMyPendingSubmissionsBox();
      if (state.user && state.user.role === 'media_admin') {
        await window.refreshAdminPendingQueue(true);
      }
      window.closeStudioUploadModal();
      if (state.user && state.user.role === 'scholar') {
        window.openScholarMyVideosModal('under_review', res.data.submission && res.data.submission.id);
      }
    } catch (err) {
      const msg = (err && err.message === 'UPLOAD_INTERRUPTED_NETWORK')
        ? '⚠️ نیٹ ورک کنکشن عارضی طور پر منقطع ہوا — دوبارہ بٹن دبانے پر اپ لوڈ اسی محفوظ مقام (Byte Offset) سے جاری ہو گا!'
        : `⚠️ اپ لوڈ میں رکاوٹ: ${(err && err.message) || 'سرور سے رابطہ چیک کریں'} — دوبارہ کوشش کرنے پر وہیں سے جاری ہو گا۔`;
      toast(msg);
      if (progressLbl) progressLbl.textContent = msg;
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = state.revisionSubmissionId
          ? '<i class="fas fa-paper-plane"></i> دوبارہ منظوری کے لیے بھیجیں'
          : '<i class="fas fa-cloud-upload-alt"></i> نجی طور پر جمع کریں (برائے ایڈمن منظوری)';
      }
    }
  };

  // Authoritative summary box inside Upload Studio Modal
  window.renderMyPendingSubmissionsBox = async function () {
    const box = document.getElementById('myPendingSubmissionsBox');
    if (!box) return;
    if (!state.user) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    try {
      const res = await apiFetchJson('/api/jamiat-tube/submissions?tab=all&page=1&per_page=5');
      if (!res.ok || !Array.isArray(res.data.submissions) || res.data.submissions.length === 0) {
        box.style.display = 'none';
        box.innerHTML = '';
        return;
      }
      const counts = res.data.tabCounts || {};
      box.style.display = 'block';
      box.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <div style="font-weight:700; color:var(--yt-emerald); font-size:0.94rem;">
            <i class="fas fa-clipboard-check"></i> مستند سرور ریکارڈ (کل: ${urNum(counts.all || 0)} • زیرِ جائزہ: ${urNum(counts.under_review || 0)} • شائع شدہ: ${urNum(counts.published || 0)})
          </div>
          <button type="button" class="jt-pill-btn" onclick="closeStudioUploadModal(); ${state.user.role === 'media_admin' ? "openAdminModerationModal('submissions')" : "openScholarMyVideosModal('all')"}">
            مکمل ۵-ٹیب پینل کھولیں <i class="fas fa-arrow-left"></i>
          </button>
        </div>
        <div style="display:flex; flex-direction:column; gap:7px;">
          ${res.data.submissions.map(sub => `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 12px; background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:10px; font-size:0.84rem;">
              <div>
                <strong>${esc(sub.title)}</strong>
                <span style="color:var(--yt-text-muted); margin-right:6px;">(${sub.video_format === 'reel' ? '📱 ریل' : '🎬 ویڈیو'} • v${urNum(sub.current_version_number)})</span>
              </div>
              <span class="jt-badge ${esc(sub.status)}">${esc(sub.status_label_ur)}</span>
            </div>
          `).join('')}
        </div>
      `;
    } catch (_) {
      box.style.display = 'none';
    }
  };

  // ==========================================================================
  // 4. SCHOLAR 5-TAB PANEL («میری ویڈیوز»)
  // ==========================================================================

  const FIVE_TABS = [
    { key: 'all', label: 'تمام', icon: 'fa-layer-group' },
    { key: 'under_review', label: 'زیرِ جائزہ', icon: 'fa-hourglass-half' },
    { key: 'approved', label: 'منظور شدہ', icon: 'fa-check-circle' },
    { key: 'rejected', label: 'مسترد شدہ', icon: 'fa-exclamation-circle' },
    { key: 'published', label: 'شائع شدہ', icon: 'fa-globe' }
  ];

  function buildFiveTabsHtml(activeTab, counts, onClickFnName) {
    const c = counts || { all: 0, under_review: 0, approved: 0, rejected: 0, published: 0 };
    return `
      <div class="jt-status-tabs" role="tablist">
        ${FIVE_TABS.map(t => `
          <button
            type="button"
            role="tab"
            aria-selected="${activeTab === t.key ? 'true' : 'false'}"
            class="jt-status-tab ${activeTab === t.key ? 'active' : ''}"
            data-status-tab="${t.key}"
            onclick="${onClickFnName}('${t.key}')"
          >
            <i class="fas ${t.icon}"></i>
            <span>${t.label}</span>
            <span class="jt-cnt">${urNum(c[t.key] || 0)}</span>
          </button>
        `).join('')}
      </div>
    `;
  }

  function resolveSubmissionThumb(sub) {
    if (sub.thumbnail_url) return sub.thumbnail_url;
    if (sub.youtube_id) return `https://img.youtube.com/vi/${sub.youtube_id}/hqdefault.jpg`;
    const pfx = window.__SJAHM_REL_PREFIX__ || '.';
    return `${pfx}/images/youtube-channel-logo.jpg`;
  }

  window.openScholarMyVideosModal = async function (tab, focusSubId) {
    if (!state.user) {
      openJtAuthModal(() => window.openScholarMyVideosModal(tab, focusSubId));
      return;
    }
    if (tab) state.scholarTab = tab;
    if (focusSubId) state.focusedSubmissionId = focusSubId;
    state.scholarPage = 1;
    const modal = document.getElementById('jtScholarVideosModal');
    if (modal) modal.classList.add('open');
    await loadAndRenderScholarPanel();
    startPanelAutoRefresh();
  };

  window.closeScholarMyVideosModal = function () {
    const modal = document.getElementById('jtScholarVideosModal');
    if (modal) modal.classList.remove('open');
    const prevBox = document.getElementById('jtScholarPrivatePreviewBox');
    if (prevBox) {
      prevBox.style.display = 'none';
      prevBox.innerHTML = '';
    }
    stopPanelAutoRefreshIfClosed();
  };

  window.switchScholarStatusTab = async function (tabKey) {
    state.scholarTab = tabKey;
    state.scholarPage = 1;
    await loadAndRenderScholarPanel();
  };

  window.changeScholarPage = async function (nextPage) {
    state.scholarPage = Math.max(1, nextPage);
    await loadAndRenderScholarPanel();
  };

  state.scholarFilters = { q: '', video_format: '' };

  window.applyScholarPanelFilters = async function () {
    const qEl = document.getElementById('jtSchFilterQ');
    const fEl = document.getElementById('jtSchFilterFormat');
    state.scholarFilters = {
      q: qEl ? qEl.value.trim() : '',
      video_format: fEl ? fEl.value : ''
    };
    state.scholarPage = 1;
    await loadAndRenderScholarPanel();
  };

  window.resetScholarPanelFilters = async function () {
    state.scholarFilters = { q: '', video_format: '' };
    state.scholarPage = 1;
    await loadAndRenderScholarPanel();
  };

  async function loadAndRenderScholarPanel() {
    const container = document.getElementById('jtScholarVideosBody');
    if (!container || !state.user) return;

    const u = state.user;
    const isVerified = u.role === 'media_admin' || u.verification_status === 'verified';
    const uidText = u.unique_scholar_id || 'تصدیق کے بعد جاری ہو گا';
    const verLabel = isVerified
      ? 'تصدیق شدہ عالم • اپلوڈ اسٹوڈیو فعال'
      : (u.verification_status === 'rejected'
          ? 'رجسٹریشن میں اصلاح مطلوب'
          : (u.verification_status === 'suspended' ? 'اکاؤنٹ عارضی معطل' : 'زیرِ تصدیق (میڈیا ایڈمن جائزہ)'));

    const identityBannerHtml = `
      <div class="jt-scholar-id-card" style="margin-bottom:14px;">
        <div>
          <div style="font-size:0.8rem; color:#fde68a; font-weight:700;">جمعیت ٹیوب — عالمِ دین کا ذاتی علمی پینل و شناخت</div>
          <div style="font-size:1.12rem; font-weight:800; margin-top:2px;">${esc(u.display_name_ur)}</div>
          <div style="font-size:0.82rem; opacity:0.9; margin-top:2px;">
            حیثیت: <strong>${esc(verLabel)}</strong>
            ${u.institution_name ? ` • ادارہ: ${esc(u.institution_name)}` : ''}
          </div>
        </div>
        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px;">
          <span class="jt-uid-mono" title="منفرد عالم صارف آئی ڈی">${esc(uidText)}</span>
          <button type="button" class="jt-pill-btn ${state.scholarTab === 'profile' ? 'active' : ''}" style="background:${state.scholarTab === 'profile' ? '#fde68a' : 'rgba(255,255,255,0.16)'}; color:${state.scholarTab === 'profile' ? '#042214' : '#fff'}; border-color:rgba(253,230,138,0.6);" onclick="switchScholarStatusTab('profile')">
            <i class="fas fa-id-card"></i> میرا پروفائل، اسناد و استفتاء
          </button>
          ${isVerified ? `
            <button type="button" class="yt-create-btn" style="padding:6px 14px; font-size:0.84rem; background:linear-gradient(135deg,#c9a84c,#f3d27a); color:#042214;" onclick="closeScholarMyVideosModal(); openStudioUploadModal('video');">
              <i class="fas fa-plus"></i> نئی ویڈیو / ریل اپلوڈ
            </button>
          ` : ''}
        </div>
      </div>
    `;

    if (state.scholarTab === 'profile' && window.renderJtScholarProfileTab) {
      await window.renderJtScholarProfileTab(container, identityBannerHtml, buildFiveTabsHtml('profile', (state.scholarData && state.scholarData.tabCounts) || null, 'switchScholarStatusTab'));
      return;
    }

    const sf = state.scholarFilters || { q: '', video_format: '' };
    const qs = new URLSearchParams({
      tab: state.scholarTab === 'profile' ? 'all' : state.scholarTab,
      page: String(state.scholarPage),
      per_page: '10'
    });
    if (sf.q) qs.set('q', sf.q);
    if (sf.video_format) qs.set('video_format', sf.video_format);

    const res = await apiFetchJson(`/api/jamiat-tube/submissions?${qs.toString()}`);
    if (!res.ok) {
      container.innerHTML = `${identityBannerHtml}<div style="padding:24px; color:#dc2626;">${esc(res.data.message || 'سرور سے ریکارڈ حاصل کرنے میں خرابی')}</div>`;
      return;
    }

    state.scholarData = res.data;
    const items = Array.isArray(res.data.submissions) ? res.data.submissions : [];
    const pg = res.data.pagination || { page: 1, totalPages: 1, totalItems: items.length };

    const rowsHtml = items.length === 0
      ? `<div style="padding:36px; text-align:center; background:var(--yt-surface-2); border-radius:14px; color:var(--yt-text-muted);">اس ٹیب یا تلاش کے مطابق کوئی اندراج موجود نہیں ہے۔</div>`
      : items.map(sub => {
          const isFocused = state.focusedSubmissionId === sub.id;
          return `
            <div class="jt-sub-row ${isFocused ? 'focused-highlight' : ''}" data-sub-id="${esc(sub.id)}">
              <div class="jt-sub-thumb">
                <img src="${esc(resolveSubmissionThumb(sub))}" alt="${esc(sub.title)}" loading="lazy" onerror="this.onerror=null;this.src='${esc((window.__SJAHM_REL_PREFIX__ || '.') + '/images/youtube-channel-logo.jpg')}'" />
                <span class="jt-sub-kind-tag">${sub.video_format === 'reel' ? '📱 ریل' : '🎬 ویڈیو'}</span>
              </div>
              <div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                  <span class="jt-badge ${esc(sub.status)}">${esc(sub.status_label_ur)}</span>
                  <span style="font-size:0.78rem; color:var(--yt-text-muted); font-family:monospace;">${esc(sub.tracking_code)} • v${urNum(sub.current_version_number)}</span>
                </div>
                <h4 style="margin:0 0 4px 0; font-size:1.05rem;">${esc(sub.title)}</h4>
                <div style="font-size:0.83rem; color:var(--yt-text-sub);">
                  <span><i class="far fa-calendar-alt"></i> اپ لوڈ تاریخ: ${formatIsoDateTimeUr(sub.created_at)}</span>
                  ${sub.category ? ` • <span>${esc(sub.category)}</span>` : ''}
                </div>
                ${sub.status === 'rejected' && sub.rejection_reason ? `
                  <div class="jt-rejection-callout">
                    <strong><i class="fas fa-exclamation-triangle"></i> استرداد کی وجہ:</strong> ${esc(sub.rejection_reason)}
                  </div>
                ` : ''}
                ${sub.status === 'published' && sub.youtube_url ? `
                  <div style="margin-top:6px; font-size:0.84rem;">
                    <a href="${esc(sub.youtube_url)}" target="_blank" rel="noopener" style="color:var(--yt-emerald); font-weight:700;">
                      <i class="fab fa-youtube" style="color:#dc2626;"></i> سرکاری یوٹیوب لنک کھولیں (${esc(sub.youtube_id)})
                    </a>
                  </div>
                ` : ''}
              </div>
              <div style="display:flex; flex-direction:column; gap:7px; align-items:flex-end;">
                ${sub.has_private_video || sub.youtube_id ? `
                  <button type="button" class="jt-pill-btn" onclick="previewScholarPrivateVideo('${esc(sub.id)}')">
                    <i class="fas fa-play-circle"></i> پیش منظر
                  </button>
                ` : ''}
                ${sub.status === 'rejected' ? `
                  <button type="button" class="yt-create-btn" style="padding:7px 15px; font-size:0.86rem;" onclick="startScholarRevision('${esc(sub.id)}')">
                    <i class="fas fa-edit"></i> اصلاح کریں
                  </button>
                ` : ''}
              </div>
            </div>
          `;
        }).join('');

    container.innerHTML = `
      ${identityBannerHtml}
      ${buildFiveTabsHtml(state.scholarTab, res.data.tabCounts, 'switchScholarStatusTab')}
      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; margin-bottom:12px; padding:10px 12px; background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:12px;">
        <div style="display:flex; flex-wrap:wrap; gap:8px; flex:1; min-width:240px;">
          <input type="text" id="jtSchFilterQ" class="yt-input" value="${esc(sf.q)}" placeholder="میری ویڈیوز و ریلز میں عنوان یا کوڈ سے تلاش..." style="flex:1; min-width:190px; padding:6px 12px;" onkeydown="if(event.key==='Enter'){event.preventDefault();applyScholarPanelFilters();}" />
          <select id="jtSchFilterFormat" class="yt-sort-select" onchange="applyScholarPanelFilters()">
            <option value="" ${!sf.video_format ? 'selected' : ''}>ویڈیو اور ریل دونوں</option>
            <option value="video" ${sf.video_format === 'video' ? 'selected' : ''}>صرف ویڈیوز</option>
            <option value="reel" ${sf.video_format === 'reel' ? 'selected' : ''}>صرف ریلز</option>
          </select>
          <button type="button" class="jt-pill-btn" onclick="applyScholarPanelFilters()"><i class="fas fa-search"></i> تلاش</button>
          ${(sf.q || sf.video_format) ? `<button type="button" class="jt-pill-btn" onclick="resetScholarPanelFilters()"><i class="fas fa-eraser"></i> صاف کریں</button>` : ''}
        </div>
        <div style="display:flex; align-items:center; gap:8px; font-size:0.84rem; color:var(--yt-text-sub);">
          <span>کل نتائج: <strong>${urNum(pg.totalItems)}</strong></span>
          <button type="button" class="jt-pill-btn" onclick="switchScholarStatusTab('${esc(state.scholarTab)}')"><i class="fas fa-sync-alt"></i> تازہ کریں</button>
        </div>
      </div>
      <div id="jtScholarPrivatePreviewBox" style="display:none; margin-bottom:14px;"></div>
      <div>${rowsHtml}</div>
      <div class="jt-pagination-bar">
        <span style="font-size:0.85rem; color:var(--yt-text-sub);">صفحہ ${urNum(pg.page)} از ${urNum(pg.totalPages)}</span>
        <div style="display:flex; gap:8px;">
          <button type="button" class="jt-pill-btn" ${pg.page <= 1 ? 'disabled' : ''} onclick="changeScholarPage(${pg.page - 1})">پچھلا صفحہ</button>
          <button type="button" class="jt-pill-btn" ${pg.page >= pg.totalPages ? 'disabled' : ''} onclick="changeScholarPage(${pg.page + 1})">اگلا صفحہ</button>
        </div>
      </div>
    `;
  }

  async function mountPrivateStreamIntoElement(containerEl, sub) {
    if (sub.has_private_video) {
      // Same-origin uses HttpOnly cookie automatically; if cross-origin Bearer token is used, fetch blob securely (zero token in URL!)
      const resp = await fetch(`/api/jamiat-tube/submissions/${encodeURIComponent(sub.id)}/private-stream?version=${sub.current_version_number}`, {
        credentials: 'include',
        headers: getAuthHeaders()
      });
      if (!resp.ok) {
        containerEl.innerHTML = `<div style="padding:18px; color:#fecaca;">نجی ویڈیو چلانے کی اجازت نہیں یا فائل دستیاب نہیں (HTTP ${resp.status})۔</div>`;
        return;
      }
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      containerEl.innerHTML = `<video controls autoplay playsinline src="${objUrl}" style="width:100%; max-height:360px; background:#000; display:block;"></video>`;
    } else if (sub.youtube_id) {
      containerEl.innerHTML = `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(sub.youtube_id)}?rel=0" style="width:100%; aspect-ratio:16/9; max-height:360px; border:0;" allowfullscreen></iframe>`;
    }
  }

  window.previewScholarPrivateVideo = async function (subId) {
    const det = await apiFetchJson(`/api/jamiat-tube/submissions/${encodeURIComponent(subId)}`);
    if (!det.ok || !det.data.submission) {
      toast(det.data.message || 'نجی پیش منظر دستیاب نہیں');
      return;
    }
    const box = document.getElementById('jtScholarPrivatePreviewBox');
    if (!box) return;
    box.style.display = 'block';
    box.innerHTML = `
      <div style="background:#0f172a; color:#fff; border-radius:14px; overflow:hidden; border:2px solid #c9a84c;">
        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 14px;">
          <strong>🔒 نجی پیش منظر: ${esc(det.data.submission.title)} (v${urNum(det.data.submission.current_version_number)})</strong>
          <button type="button" class="jt-pill-btn" onclick="document.getElementById('jtScholarPrivatePreviewBox').style.display='none'; document.getElementById('jtScholarPrivatePreviewBox').innerHTML='';">بند کریں</button>
        </div>
        <div id="jtScholarPrivateVideoStage">لوڈ ہو رہا ہے...</div>
      </div>
    `;
    const stage = document.getElementById('jtScholarPrivateVideoStage');
    if (stage) await mountPrivateStreamIntoElement(stage, det.data.submission);
  };

  window.startScholarRevision = async function (subId) {
    const det = await apiFetchJson(`/api/jamiat-tube/submissions/${encodeURIComponent(subId)}`);
    if (!det.ok || !det.data.submission) {
      toast(det.data.message || 'درخواست لوڈ کرنے میں خرابی');
      return;
    }
    closeScholarMyVideosModal();
    window.openStudioUploadModal(det.data.submission.video_format, det.data.submission);
  };

  // ==========================================================================
  // 5. MEDIA ADMIN 5-TAB PANEL («تمام علما کی ویڈیوز اور ریلز») + STUDIO GOVERNANCE
  // ==========================================================================

  window.openAdminModerationModal = async function (section, tab, focusSubId) {
    if (!state.user) {
      openJtAuthModal(() => window.openAdminModerationModal(section, tab, focusSubId));
      return;
    }
    if (state.user.role !== 'media_admin') {
      toast('⚠️ یہ پینل صرف مجاز میڈیا ایڈمن کے لیے مخصوص ہے');
      return;
    }
    if (section) state.adminSection = section;
    if (tab) state.adminTab = tab;
    if (focusSubId) state.focusedSubmissionId = focusSubId;

    const modal = document.getElementById('ytAdminModerationModal');
    if (modal) modal.classList.add('open');

    if (state.adminSection && state.adminSection !== 'submissions') {
      await window.refreshAdminPendingQueue(true);
      await window.switchAdminStudioSection(state.adminSection);
    } else {
      await window.refreshAdminPendingQueue(false);
    }
    if (focusSubId) {
      await window.openAdminSubmissionDetail(focusSubId);
    }
    startPanelAutoRefresh();
  };

  window.closeAdminModerationModal = function () {
    if (window.closeAdminModPreview) window.closeAdminModPreview();
    state.adminSelectedDetail = null;
    const modal = document.getElementById('ytAdminModerationModal');
    if (modal) modal.classList.remove('open');
    stopPanelAutoRefreshIfClosed();
  };

  window.switchAdminStudioSection = async function (sec) {
    state.adminSection = sec;
    if (sec === 'submissions') {
      await window.refreshAdminPendingQueue(false);
    } else if (['scholars', 'audio_admin', 'community_admin'].includes(sec) && window.renderJtAdminCustomSection) {
      await window.renderJtAdminCustomSection(sec);
    } else {
      await loadAndRenderAdminStudioOverview();
    }
  };

  window.switchAdminStatusTab = async function (tabKey) {
    state.adminTab = tabKey;
    state.adminPage = 1;
    await window.refreshAdminPendingQueue(false);
  };

  window.changeAdminPage = async function (nextPage) {
    state.adminPage = Math.max(1, nextPage);
    await window.refreshAdminPendingQueue(false);
  };

  window.applyAdminFiltersFromDom = async function () {
    const val = id => ((document.getElementById(id) || {}).value || '').trim();
    state.adminFilters = {
      q: val('jtAdmFilterQ'),
      scholar: val('jtAdmFilterScholar'),
      title: val('jtAdmFilterTitle'),
      period: val('jtAdmFilterPeriod'),
      date_from: val('jtAdmFilterDateFrom'),
      date_to: val('jtAdmFilterDateTo'),
      status: val('jtAdmFilterStatus'),
      video_format: val('jtAdmFilterFormat')
    };
    state.adminPage = 1;
    await window.refreshAdminPendingQueue(false);
  };

  window.resetAllAdminFilters = async function () {
    state.adminFilters = {
      q: '',
      scholar: '',
      title: '',
      period: '',
      date_from: '',
      date_to: '',
      status: '',
      video_format: ''
    };
    state.adminPage = 1;
    await window.refreshAdminPendingQueue(false);
  };

  window.refreshAdminPendingQueue = async function (silent) {
    if (!state.user || state.user.role !== 'media_admin') return;

    const f = state.adminFilters;
    const qs = new URLSearchParams({
      tab: state.adminTab,
      page: String(state.adminPage),
      per_page: '10'
    });
    if (f.q) qs.set('q', f.q);
    if (f.scholar) qs.set('scholar', f.scholar);
    if (f.title) qs.set('title', f.title);
    if (f.period) qs.set('period', f.period);
    if (f.date_from) qs.set('date_from', f.date_from);
    if (f.date_to) qs.set('date_to', f.date_to);
    if (f.status) qs.set('status', f.status);
    if (f.video_format) qs.set('video_format', f.video_format);

    const res = await apiFetchJson(`/api/jamiat-tube/submissions?${qs.toString()}`);
    if (!res.ok) return;

    state.adminData = res.data;
    const badge = document.getElementById('ytPendingAdminBadge');
    const underRevCount = (res.data.tabCounts && res.data.tabCounts.under_review) || 0;
    if (badge) {
      badge.textContent = urNum(underRevCount);
      badge.style.background = underRevCount > 0 ? '#dc2626' : '#0a5c36';
    }

    if (!silent && state.adminSection === 'submissions') {
      renderAdminPanelUi();
    }
  };

  function buildAdminSectionHeaderTabs() {
    const secs = [
      { key: 'submissions', label: 'ویڈیوز و ریلز (۵-ٹیب)', icon: 'fa-photo-video' },
      { key: 'scholars', label: 'علماء رجسٹریشن و تصدیق', icon: 'fa-user-check' },
      { key: 'audio_admin', label: 'مجاز آڈیو انتظام', icon: 'fa-headphones-alt' },
      { key: 'community_admin', label: 'فوائد، استفتاء و اعلانات', icon: 'fa-bullhorn' },
      { key: 'comments', label: 'تبصروں کی نگرانی', icon: 'fa-comments' },
      { key: 'reports', label: 'رپورٹس', icon: 'fa-flag' },
      { key: 'summaries', label: 'علمی خلاصے (انسانی مراجعہ)', icon: 'fa-book-reader' },
      { key: 'stats', label: 'اعداد و شمار', icon: 'fa-chart-bar' }
    ];
    return `
      <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; margin-bottom:14px;">
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${secs.map(s => `
            <button type="button" class="jt-pill-btn ${state.adminSection === s.key ? 'active' : ''}" data-admin-sec="${s.key}" onclick="switchAdminStudioSection('${s.key}')">
              <i class="fas ${s.icon}"></i> ${s.label}
            </button>
          `).join('')}
        </div>
        <div style="display:flex; gap:7px; flex-wrap:wrap;">
          <button type="button" class="jt-pill-btn" onclick="downloadAdminGovernanceBackupJson && downloadAdminGovernanceBackupJson()" title="مکمل انتظامی ریکارڈ کا JSON بیک اپ ڈاؤن لوڈ کریں">
            <i class="fas fa-download" style="color:var(--yt-emerald);"></i> JSON بیک اپ
          </button>
          <button type="button" class="jt-pill-btn" onclick="runAdminYoutubeAvailabilitySweep()" title="یوٹیوب پر نجی یا حذف ہونے والا مواد چیک کر کے عوامی فہرست سے ہٹائیں">
            <i class="fab fa-youtube" style="color:#dc2626;"></i> یوٹیوب نجی/حذف چیک
          </button>
          <button type="button" class="jt-pill-btn" onclick="switchAdminStudioSection('${esc(state.adminSection)}')">
            <i class="fas fa-sync-alt"></i> تازہ کریں
          </button>
        </div>
      </div>
    `;
  }

  function renderAdminPanelUi() {
    const container = document.getElementById('adminPendingQueueContainer');
    if (!container || !state.adminData) return;

    const data = state.adminData;
    const f = state.adminFilters;
    const items = Array.isArray(data.submissions) ? data.submissions : [];
    const pg = data.pagination || { page: 1, totalPages: 1, totalItems: items.length };

    const rowsHtml = items.length === 0
      ? `<div style="padding:36px; text-align:center; background:var(--yt-surface-2); border-radius:14px; color:var(--yt-text-muted);">موجودہ ٹیب یا منتخب فلٹر کے مطابق کوئی اندراج نہیں ملا۔</div>`
      : items.map(sub => {
          const isFocused = state.focusedSubmissionId === sub.id;
          return `
            <div class="jt-sub-row ${isFocused ? 'focused-highlight' : ''}" data-admin-sub-id="${esc(sub.id)}">
              <div class="jt-sub-thumb">
                <img src="${esc(resolveSubmissionThumb(sub))}" alt="${esc(sub.title)}" loading="lazy" onerror="this.onerror=null;this.src='${esc((window.__SJAHM_REL_PREFIX__ || '.') + '/images/youtube-channel-logo.jpg')}'" />
                <span class="jt-sub-kind-tag">${sub.video_format === 'reel' ? '📱 ریل' : '🎬 ویڈیو'}</span>
              </div>
              <div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                  <span class="jt-badge ${esc(sub.status)}">${esc(sub.status_label_ur)}</span>
                  <span style="font-size:0.82rem; font-weight:700; color:var(--yt-emerald);">
                    <i class="fas fa-user-graduate"></i> عالم: ${esc(sub.scholar_name)}
                  </span>
                  <span style="font-size:0.78rem; color:var(--yt-text-muted); font-family:monospace;">${esc(sub.tracking_code)} • نسخہ v${urNum(sub.current_version_number)}</span>
                </div>
                <h4 style="margin:0 0 4px 0; font-size:1.05rem;">${esc(sub.title)}</h4>
                <div style="font-size:0.82rem; color:var(--yt-text-sub);">
                  <span><i class="far fa-calendar-alt"></i> اپ لوڈ: ${formatIsoDateTimeUr(sub.created_at)}</span>
                  • <span>مقرر: ${esc(sub.speaker)}</span>
                  ${sub.youtube_url ? ` • <a href="${esc(sub.youtube_url)}" target="_blank" rel="noopener" style="color:var(--yt-emerald); font-weight:700;">یوٹیوب لنک (${esc(sub.youtube_privacy_status)})</a>` : ''}
                </div>
                ${sub.status === 'approved' && sub.publish_error ? `
                  <div class="jt-publish-error-callout">
                    <strong><i class="fas fa-exclamation-circle"></i> اشاعت کی رکاوٹ:</strong> ${esc(sub.publish_error)}
                  </div>
                ` : ''}
                ${sub.status === 'rejected' && sub.rejection_reason ? `
                  <div class="jt-rejection-callout">
                    <strong>استرداد کی وجہ:</strong> ${esc(sub.rejection_reason)}
                  </div>
                ` : ''}
              </div>
              <div style="display:flex; flex-direction:column; gap:7px; align-items:flex-end;">
                <button type="button" class="yt-create-btn" style="padding:7px 15px; font-size:0.85rem; background:linear-gradient(135deg,#0a5c36,#063720);" onclick="openAdminSubmissionDetail('${esc(sub.id)}')">
                  <i class="fas fa-search-plus"></i> معائنہ، ترمیم و فیصلہ
                </button>
                ${sub.status === 'approved' ? `
                  <button type="button" class="jt-pill-btn" style="background:#fef3c7; color:#92400e; border-color:#f59e0b;" onclick="retryAdminFailedPublish('${esc(sub.id)}')">
                    <i class="fas fa-redo-alt"></i> دوبارہ کوشش کریں
                  </button>
                ` : ''}
              </div>
            </div>
          `;
        }).join('');

    container.innerHTML = `
      ${buildAdminSectionHeaderTabs()}
      ${buildFiveTabsHtml(state.adminTab, data.tabCounts, 'switchAdminStatusTab')}

      <!-- Multi-Faceted Combinable Search & Filter Grid -->
      <div class="jt-filter-grid">
        <div class="jt-filter-field">
          <label>عالم کے نام یا عنوان سے تلاش (اعراب سمیت/بغیر)</label>
          <input type="text" id="jtAdmFilterQ" value="${esc(f.q)}" placeholder="مکمل یا جزوی تلاش..." onkeydown="if(event.key==='Enter'){event.preventDefault();applyAdminFiltersFromDom();}" />
        </div>
        <div class="jt-filter-field">
          <label>عالم کا نام</label>
          <input type="text" id="jtAdmFilterScholar" value="${esc(f.scholar)}" placeholder="مثلاً: شیخ عنایت اللہ..." onkeydown="if(event.key==='Enter'){event.preventDefault();applyAdminFiltersFromDom();}" />
        </div>
        <div class="jt-filter-field">
          <label>عنوان کا فلٹر</label>
          <input type="text" id="jtAdmFilterTitle" value="${esc(f.title)}" placeholder="عنوان کے الفاظ..." onkeydown="if(event.key==='Enter'){event.preventDefault();applyAdminFiltersFromDom();}" />
        </div>
        <div class="jt-filter-field">
          <label>مدت</label>
          <select id="jtAdmFilterPeriod" onchange="applyAdminFiltersFromDom()">
            <option value="" ${!f.period ? 'selected' : ''}>تمام ادوار</option>
            <option value="today" ${f.period === 'today' ? 'selected' : ''}>آج</option>
            <option value="7d" ${f.period === '7d' ? 'selected' : ''}>گذشتہ ۷ دن</option>
            <option value="30d" ${f.period === '30d' ? 'selected' : ''}>گذشتہ ۳۰ دن</option>
            <option value="90d" ${f.period === '90d' ? 'selected' : ''}>گذشتہ ۹۰ دن</option>
          </select>
        </div>
        <div class="jt-filter-field">
          <label>تاریخ از</label>
          <input type="date" id="jtAdmFilterDateFrom" value="${esc(f.date_from)}" onchange="applyAdminFiltersFromDom()" />
        </div>
        <div class="jt-filter-field">
          <label>تاریخ تا</label>
          <input type="date" id="jtAdmFilterDateTo" value="${esc(f.date_to)}" onchange="applyAdminFiltersFromDom()" />
        </div>
        <div class="jt-filter-field">
          <label>موجودہ حیثیت</label>
          <select id="jtAdmFilterStatus" onchange="applyAdminFiltersFromDom()">
            <option value="" ${!f.status ? 'selected' : ''}>ٹیب کے مطابق</option>
            <option value="under_review" ${f.status === 'under_review' ? 'selected' : ''}>زیرِ جائزہ</option>
            <option value="approved" ${f.status === 'approved' ? 'selected' : ''}>منظور شدہ</option>
            <option value="rejected" ${f.status === 'rejected' ? 'selected' : ''}>مسترد شدہ</option>
            <option value="published" ${f.status === 'published' ? 'selected' : ''}>شائع شدہ</option>
          </select>
        </div>
        <div class="jt-filter-field">
          <label>قسم</label>
          <select id="jtAdmFilterFormat" onchange="applyAdminFiltersFromDom()">
            <option value="" ${!f.video_format ? 'selected' : ''}>ویڈیو اور ریل دونوں</option>
            <option value="video" ${f.video_format === 'video' ? 'selected' : ''}>صرف ویڈیو</option>
            <option value="reel" ${f.video_format === 'reel' ? 'selected' : ''}>صرف ریل</option>
          </select>
        </div>
        <div style="display:flex; gap:7px; flex-wrap:wrap;">
          <button type="button" id="jtAdmApplyFiltersBtn" class="yt-create-btn" style="padding:7px 14px; font-size:0.85rem;" onclick="applyAdminFiltersFromDom()">
            <i class="fas fa-filter"></i> فلٹر چلائیں
          </button>
          <button type="button" id="jtAdmClearFiltersBtn" class="jt-pill-btn" onclick="resetAllAdminFilters()">
            <i class="fas fa-eraser"></i> تمام فلٹر ہٹائیں
          </button>
        </div>
      </div>

      <div id="jtAdminInspectionDrawer"></div>
      <div>${rowsHtml}</div>

      <div class="jt-pagination-bar">
        <span style="font-size:0.85rem; color:var(--yt-text-sub);">صفحہ ${urNum(pg.page)} از ${urNum(pg.totalPages)} (مجموعی نتائج: ${urNum(pg.totalItems)})</span>
        <div style="display:flex; gap:8px;">
          <button type="button" class="jt-pill-btn" ${pg.page <= 1 ? 'disabled' : ''} onclick="changeAdminPage(${pg.page - 1})">پچھلا صفحہ</button>
          <button type="button" class="jt-pill-btn" ${pg.page >= pg.totalPages ? 'disabled' : ''} onclick="changeAdminPage(${pg.page + 1})">اگلا صفحہ</button>
        </div>
      </div>
    `;

    if (state.adminSelectedDetail && state.adminSelectedDetail.submission) {
      renderAdminInspectionDrawer(state.adminSelectedDetail);
    }
  }

  window.openAdminSubmissionDetail = async function (subId) {
    const res = await apiFetchJson(`/api/jamiat-tube/submissions/${encodeURIComponent(subId)}`);
    if (!res.ok || !res.data.submission) {
      toast(res.data.message || 'تفصیل لوڈ نہیں ہو سکی');
      return;
    }
    state.adminSelectedDetail = res.data;
    renderAdminInspectionDrawer(res.data);
  };

  window.closeAdminSubmissionDetail = function () {
    state.adminSelectedDetail = null;
    const d = document.getElementById('jtAdminInspectionDrawer');
    if (d) d.innerHTML = '';
  };

  function renderAdminInspectionDrawer(detail) {
    const drawer = document.getElementById('jtAdminInspectionDrawer');
    if (!drawer || !detail || !detail.submission) return;
    const sub = detail.submission;
    const versions = Array.isArray(detail.versions) ? detail.versions : [];
    const logs = Array.isArray(detail.auditLogs) ? detail.auditLogs : [];
    const c = core();
    const playlists = (c && c.getPlaylists) ? c.getPlaylists() : [];

    const plOpts = [
      `<option value="">— کوئی مخصوص سیریز نہیں —</option>`,
      ...playlists.map(p => `<option value="${esc(p.id)}" ${sub.target_playlist_id === p.id ? 'selected' : ''}>${esc(p.title)}</option>`)
    ].join('');

    drawer.innerHTML = `
      <div style="background:var(--yt-surface); border:2px solid #0a5c36; border-radius:18px; padding:18px; margin-bottom:18px; box-shadow:0 16px 40px rgba(10,92,54,0.14);">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px; border-bottom:1px solid var(--yt-border); padding-bottom:12px; margin-bottom:14px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="jt-badge ${esc(sub.status)}">${esc(sub.status_label_ur)}</span>
              <strong>کوڈ: ${esc(sub.tracking_code)}</strong>
              <span>• موجودہ نسخہ: v${urNum(sub.current_version_number)}</span>
              <span>• قسم: ${sub.video_format === 'reel' ? '📱 ریل' : '🎬 ویڈیو'}</span>
            </div>
            <div style="font-size:0.9rem; margin-top:5px;">
              <strong>عالم کا نام:</strong> ${esc(sub.scholar_name)} •
              <strong>تاریخ و وقت:</strong> ${formatIsoDateTimeUr(sub.created_at)}
              ${sub.youtube_url ? ` • <strong>یوٹیوب لنک:</strong> <a href="${esc(sub.youtube_url)}" target="_blank" rel="noopener" dir="ltr">${esc(sub.youtube_url)}</a> (${esc(sub.youtube_privacy_status)})` : ' • <span>یوٹیوب لنک: منظوری/اپ لوڈ کے بعد منسلک ہو گا</span>'}
            </div>
          </div>
          <button type="button" class="jt-pill-btn" onclick="closeAdminSubmissionDetail()">
            <i class="fas fa-times"></i> معائنہ بند کریں
          </button>
        </div>

        <!-- Private Video Player & Full Description -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:16px; margin-bottom:14px;">
          <div>
            <div style="font-weight:700; margin-bottom:6px;"><i class="fas fa-lock" style="color:var(--yt-emerald);"></i> نجی ویڈیو پیش منظر (نسخہ v${urNum(sub.current_version_number)})</div>
            <div id="jtAdmPrivateVideoBox" style="background:#000; border-radius:12px; overflow:hidden; min-height:190px; display:flex; align-items:center; justify-content:center; color:#fff;">
              نجی ویڈیو لوڈ ہو رہی ہے...
            </div>
          </div>
          <div>
            <div style="font-weight:700; margin-bottom:6px;">مکمل تفصیل</div>
            <div style="padding:10px 13px; background:var(--yt-surface-2); border-radius:11px; font-size:0.9rem; line-height:1.75; min-height:90px; white-space:pre-wrap;">${esc(sub.description || '—')}</div>
            ${sub.status === 'approved' && sub.publish_error ? `
              <div class="jt-publish-error-callout" style="margin-top:10px;">
                <strong>اشاعت میں رکاوٹ کی وجہ:</strong> ${esc(sub.publish_error)}
                <div style="margin-top:8px;">
                  <button type="button" class="yt-create-btn" style="padding:6px 15px; font-size:0.85rem;" onclick="retryAdminFailedPublish('${esc(sub.id)}')">
                    <i class="fas fa-redo-alt"></i> دوبارہ کوشش کریں
                  </button>
                </div>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- Pre-Approval Metadata Editing (Saving does NOT publish!) -->
        <div style="background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:14px; padding:14px; margin-bottom:14px;">
          <div style="font-weight:700; color:var(--yt-emerald); margin-bottom:10px;">
            <i class="fas fa-pen"></i> منظوری سے قبل معلومات میں ترمیم، محفوظ کرنا اور حتمی پیش منظر (صرف ترمیم سے اشاعت نہیں ہو گی)
          </div>
          <div class="yt-form-grid">
            <div class="yt-form-group">
              <label>عنوان</label>
              <input type="text" id="jtAdmEditTitle" class="yt-input" value="${esc(sub.title)}" />
            </div>
            <div class="yt-form-group">
              <label>مقرر / خطیب</label>
              <input type="text" id="jtAdmEditSpeaker" class="yt-input" value="${esc(sub.speaker)}" list="studioOfficialScholarsList" />
            </div>
          </div>
          <div class="yt-form-grid">
            <div class="yt-form-group">
              <label>علمی شعبہ و موضوع</label>
              <input type="text" id="jtAdmEditCategory" class="yt-input" value="${esc(sub.category)}" />
            </div>
            <div class="yt-form-group">
              <label>ٹیگز (کامہ سے الگ کریں)</label>
              <input type="text" id="jtAdmEditTags" class="yt-input" value="${esc(sub.tags || '')}" placeholder="توحید، خطبہ جمعہ، صوبائی جمعیت..." />
            </div>
          </div>
          <div class="yt-form-grid">
            <div class="yt-form-group">
              <label>سیریز / پلے لسٹ</label>
              <select id="jtAdmEditPlaylist" class="yt-select">${plOpts}</select>
            </div>
            <div class="yt-form-group">
              <label>سرکاری چینل یوٹیوب لنک (نجی اپ لوڈ کے بعد یا تصدیق شدہ لنک)</label>
              <input type="text" id="jtAdmEditYoutubeUrl" class="yt-input" dir="ltr" value="${esc(sub.youtube_url || '')}" placeholder="https://www.youtube.com/watch?v=... (@SubaiJamiatAhleHadeesMumbai)" />
            </div>
          </div>
          <div class="yt-form-grid">
            <div class="yt-form-group">
              <label>نیا تھمب نیل اپ لوڈ کریں (اختیاری)</label>
              <input type="file" id="jtAdmEditThumbFile" accept="image/jpeg,image/png,image/webp" class="yt-input" />
            </div>
            <div class="yt-form-group">
              <label>بمقام / دورانیہ</label>
              <div style="display:flex; gap:8px;">
                <input type="text" id="jtAdmEditLocation" class="yt-input" value="${esc(sub.location || '')}" placeholder="بمقام" />
                <input type="text" id="jtAdmEditDuration" class="yt-input" dir="ltr" style="max-width:110px;" value="${esc(sub.duration || '')}" placeholder="42:15" />
              </div>
            </div>
          </div>
          <div class="yt-form-group">
            <label>تفصیل</label>
            <textarea id="jtAdmEditDesc" rows="2" class="yt-textarea">${esc(sub.description || '')}</textarea>
          </div>
          <div style="display:flex; gap:9px; flex-wrap:wrap; margin-top:8px;">
            <button type="button" id="jtAdmSaveMetaBtn" class="jt-pill-btn" style="background:var(--yt-emerald); color:#fff; border-color:var(--yt-emerald);" onclick="saveAdminMetadataEdits('${esc(sub.id)}')">
              <i class="fas fa-save"></i> تبدیلیاں محفوظ کریں (بغیر اشاعت)
            </button>
            <button type="button" id="jtAdmFinalPreviewBtn" class="jt-pill-btn" onclick="renderAdminFinalPreviewCard()">
              <i class="fas fa-eye"></i> حتمی پیش منظر دیکھیں
            </button>
          </div>
          <div id="jtAdmFinalPreviewArea" style="display:none; margin-top:12px;"></div>
        </div>

        <!-- Salafi Tube 4-Point Manhaj & Sharia Compliance Audit Mount -->
        <div id="jtAdmManhajChecklistMount" style="margin-bottom:14px;"></div>

        <!-- Decision Controls (Strictly active ONLY for under_review version!) -->
        ${sub.status === 'under_review' ? `
          <div style="background:rgba(10,92,54,0.06); border:1.5px solid rgba(10,92,54,0.3); border-radius:14px; padding:14px; margin-bottom:14px;">
            <div style="font-weight:700; margin-bottom:8px;">
              <i class="fas fa-gavel" style="color:var(--yt-emerald);"></i> حتمی فیصلہ (صرف زیرِ جائزہ نسخہ v${urNum(sub.current_version_number)} پر لاگو ہو گا)
            </div>
            <div class="yt-form-group">
              <label>مسترد کرنے کی صورت میں واضح وجہ درج کریں (لازمی — خالی متن قبول نہیں ہو گا)</label>
              <textarea id="jtAdmRejectReasonInput" rows="2" class="yt-textarea" placeholder="عالمِ دین کی رہنمائی کے لیے اصلاح طلب امور واضح طور پر تحریر کریں..."></textarea>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-top:10px;">
              <button type="button" id="jtAdmRejectBtn" class="jt-pill-btn" style="background:#fee2e2; color:#991b1b; border-color:#fca5a5; padding:8px 18px;" onclick="adminModerateSubmission('${esc(sub.id)}', 'reject')">
                <i class="fas fa-undo"></i> مسترد برائے اصلاح (عالم کو وجہ بھیجیں)
              </button>
              <button type="button" id="jtAdmApprovePublishBtn" class="yt-create-btn" style="padding:9px 22px; background:linear-gradient(135deg,#0a5c36,#063720);" onclick="adminModerateSubmission('${esc(sub.id)}', 'approve')">
                <i class="fas fa-check-double"></i> منظور کریں اور سرکاری چینل و گیلری پر عام (Public) شائع کریں
              </button>
            </div>
          </div>
        ` : ''}

        <!-- Versions & Immutable Audit Trail -->
        <details style="font-size:0.84rem; margin-top:8px;">
          <summary style="cursor:pointer; font-weight:700; color:var(--yt-emerald);">
            <i class="fas fa-history"></i> تمام نسخوں (${urNum(versions.length)}) اور آڈٹ ریکارڈ (${urNum(logs.length)}) کی مکمل تفصیل دیکھیں
          </summary>
          <div style="margin-top:10px; display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:12px;">
            <div>
              <strong>نسخہ جات (Versions):</strong>
              ${versions.map(v => `
                <div style="padding:7px 10px; border:1px solid var(--yt-border); border-radius:8px; margin-top:6px;">
                  نسخہ <strong>v${urNum(v.version_number)}</strong> • رازداری: <strong>${esc(v.youtube_privacy_status)}</strong> (${v.is_public ? 'عام' : 'نجی'})
                  ${v.youtube_id ? ` • YT: <span dir="ltr">${esc(v.youtube_id)}</span>` : ''}
                  <div style="color:var(--yt-text-muted); font-size:0.78rem;">${esc(v.notes)} • ${formatIsoDateTimeUr(v.created_at)}</div>
                </div>
              `).join('')}
            </div>
            <div>
              <strong>مکمل آڈٹ لاگ (ذمہ دار، وقت، تبدیلی، وجہ):</strong>
              ${logs.map(l => `
                <div style="padding:7px 10px; border:1px solid var(--yt-border); border-radius:8px; margin-top:6px;">
                  <strong>${esc(l.action)}</strong> (v${urNum(l.version_number)}) — ${esc(l.actor_name)}
                  <div>${esc(l.old_status || '—')} ← <strong>${esc(l.new_status || '—')}</strong></div>
                  ${l.reason ? `<div style="color:#991b1b;">وجہ: ${esc(l.reason)}</div>` : ''}
                  <div style="color:var(--yt-text-muted); font-size:0.76rem;">${formatIsoDateTimeUr(l.created_at)}</div>
                </div>
              `).join('')}
            </div>
          </div>
        </details>
      </div>
    `;

    const vStage = document.getElementById('jtAdmPrivateVideoBox');
    if (vStage) {
      mountPrivateStreamIntoElement(vStage, sub);
    }
    if (window.mountAdminManhajChecklist) {
      window.mountAdminManhajChecklist(sub.id);
    }
  }

  window.saveAdminMetadataEdits = async function (subId) {
    let thumbUploadId = '';
    const thumbFile = ((document.getElementById('jtAdmEditThumbFile') || {}).files || [])[0] || null;
    try {
      if (thumbFile) {
        thumbUploadId = await uploadFileResumable(thumbFile, 'thumbnail');
      }
      const plSel = document.getElementById('jtAdmEditPlaylist');
      const plId = plSel ? plSel.value : '';
      const plTitle = (plSel && plId && plSel.selectedIndex >= 0) ? plSel.options[plSel.selectedIndex].text : '';

      const res = await apiFetchJson(`/api/jamiat-tube/admin/submissions/${encodeURIComponent(subId)}/metadata`, {
        method: 'PATCH',
        body: {
          title: (document.getElementById('jtAdmEditTitle') || {}).value,
          speaker: (document.getElementById('jtAdmEditSpeaker') || {}).value,
          category: (document.getElementById('jtAdmEditCategory') || {}).value,
          tags: (document.getElementById('jtAdmEditTags') || {}).value,
          target_playlist_id: plId,
          target_playlist_title: plTitle,
          official_youtube_url: (document.getElementById('jtAdmEditYoutubeUrl') || {}).value,
          location: (document.getElementById('jtAdmEditLocation') || {}).value,
          duration: (document.getElementById('jtAdmEditDuration') || {}).value,
          description: (document.getElementById('jtAdmEditDesc') || {}).value,
          thumbnail_upload_id: thumbUploadId || undefined
        }
      });

      if (!res.ok) {
        toast(`⚠️ ${res.data.message || 'تبدیلیاں محفوظ نہ ہو سکیں'}`);
        return;
      }
      toast(res.data.message || 'تبدیلیاں محفوظ ہو گئیں (بغیر اشاعت)');
      await window.openAdminSubmissionDetail(subId);
      await window.refreshAdminPendingQueue(false);
    } catch (err) {
      toast(`⚠️ ${(err && err.message) || 'تبدیلیاں محفوظ کرنے میں خرابی'}`);
    }
  };

  window.renderAdminFinalPreviewCard = function () {
    const area = document.getElementById('jtAdmFinalPreviewArea');
    if (!area || !state.adminSelectedDetail) return;
    const sub = state.adminSelectedDetail.submission;
    const title = ((document.getElementById('jtAdmEditTitle') || {}).value || sub.title).trim();
    const speaker = ((document.getElementById('jtAdmEditSpeaker') || {}).value || sub.speaker).trim();
    const desc = ((document.getElementById('jtAdmEditDesc') || {}).value || sub.description).trim();
    const dur = ((document.getElementById('jtAdmEditDuration') || {}).value || sub.duration).trim();
    const tags = ((document.getElementById('jtAdmEditTags') || {}).value || sub.tags).trim();

    area.style.display = 'block';
    area.innerHTML = `
      <div style="padding:13px 16px; background:var(--yt-surface); border:1.5px dashed #c9a84c; border-radius:13px;">
        <div style="font-size:0.8rem; font-weight:700; color:#92400e; margin-bottom:6px;">
          👁️ حتمی عوامی پیش منظر (منظوری کے بعد گیلری میں اس طرح نظر آئے گا — ابھی شائع نہیں ہوا):
        </div>
        <div style="display:flex; gap:14px; align-items:center; flex-wrap:wrap;">
          <img src="${esc(resolveSubmissionThumb(sub))}" alt="${esc(title)}" style="width:150px; aspect-ratio:16/9; object-fit:cover; border-radius:10px;" />
          <div style="flex:1;">
            <h4 style="margin:0 0 4px 0;">${esc(title)} <span class="jt-badge published" style="font-size:0.72rem;">${urNum(dur)}</span></h4>
            <div style="color:var(--yt-emerald); font-weight:700; font-size:0.9rem;">🎙️ ${esc(speaker)}</div>
            <div style="font-size:0.84rem; color:var(--yt-text-sub); margin-top:4px;">${esc(desc)}</div>
            ${tags ? `<div style="font-size:0.78rem; color:var(--yt-text-muted); margin-top:4px;">ٹیگز: ${esc(tags)}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  };

  window.adminModerateSubmission = async function (subId, action, extraOptions) {
    if (!state.user || state.user.role !== 'media_admin') {
      toast('⚠️ صرف مجاز میڈیا ایڈمن فیصلہ صادر کر سکتا ہے');
      return;
    }

    const detailSub = state.adminSelectedDetail && state.adminSelectedDetail.submission && state.adminSelectedDetail.submission.id === subId
      ? state.adminSelectedDetail.submission
      : null;

    if (action === 'reject') {
      const reasonEl = document.getElementById('jtAdmRejectReasonInput');
      const reason = (reasonEl ? reasonEl.value : (extraOptions && extraOptions.reason) || '').trim();
      if (!reason) {
        toast('⚠️ مسترد کرنے کے لیے واضح وجہ لکھنا لازمی ہے؛ خالی متن قبول نہیں ہو سکتا');
        if (reasonEl) reasonEl.focus();
        return;
      }

      const res = await apiFetchJson(`/api/jamiat-tube/admin/submissions/${encodeURIComponent(subId)}/decision`, {
        method: 'POST',
        body: {
          action: 'reject',
          reason,
          expected_version_number: detailSub ? detailSub.current_version_number : undefined
        }
      });
      if (!res.ok) {
        toast(`⚠️ ${res.data.message || 'استرداد محفوظ نہ ہو سکا'}`);
        return;
      }
      toast(res.data.message || 'درخواست اصلاح کے لیے «مسترد شدہ» میں منتقل کر دی گئی');
      state.adminSelectedDetail = null;
      await window.refreshAdminPendingQueue(false);
      await refreshNotificationsSilent();
      return;
    }

    // Save any pending metadata edits first if drawer is open for this submission
    const ytInput = document.getElementById('jtAdmEditYoutubeUrl');
    const officialYoutubeUrl = ytInput ? ytInput.value.trim() : '';
    if (detailSub) {
      await window.saveAdminMetadataEdits(subId);
    }

    const res = await apiFetchJson(`/api/jamiat-tube/admin/submissions/${encodeURIComponent(subId)}/decision`, {
      method: 'POST',
      body: {
        action: 'approve',
        expected_version_number: detailSub ? detailSub.current_version_number : undefined,
        official_youtube_url: officialYoutubeUrl || undefined,
        simulate_publish_failure: Boolean(extraOptions && extraOptions.simulatePublishFailure)
      }
    });

    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'منظوری میں خرابی پیش آئی'}`);
      return;
    }

    toast(res.data.message || 'فیصلہ محفوظ کر لیا گیا');
    await syncPublishedItemsFromServer();
    if (res.data.status === 'approved') {
      // Failed publish or awaiting YouTube confirmation -> switch to "منظور شدہ" tab so admin sees error + Retry!
      state.adminTab = 'approved';
      await window.openAdminSubmissionDetail(subId);
    } else {
      state.adminSelectedDetail = null;
    }
    await window.refreshAdminPendingQueue(false);
    await refreshNotificationsSilent();
  };

  window.retryAdminFailedPublish = async function (subId) {
    const ytInput = document.getElementById('jtAdmEditYoutubeUrl');
    const officialYoutubeUrl = ytInput ? ytInput.value.trim() : '';
    const res = await apiFetchJson(`/api/jamiat-tube/admin/submissions/${encodeURIComponent(subId)}/retry-publish`, {
      method: 'POST',
      body: {
        official_youtube_url: officialYoutubeUrl || undefined
      }
    });
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'دوبارہ اشاعت کامیاب نہ ہو سکی'}`);
      return;
    }
    toast(res.data.message || 'اشاعت کی دوبارہ کوشش مکمل ہوئی');
    await syncPublishedItemsFromServer();
    if (res.data.status === 'published') {
      state.adminSelectedDetail = null;
      state.adminTab = 'published';
    } else {
      await window.openAdminSubmissionDetail(subId);
    }
    await window.refreshAdminPendingQueue(false);
    await refreshNotificationsSilent();
  };

  window.runAdminYoutubeAvailabilitySweep = async function (simulatedIds) {
    const res = await apiFetchJson('/api/jamiat-tube/admin/youtube-sweep', {
      method: 'POST',
      body: Array.isArray(simulatedIds) ? { simulate_unavailable_youtube_ids: simulatedIds } : {}
    });
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'یوٹیوب جانچ میں خرابی'}`);
      return res;
    }
    if (res.data.removedCount > 0) {
      const c = core();
      const removedYtIds = (res.data.removedItems || []).map(x => x.youtubeId).filter(Boolean);
      if (c && c.removeUnavailableYoutubeIds) {
        c.removeUnavailableYoutubeIds(removedYtIds);
      }
      await syncPublishedItemsFromServer();
      await refreshNotificationsSilent();
      await window.refreshAdminPendingQueue(false);
      toast(`⚠️ ${urNum(res.data.removedCount)} نجی/حذف شدہ ویڈیوز عوامی فہرست سے ہٹا دی گئیں`);
    } else {
      toast('✓ تمام شائع شدہ ویڈیوز یوٹیوب پر عام (Public) اور فعال ہیں');
    }
    return res;
  };

  // Studio Sub-Sections: Comments Moderation, Issue Reports, Grounded Summaries, Statistics
  async function loadAndRenderAdminStudioOverview() {
    const container = document.getElementById('adminPendingQueueContainer');
    if (!container) return;
    const res = await apiFetchJson('/api/jamiat-tube/admin/studio-overview');
    if (!res.ok) {
      container.innerHTML = `${buildAdminSectionHeaderTabs()}<div style="padding:20px; color:#dc2626;">اسٹوڈیو معلومات لوڈ نہیں ہو سکیں۔</div>`;
      return;
    }
    state.adminOverview = res.data;
    const ov = res.data;

    if (state.adminSection === 'comments') {
      const list = ov.pendingComments || [];
      container.innerHTML = `
        ${buildAdminSectionHeaderTabs()}
        <h4 style="margin:0 0 10px 0;">زیرِ نگرانی تبصرے (${urNum(list.length)})</h4>
        ${list.length === 0 ? '<div style="padding:28px; text-align:center; background:var(--yt-surface-2); border-radius:14px;">اس وقت کوئی نیا تبصرہ منظوری کا منتظر نہیں ہے۔</div>' : list.map(cm => `
          <div style="padding:12px 15px; border:1px solid var(--yt-border); border-radius:12px; margin-bottom:9px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
            <div>
              <strong>${esc(cm.authorName)}</strong> <span style="font-size:0.8rem; color:var(--yt-text-muted);">(${esc(cm.videoId)} • مقام ${formatMmSs(cm.timestampSec, true)})</span>
              <div style="margin-top:4px;">${esc(cm.body)}</div>
            </div>
            <div style="display:flex; gap:7px;">
              <button type="button" class="jt-pill-btn" style="background:#dcfce7; color:#166534;" onclick="moderateViewerComment(${cm.id}, 'approve')">منظور و شائع کریں</button>
              <button type="button" class="jt-pill-btn" style="background:#fee2e2; color:#991b1b;" onclick="moderateViewerComment(${cm.id}, 'reject')">رد کریں</button>
            </div>
          </div>
        `).join('')}
      `;
      return;
    }

    if (state.adminSection === 'reports') {
      const list = ov.openReports || [];
      container.innerHTML = `
        ${buildAdminSectionHeaderTabs()}
        <h4 style="margin:0 0 10px 0;">ناظرین کی موصولہ رپورٹس (${urNum(list.length)})</h4>
        ${list.length === 0 ? '<div style="padding:28px; text-align:center; background:var(--yt-surface-2); border-radius:14px;">کوئی غیر حل شدہ رپورٹ موجود نہیں۔</div>' : list.map(rp => `
          <div style="padding:12px 15px; border:1px solid var(--yt-border); border-radius:12px; margin-bottom:9px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
            <div>
              <span class="jt-badge rejected">${esc(rp.issueType)}</span>
              <strong>ویڈیو: ${esc(rp.videoId)}</strong> • رپورٹ کنندہ: ${esc(rp.reporterName)}
              <div style="margin-top:4px;">${esc(rp.details)}</div>
            </div>
            <button type="button" class="jt-pill-btn" style="background:#dcfce7; color:#166534;" onclick="resolveViewerReport(${rp.id})">حل شدہ نشان زد کریں</button>
          </div>
        `).join('')}
      `;
      return;
    }

    if (state.adminSection === 'summaries') {
      const list = ov.scholarlySummaries || [];
      const curPlaying = (core() && core().getCurrentPlayingItem && core().getCurrentPlayingItem()) || null;
      container.innerHTML = `
        ${buildAdminSectionHeaderTabs()}
        <div style="padding:14px; background:var(--yt-surface-2); border-radius:14px; margin-bottom:14px;">
          <div style="font-weight:700; color:var(--yt-emerald); margin-bottom:6px;">
            <i class="fas fa-book-open"></i> اصل درس کے حوالے سے علمی خلاصہ و سوال و جواب تیار کریں (اشاعت صرف انسانی مراجعے کے بعد)
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input type="text" id="jtSumVideoId" class="yt-input" style="max-width:190px;" placeholder="ویڈیو ID" value="${esc(curPlaying ? curPlaying.id : 'vid-1790803477087-ozfwk')}" />
            <input type="text" id="jtSumYoutubeId" class="yt-input" style="max-width:150px;" dir="ltr" placeholder="YouTube ID" value="${esc(curPlaying && curPlaying.youtubeId ? curPlaying.youtubeId : '2I2xEnCUs2o')}" />
            <input type="text" id="jtSumTitle" class="yt-input" style="flex:1; min-width:200px;" placeholder="درس کا عنوان" value="${esc(curPlaying ? curPlaying.title : 'شرح کتاب التوحید')}" />
            <input type="text" id="jtSumSpeaker" class="yt-input" style="max-width:240px;" placeholder="شیخ کا نام" value="${esc(curPlaying ? curPlaying.speaker : 'فضیلۃ الشیخ عنایت اللہ مدنی حفظہ اللہ')}" />
            <button type="button" class="yt-create-btn" style="padding:7px 15px; font-size:0.85rem;" onclick="generateAdminSummaryDraft()">
              <i class="fas fa-magic"></i> مسودہ مع حوالہ تیار کریں
            </button>
          </div>
        </div>
        ${list.length === 0 ? '<div style="padding:24px; text-align:center; color:var(--yt-text-muted);">ابھی کوئی علمی خلاصہ مسودہ یا شائع شدہ موجود نہیں۔</div>' : list.map(sm => `
          <div style="padding:14px; border:1.5px solid var(--yt-border); border-radius:14px; margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
              <strong>${esc(sm.videoTitle)} (${esc(sm.videoId)})</strong>
              <span class="jt-badge ${sm.status === 'published' ? 'published' : 'under_review'}">
                ${sm.status === 'published' ? '✓ انسانی مراجعے کے بعد شائع شدہ' : '⏳ مسودہ — انسانی مراجعہ باقی (عوام سے مخفی)'}
              </span>
            </div>
            <textarea id="jtRevSumText_${esc(sm.videoId)}" rows="3" class="yt-textarea" style="margin-bottom:8px;">${esc(sm.summaryUr)}</textarea>
            <div style="font-size:0.82rem; color:var(--yt-text-sub); margin-bottom:8px;">
              <strong>اصل درس کے مستند حوالہ جات:</strong>
              ${(sm.citations || []).map(c => `<span class="jt-badge approved" style="margin:2px;">[${esc(c.timestamp)}] ${esc(c.reference || '')}</span>`).join(' ')}
            </div>
            <button type="button" class="yt-create-btn" style="padding:7px 16px; font-size:0.85rem;" onclick="publishHumanReviewedSummary('${esc(sm.videoId)}')">
              <i class="fas fa-user-check"></i> انسانی مراجعے کی تصدیق اور شائع کریں
            </button>
          </div>
        `).join('')}
      `;
      return;
    }

    // Statistics section
    const sc = ov.submissionCounts || {};
    const c = core();
    const allItems = (c && c.getAllItems) ? c.getAllItems() : [];
    const totalYtViews = allItems.reduce((acc, v) => acc + Number(v.youtubeViews || v.viewsCount || 0), 0);
    container.innerHTML = `
      ${buildAdminSectionHeaderTabs()}
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:12px;">
        <div style="padding:16px; border-radius:14px; background:var(--yt-surface-2); border:1px solid var(--yt-border);">
          <div style="font-size:0.84rem; color:var(--yt-text-sub);">سرکاری چینل تصدیق شدہ ویڈیوز</div>
          <div style="font-size:1.6rem; font-weight:800; color:var(--yt-emerald);">${urNum(ov.catalogUniqueYoutubeVideos || allItems.length)}</div>
        </div>
        <div style="padding:16px; border-radius:14px; background:var(--yt-surface-2); border:1px solid var(--yt-border);">
          <div style="font-size:0.84rem; color:var(--yt-text-sub);">یوٹیوب مجموعی مشاہدات</div>
          <div style="font-size:1.6rem; font-weight:800; color:#d97706;">${urNum(totalYtViews.toLocaleString('en-US'))}</div>
        </div>
        <div style="padding:16px; border-radius:14px; background:var(--yt-surface-2); border:1px solid var(--yt-border);">
          <div style="font-size:0.84rem; color:var(--yt-text-sub);">اسٹوڈیو درخواستیں (تمام / شائع شدہ)</div>
          <div style="font-size:1.6rem; font-weight:800;">${urNum(sc.all || 0)} / ${urNum(sc.published || 0)}</div>
        </div>
        <div style="padding:16px; border-radius:14px; background:var(--yt-surface-2); border:1px solid var(--yt-border);">
          <div style="font-size:0.84rem; color:var(--yt-text-sub);">زیرِ جائزہ / منظور شدہ / مسترد</div>
          <div style="font-size:1.45rem; font-weight:800;">${urNum(sc.under_review || 0)} / ${urNum(sc.approved || 0)} / ${urNum(sc.rejected || 0)}</div>
        </div>
      </div>
    `;
  }

  window.moderateViewerComment = async function (id, action) {
    const res = await apiFetchJson(`/api/jamiat-tube/admin/comments/${id}/moderate`, {
      method: 'POST',
      body: { action }
    });
    if (res.ok) {
      toast(action === 'approve' ? '✓ تبصرہ منظور کر کے شائع کر دیا گیا' : 'تبصرہ مسترد کر دیا گیا');
      await loadAndRenderAdminStudioOverview();
      if (state.activeVideoId) loadPublicVideoExtras(state.activeVideoId);
    }
  };

  window.resolveViewerReport = async function (id) {
    const res = await apiFetchJson(`/api/jamiat-tube/admin/reports/${id}/resolve`, { method: 'POST' });
    if (res.ok) {
      toast('✓ رپورٹ حل شدہ نشان زد کر دی گئی');
      await loadAndRenderAdminStudioOverview();
    }
  };

  window.generateAdminSummaryDraft = async function () {
    const video_id = ((document.getElementById('jtSumVideoId') || {}).value || '').trim();
    const youtube_id = ((document.getElementById('jtSumYoutubeId') || {}).value || '').trim();
    const video_title = ((document.getElementById('jtSumTitle') || {}).value || '').trim();
    const speaker = ((document.getElementById('jtSumSpeaker') || {}).value || '').trim();
    if (!video_id || !video_title) {
      toast('⚠️ ویڈیو شناخت اور عنوان درج کریں');
      return;
    }
    const res = await apiFetchJson('/api/jamiat-tube/admin/summaries/generate', {
      method: 'POST',
      body: { video_id, youtube_id, video_title, speaker }
    });
    if (res.ok) {
      toast(res.data.message || 'مسودہ تیار ہو گیا');
      await loadAndRenderAdminStudioOverview();
    }
  };

  window.publishHumanReviewedSummary = async function (videoId) {
    const txtEl = document.getElementById(`jtRevSumText_${videoId}`);
    const summary_ur = (txtEl ? txtEl.value : '').trim();
    const res = await apiFetchJson(`/api/jamiat-tube/admin/summaries/${encodeURIComponent(videoId)}/publish`, {
      method: 'POST',
      body: { summary_ur }
    });
    if (res.ok) {
      toast('✓ علمی خلاصہ انسانی مراجعے کی تصدیق کے بعد شائع ہو گیا');
      await loadAndRenderAdminStudioOverview();
      if (state.activeVideoId === videoId) loadPublicVideoExtras(videoId);
    }
  };

  function startPanelAutoRefresh() {
    if (state.autoRefreshTimer) clearInterval(state.autoRefreshTimer);
    state.autoRefreshTimer = setInterval(async () => {
      if (!state.user) return;
      await refreshNotificationsSilent();
      const schModal = document.getElementById('jtScholarVideosModal');
      if (schModal && schModal.classList.contains('open')) {
        await loadAndRenderScholarPanel();
      }
      const admModal = document.getElementById('ytAdminModerationModal');
      if (admModal && admModal.classList.contains('open') && state.adminSection === 'submissions' && !state.adminSelectedDetail) {
        await window.refreshAdminPendingQueue(false);
      }
    }, 15000);
  }

  function stopPanelAutoRefreshIfClosed() {
    const schOpen = (document.getElementById('jtScholarVideosModal') || {}).classList?.contains('open');
    const admOpen = (document.getElementById('ytAdminModerationModal') || {}).classList?.contains('open');
    if (!schOpen && !admOpen && state.autoRefreshTimer) {
      clearInterval(state.autoRefreshTimer);
      state.autoRefreshTimer = null;
    }
  }

  // ==========================================================================
  // 6. WATCH THEATER STUDY WORKSPACE: DUAL-MODE YOUTUBE/DRIVE-AUDIO SYNC,
  //    PRE-WARM, QUALITY, A-B LOOP, RESUME, SUBTITLES & LEFT-RAIL TRANSCRIPT
  // ==========================================================================

  const _prewarmedDriveYoutubeIds = new Set();
  let _ytHandshakeTimer = null;
  let _ytLastDeliveryAtMs = 0;
  let _ytBaseCurSec = 0;
  let _ytBasePerfMs = 0;
  let _ytDurationSec = 0;
  let _ytPlayerState = -1;
  let _ytPlaybackRate = 1;
  let _ytInterpTimer = null;
  let _shortCurSec = 0;
  let _progScrollClearTimer = null;

  function extractCleanYoutubeIdFromItem(itemOrId) {
    if (!itemOrId) return '';
    if (typeof itemOrId === 'string') {
      const s = itemOrId.replace(/^yt-auto-(?:vid|reel)-/, '').trim();
      return /^[A-Za-z0-9_-]{11}$/.test(s) ? s : '';
    }
    if (itemOrId.youtubeId && /^[A-Za-z0-9_-]{11}$/.test(itemOrId.youtubeId)) {
      return itemOrId.youtubeId;
    }
    const fromId = String(itemOrId.id || '').replace(/^yt-auto-(?:vid|reel)-/, '').trim();
    return /^[A-Za-z0-9_-]{11}$/.test(fromId) ? fromId : '';
  }

  window.prewarmJtDriveAudio = function (itemOrYtId) {
    const yid = extractCleanYoutubeIdFromItem(itemOrYtId);
    if (!yid || _prewarmedDriveYoutubeIds.has(yid)) return;

    const c = core();
    const item =
      typeof itemOrYtId === 'object' && itemOrYtId
        ? itemOrYtId
        : c && c.getAllItems
        ? c.getAllItems().find(x => x && x.youtubeId === yid)
        : null;

    const firePrewarm = streamUrl => {
      if (!streamUrl || _prewarmedDriveYoutubeIds.has(yid)) return;
      _prewarmedDriveYoutubeIds.add(yid);
      const sep = streamUrl.includes('?') ? '&' : '?';
      fetch(`${streamUrl}${sep}prewarm=1`, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit'
      }).catch(() => {
        _prewarmedDriveYoutubeIds.delete(yid);
      });
    };

    const existingUrl =
      (item && item.authorizedAudioUrl) ||
      (state.activeYoutubeId === yid && state.videoExtras && state.videoExtras.authorizedAudioUrl) ||
      '';
    if (existingUrl) {
      firePrewarm(existingUrl);
      return;
    }

    const liveOrigin = window.__JAMIAT_TUBE_LIVE_AUDIO_ORIGIN__ || '';
    const hasDriveMeta = Boolean(
      (item && (item.hasAuthorizedAudio || (item.authorizedAudioMeta && item.authorizedAudioMeta.driveFileId))) ||
        (state.activeYoutubeId === yid && state.transcript && state.transcript.authorizedAudio && state.transcript.authorizedAudio.driveFileId)
    );
    if (liveOrigin && hasDriveMeta) {
      const url = `${liveOrigin}/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(yid)}`;
      if (item) {
        item.authorizedAudioUrl = url;
        item.hasAuthorizedAudio = true;
        if (state.activeVideoId === item.id) updateAudioOnlyButtonState(item);
      }
      firePrewarm(url);
      return;
    }

    if (typeof window.__discoverJamiatTubeAudioOrigin === 'function' && hasDriveMeta) {
      window.__discoverJamiatTubeAudioOrigin(false).then(origin => {
        if (!origin) return;
        const url = `${origin}/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(yid)}`;
        if (item) {
          item.authorizedAudioUrl = url;
          item.hasAuthorizedAudio = true;
          if (state.activeVideoId === item.id) updateAudioOnlyButtonState(item);
        }
        firePrewarm(url);
      });
    }
  };

  function postYtWidgetMsg(iframeEl, obj) {
    if (!iframeEl || !iframeEl.contentWindow) return;
    try {
      iframeEl.contentWindow.postMessage(JSON.stringify(obj), '*');
    } catch (_) {}
  }

  function ensureYoutubeIframeApiOriginAndHandshake(iframeEl, channelId) {
    if (!iframeEl || iframeEl.tagName !== 'IFRAME') return;
    const rawSrc = iframeEl.getAttribute('src') || '';
    if (!/youtube\.com\/embed\/|youtube-nocookie\.com\/embed\//i.test(rawSrc)) return;

    try {
      const u = new URL(rawSrc, window.location.href);
      let mutated = false;
      if (u.searchParams.get('enablejsapi') !== '1') {
        u.searchParams.set('enablejsapi', '1');
        mutated = true;
      }
      if (!u.searchParams.get('playsinline')) {
        u.searchParams.set('playsinline', '1');
        mutated = true;
      }
      if (
        (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
        !u.searchParams.get('origin')
      ) {
        u.searchParams.set('origin', window.location.origin);
        mutated = true;
      }
      if (mutated) {
        iframeEl.setAttribute('src', u.toString());
      }
    } catch (_) {}

    const cid = channelId || 'itubeMain';
    const sendHandshake = () => {
      if (!iframeEl || !iframeEl.isConnected || !iframeEl.contentWindow) return;
      postYtWidgetMsg(iframeEl, { event: 'listening', id: cid, channel: 'widget' });
      postYtWidgetMsg(iframeEl, {
        event: 'command',
        func: 'addEventListener',
        args: ['onReady'],
        id: cid,
        channel: 'widget'
      });
      postYtWidgetMsg(iframeEl, {
        event: 'command',
        func: 'addEventListener',
        args: ['onStateChange'],
        id: cid,
        channel: 'widget'
      });
    };

    sendHandshake();
    if (!iframeEl.dataset.jtSyncLoadBound) {
      iframeEl.dataset.jtSyncLoadBound = '1';
      iframeEl.addEventListener('load', () => {
        _ytLastDeliveryAtMs = 0;
        sendHandshake();
      });
    }

    if (cid === 'itubeMain') {
      if (_ytHandshakeTimer) clearInterval(_ytHandshakeTimer);
      _ytLastDeliveryAtMs = 0;
      _ytHandshakeTimer = setInterval(() => {
        if (!iframeEl || !iframeEl.isConnected) {
          clearInterval(_ytHandshakeTimer);
          _ytHandshakeTimer = null;
          return;
        }
        if (!_ytLastDeliveryAtMs || Date.now() - _ytLastDeliveryAtMs > 1800) {
          sendHandshake();
        }
      }, 500);
    }
  }

  function findMainStageYoutubeIframe() {
    const byId = document.getElementById('itubeMainIframe');
    if (byId && byId.tagName === 'IFRAME') return byId;
    const stage = document.getElementById('ytMainPlayerStage');
    if (!stage) return null;
    return stage.querySelector('iframe[src*="youtube.com/embed"], iframe[src*="youtube-nocookie.com/embed"]');
  }

  function ensureYtSmoothInterpolationLoop() {
    if (_ytInterpTimer) return;
    _ytInterpTimer = setInterval(() => {
      if (state.audioOnlyActive || _ytPlayerState !== 1 || !_ytBasePerfMs) return;
      const mainIframe = findMainStageYoutubeIframe();
      if (!mainIframe || !mainIframe.isConnected) {
        _ytPlayerState = -1;
        return;
      }
      const elapsedSec = ((performance.now() - _ytBasePerfMs) / 1000) * (_ytPlaybackRate || 1);
      let interpSec = _ytBaseCurSec + Math.min(1.5, Math.max(0, elapsedSec));
      if (_ytDurationSec > 0 && interpSec > _ytDurationSec) interpSec = _ytDurationSec;
      state.lastObservedTimeSec = interpSec;
      syncActiveTranscriptAndSubtitleCue(interpSec);
    }, 100);
  }

  function bindGlobalYoutubeSyncAndObservers() {
    window.addEventListener('message', ev => {
      if (!ev || !ev.data || typeof ev.data !== 'string') return;
      if (ev.origin && !/youtube\.com|youtube-nocookie\.com/i.test(ev.origin)) return;
      let data;
      try {
        data = JSON.parse(ev.data);
      } catch (_) {
        return;
      }
      if (!data || (data.event !== 'infoDelivery' && data.event !== 'initialDelivery') || !data.info) return;
      const info = data.info;

      const mainIframe = findMainStageYoutubeIframe();
      if (mainIframe && ev.source === mainIframe.contentWindow) {
        _ytLastDeliveryAtMs = Date.now();
        if (typeof info.duration === 'number' && info.duration > 0) {
          _ytDurationSec = info.duration;
        }
        if (typeof info.playbackRate === 'number' && info.playbackRate > 0) {
          _ytPlaybackRate = info.playbackRate;
        }
        if (typeof info.playerState === 'number') {
          _ytPlayerState = info.playerState;
        }
        if (typeof info.currentTime === 'number') {
          _ytBaseCurSec = info.currentTime;
          _ytBasePerfMs = performance.now();
          state.lastObservedTimeSec = info.currentTime;
          window.onJamiatTubeTimeTick(info.currentTime, _ytDurationSec);
        }
        ensureYtSmoothInterpolationLoop();
        return;
      }

      // Active Short / Reel iframe time sync -> updates `#shortSidePanel` transcript live!
      if (typeof info.currentTime === 'number') {
        _shortCurSec = info.currentTime;
        syncActiveShortTranscriptCue(_shortCurSec);
      }
    });

    if (typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(() => {
        if (!state.audioOnlyActive) {
          const mainIfr = findMainStageYoutubeIframe();
          if (mainIfr && mainIfr.dataset.jtObservedSrc !== (mainIfr.getAttribute('src') || '')) {
            mainIfr.dataset.jtObservedSrc = mainIfr.getAttribute('src') || '';
            ensureYoutubeIframeApiOriginAndHandshake(mainIfr, 'itubeMain');
          }
        }
        maybeHydrateOpenShortSideTranscript();
      });
      if (document.body) {
        obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'class', 'data-video-id', 'data-yt-id'] });
      } else {
        document.addEventListener('DOMContentLoaded', () => {
          obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'class', 'data-video-id', 'data-yt-id'] });
        });
      }
    }
  }

  bindGlobalYoutubeSyncAndObservers();

  window.onJamiatTubeVideoOpened = async function (item, startAtSec) {
    if (!item) return;
    const isSameVideo = state.activeVideoId === item.id && Boolean(state.transcript);
    state.activeVideoId = item.id;
    state.activeYoutubeId = item.youtubeId || '';
    state.audioOnlyActive = false;
    state.abLoop = { a: null, b: null, active: false };
    state.manualScrollCooldownUntil = 0;
    state.lastObservedTimeSec = Math.max(0, Number(startAtSec) || 0);
    _ytBaseCurSec = state.lastObservedTimeSec;
    _ytBasePerfMs = performance.now();
    _ytPlayerState = -1;
    if (!isSameVideo) {
      state.transcript = null;
      state.transcriptQuery = '';
    }

    // Auto-select & reveal the Left-Side Live Transcript panel immediately when opening any lesson!
    if (window.switchJtWorkspaceTab) {
      window.switchJtWorkspaceTab('transcript');
    }
    const engPanel = document.getElementById('engPanel');
    if (engPanel) {
      engPanel.classList.add('open', 'active');
      engPanel.style.removeProperty('display');
    }

    updateAudioOnlyButtonState(item);
    updateAbLoopUi();
    checkAndShowResumeBanner(item, startAtSec);

    // Attach resilient YouTube IFrame API handshake immediately + pre-warm Google Drive 256 KiB audio head chunk!
    setTimeout(() => {
      const mainIfr = findMainStageYoutubeIframe();
      if (mainIfr) ensureYoutubeIframeApiOriginAndHandshake(mainIfr, 'itubeMain');
    }, 30);
    window.prewarmJtDriveAudio(item);

    await Promise.all([
      isSameVideo ? Promise.resolve(renderTranscriptSegments()) : loadTranscriptForVideo(item),
      loadPublicVideoExtras(item.id)
    ]);
    window.prewarmJtDriveAudio(item);
    renderStudyBookmarksAndNotes();
  };

  window.onJamiatTubeTimeTick = function (curSec, durSec) {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    if (Number.isFinite(Number(curSec))) {
      state.lastObservedTimeSec = Number(curSec);
    }

    // 1. A <-> B Segment Loop Enforcement
    if (state.abLoop.active && state.abLoop.a !== null && state.abLoop.b !== null && state.abLoop.b > state.abLoop.a) {
      if (curSec >= state.abLoop.b) {
        if (state.audioOnlyActive) {
          const aud = document.getElementById('jtAuthorizedAudioEl');
          if (aud) aud.currentTime = state.abLoop.a;
        } else if (c && c.seekMainPlayerTo) {
          c.seekMainPlayerTo(state.abLoop.a);
        }
      }
    }

    // 2. Persist Last Playback Position every 3 seconds
    if (curSec > 5 && Math.abs(curSec - state.lastSavedProgressSec) >= 3) {
      state.lastSavedProgressSec = curSec;
      const map = readLocal(JT_STORAGE.PLAY_PROGRESS, {});
      map[item.id] = {
        pos: Math.floor(curSec),
        dur: Math.floor(durSec || 0),
        updatedAt: Date.now()
      };
      writeLocal(JT_STORAGE.PLAY_PROGRESS, map);
    }

    // 3. Synchronize Subtitles & Left-Side Live Interactive Transcript Highlight
    syncActiveTranscriptAndSubtitleCue(curSec);
  };

  window.getSavedVideoProgressRatio = function (videoId) {
    const map = readLocal(JT_STORAGE.PLAY_PROGRESS, {});
    const rec = map[videoId];
    if (!rec || !rec.pos || rec.pos < 8) return 0;
    const dur = rec.dur > 0 ? rec.dur : 600;
    return Math.min(100, Math.max(4, Math.round((rec.pos / dur) * 100)));
  };

  function checkAndShowResumeBanner(item, explicitStartSec) {
    const banner = document.getElementById('jtResumePlaybackBanner');
    if (!banner) return;
    if (explicitStartSec && explicitStartSec > 0) {
      banner.classList.remove('visible');
      setTimeout(() => {
        const c = core();
        if (c && c.seekMainPlayerTo) c.seekMainPlayerTo(explicitStartSec);
      }, 950);
      return;
    }
    const map = readLocal(JT_STORAGE.PLAY_PROGRESS, {});
    const saved = map[item.id];
    if (saved && saved.pos >= 8 && (!saved.dur || saved.pos < saved.dur - 12)) {
      banner.classList.add('visible');
      banner.innerHTML = `
        <div>
          <i class="fas fa-history" style="color:var(--yt-emerald);"></i>
          آپ نے یہ درس آخری بار مقام <strong>${formatMmSs(saved.pos, true)}</strong> تک دیکھا تھا۔
        </div>
        <div style="display:flex; gap:7px;">
          <button type="button" class="yt-create-btn" style="padding:5px 14px; font-size:0.82rem;" onclick="resumeFromSavedPosition(${saved.pos})">
            <i class="fas fa-play"></i> آخری مقام (${formatMmSs(saved.pos, true)}) سے چلائیں
          </button>
          <button type="button" class="jt-pill-btn" onclick="document.getElementById('jtResumePlaybackBanner').classList.remove('visible')">شروع سے دیکھیں</button>
        </div>
      `;
    } else {
      banner.classList.remove('visible');
    }
  }

  window.resumeFromSavedPosition = function (sec) {
    const c = core();
    if (c && c.seekMainPlayerTo) c.seekMainPlayerTo(sec);
    const banner = document.getElementById('jtResumePlaybackBanner');
    if (banner) banner.classList.remove('visible');
    toast(`▶️ مقام ${formatMmSs(sec, true)} سے پلے بیک جاری کر دیا گیا`);
  };

  // Quality & Fine Speed Controls
  window.setJtPlaybackSpeed = function (rateStr) {
    const rate = Number(rateStr) || 1;
    const c = core();
    if (c && c.setMainPlayerSpeed) c.setMainPlayerSpeed(rate);
    const audioEl = document.getElementById('jtAuthorizedAudioEl');
    if (audioEl) audioEl.playbackRate = rate;
    toast(`⚡ پلے بیک رفتار: ${urNum(rate)}x`);
  };

  window.setJtPlaybackQuality = function (q) {
    state.playbackQuality = q;
    const c = core();
    if (c && c.setMainPlayerQuality) c.setMainPlayerQuality(q);
    toast(`🎞️ ویڈیو معیار: ${q === 'auto' ? 'خودکار' : q.toUpperCase()}`);
  };

  // A <-> B Segment Loop
  window.setJtLoopPointA = function () {
    const c = core();
    const cur = (c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0;
    state.abLoop.a = Math.floor(cur);
    if (state.abLoop.b !== null && state.abLoop.b <= state.abLoop.a) {
      state.abLoop.b = null;
      state.abLoop.active = false;
    }
    updateAbLoopUi();
    toast(`🔁 تکرار کا ابتدائی نقطہ A (${formatMmSs(state.abLoop.a, true)}) مقرر ہو گیا`);
  };

  window.setJtLoopPointB = function () {
    const c = core();
    const cur = (c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0;
    if (state.abLoop.a === null) state.abLoop.a = 0;
    const bVal = Math.max(state.abLoop.a + 2, Math.floor(cur));
    state.abLoop.b = bVal;
    state.abLoop.active = true;
    updateAbLoopUi();
    toast(`🔁 منتخب حصے کی تکرار فعال: ${formatMmSs(state.abLoop.a, true)} تا ${formatMmSs(state.abLoop.b, true)}`);
  };

  window.clearJtAbLoop = function () {
    state.abLoop = { a: null, b: null, active: false };
    updateAbLoopUi();
    toast('منتخب حصے کی تکرار ختم کر دی گئی');
  };

  function updateAbLoopUi() {
    const lbl = document.getElementById('jtAbLoopStatusPill');
    const clrBtn = document.getElementById('jtAbLoopClearBtn');
    if (!lbl) return;
    if (state.abLoop.active && state.abLoop.a !== null && state.abLoop.b !== null) {
      lbl.textContent = `A↔B فعال: ${formatMmSs(state.abLoop.a, true)} - ${formatMmSs(state.abLoop.b, true)}`;
      lbl.style.display = 'inline-flex';
      if (clrBtn) clrBtn.style.display = 'inline-flex';
    } else if (state.abLoop.a !== null) {
      lbl.textContent = `A: ${formatMmSs(state.abLoop.a, true)} (نقطہ B منتخب کریں)`;
      lbl.style.display = 'inline-flex';
      if (clrBtn) clrBtn.style.display = 'inline-flex';
    } else {
      lbl.style.display = 'none';
      if (clrBtn) clrBtn.style.display = 'none';
    }
  }

  // Media Session API helper for Mobile Lock-Screen & Background Audio Playback
  function syncMediaSessionForAudio(audioEl, item) {
    if (!audioEl || !('mediaSession' in navigator) || !navigator.mediaSession) return;
    const title = (item && item.title) || 'جمعیت ٹیوب — علمی درس';
    const artist = (item && item.speaker) || 'صوبائی جمعیت اہل حدیث ممبئی';
    const fallbackLogo = `${window.__SJAHM_REL_PREFIX__ || '.'}/images/youtube-channel-logo.jpg`;
    const thumb = (item && (item.thumbnailUrl || item.thumbnail)) ||
      (item && item.youtubeId ? `https://img.youtube.com/vi/${item.youtubeId}/hqdefault.jpg` : fallbackLogo);
    try {
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title,
          artist,
          album: 'جمعیت ٹیوب • صوبائی جمعیت اہلِ حدیث ممبئی',
          artwork: [
            { src: thumb, sizes: '480x360', type: 'image/jpeg' },
            { src: fallbackLogo, sizes: '512x512', type: 'image/jpeg' }
          ]
        });
      }
      const safeSetHandler = (act, fn) => {
        try { navigator.mediaSession.setActionHandler(act, fn); } catch (_) {}
      };
      safeSetHandler('play', () => { audioEl.play().catch(() => {}); });
      safeSetHandler('pause', () => { audioEl.pause(); });
      safeSetHandler('seekbackward', (det) => {
        const step = (det && det.seekOffset) || 10;
        audioEl.currentTime = Math.max(0, (audioEl.currentTime || 0) - step);
      });
      safeSetHandler('seekforward', (det) => {
        const step = (det && det.seekOffset) || 10;
        audioEl.currentTime = Math.min(audioEl.duration || 99999, (audioEl.currentTime || 0) + step);
      });
      safeSetHandler('seekto', (det) => {
        if (det && typeof det.seekTime === 'number' && Number.isFinite(det.seekTime)) {
          audioEl.currentTime = Math.max(0, Math.min(audioEl.duration || det.seekTime, det.seekTime));
        }
      });
      safeSetHandler('stop', () => {
        audioEl.pause();
        audioEl.currentTime = 0;
        navigator.mediaSession.playbackState = 'none';
      });
    } catch (_) {}

    const syncPos = () => {
      try {
        navigator.mediaSession.playbackState = audioEl.paused ? 'paused' : 'playing';
        if (navigator.mediaSession.setPositionState && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
          navigator.mediaSession.setPositionState({
            duration: audioEl.duration,
            playbackRate: audioEl.playbackRate || 1,
            position: Math.min(audioEl.duration, Math.max(0, audioEl.currentTime || 0))
          });
        }
      } catch (_) {}
    };
    audioEl.addEventListener('play', syncPos);
    audioEl.addEventListener('pause', syncPos);
    audioEl.addEventListener('loadedmetadata', syncPos);
    audioEl.addEventListener('ratechange', syncPos);
    audioEl.addEventListener('seeked', syncPos);
    audioEl.addEventListener('ended', () => {
      try { navigator.mediaSession.playbackState = 'none'; } catch (_) {}
    });
  }

  function resolveVerifiedAudioInfo(item) {
    let authUrl = (item && item.authorizedAudioUrl) || (state.videoExtras && state.videoExtras.authorizedAudioUrl) || '';
    const trAudio = (state.transcript && state.transcript.authorizedAudio) || (item && item.authorizedAudioMeta) || null;
    const hasArchiveAudio = Boolean(trAudio && (trAudio.availableOnDrive || trAudio.driveFileId));
    const yid = extractCleanYoutubeIdFromItem(item);
    const liveOrigin = window.__JAMIAT_TUBE_LIVE_AUDIO_ORIGIN__ || '';
    if (!authUrl && liveOrigin && yid && (hasArchiveAudio || (item && item.hasAuthorizedAudio))) {
      authUrl = `${liveOrigin}/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(yid)}`;
      if (item) {
        item.authorizedAudioUrl = authUrl;
        item.hasAuthorizedAudio = true;
      }
    }
    const isPlayable = Boolean(authUrl);
    return { authUrl, trAudio, isPlayable, hasArchiveAudio };
  }

  window.setJtDriveAudioStageSpeed = function (rateNum) {
    const r = Number(rateNum) || 1;
    const aud = document.getElementById('jtAuthorizedAudioEl');
    if (aud) aud.playbackRate = r;
    const spdSel = document.getElementById('jtSpeedSelect');
    if (spdSel) spdSel.value = String(r);
    document.querySelectorAll('[data-jt-aud-spd]').forEach(b => {
      b.classList.toggle('active', Number(b.getAttribute('data-jt-aud-spd')) === r);
    });
    toast(`⚡ آڈیو پلے بیک رفتار: ${urNum(r)}x`);
  };

  // STRICT «صرف آڈیو» («Audio-Only») Legal & Technical Rule:
  // Plays ONLY from a separate authorized original audio file (`item.authorizedAudioUrl` / Google Drive stream).
  // NEVER extracts audio from YouTube stream and NEVER hides/dims the YouTube player!
  function updateAudioOnlyButtonState(item) {
    const btn = document.getElementById('jtAudioOnlyBtn');
    const attachBtn = document.getElementById('jtAttachAuthorizedAudioBtn');
    const { authUrl, trAudio, isPlayable, hasArchiveAudio } = resolveVerifiedAudioInfo(item);

    if (attachBtn) {
      const canAttach = !state.user || state.user.role === 'media_admin' ||
        (state.user.role === 'scholar' && state.user.verification_status === 'verified' && state.user.can_attach_audio !== false);
      attachBtn.style.display = canAttach ? 'inline-flex' : 'none';
      attachBtn.innerHTML = isPlayable
        ? '<i class="fas fa-sync-alt" style="color:var(--yt-emerald);"></i> مجاز آڈیو تبدیل کریں'
        : '<i class="fas fa-plus-circle" style="color:var(--yt-emerald);"></i> + مجاز آڈیو';
    }

    if (!btn) return;
    if (!btn.dataset.prewarmBound) {
      btn.dataset.prewarmBound = '1';
      const triggerHoverWarm = () => {
        const c = core();
        const cur = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : item;
        if (cur) window.prewarmJtDriveAudio(cur);
      };
      btn.addEventListener('pointerenter', triggerHoverWarm, { passive: true });
      btn.addEventListener('focus', triggerHoverWarm, { passive: true });
      btn.addEventListener('touchstart', triggerHoverWarm, { passive: true });
    }

    if (isPlayable) {
      if (item && !item.authorizedAudioUrl) item.authorizedAudioUrl = authUrl;
      btn.disabled = false;
      btn.removeAttribute('aria-disabled');
      btn.classList.toggle('active', state.audioOnlyActive);
      btn.innerHTML = state.audioOnlyActive
        ? '<i class="fas fa-video"></i> ویڈیو پلیئر پر واپس جائیں'
        : '<i class="fas fa-headphones"></i> صرف آڈیو (گوگل ڈرائیو برق رفتار اسٹریم)';
      btn.title = 'گوگل ڈرائیو سے براہِ راست برق رفتار مجاز اصل آڈیو اسٹریم اور موبائل بیک گراؤنڈ پلے بیک (Media Session) میں سنیں';
    } else if (hasArchiveAudio) {
      btn.disabled = false;
      btn.removeAttribute('aria-disabled');
      btn.classList.toggle('active', state.audioOnlyActive);
      btn.innerHTML = state.audioOnlyActive
        ? '<i class="fas fa-video"></i> ویڈیو پلیئر پر واپس جائیں'
        : '<i class="fas fa-headphones"></i> الگ آڈیو (ڈرائیو آرکائیو)';
      btn.title = `اس درس کی مجاز اصل آڈیو فائل (${(trAudio && trAudio.filename) || 'MP3'}) گوگل ڈرائیو آرکائیو میں تصدیق شدہ ہے؛ لائیو ڈرائیو اسٹریمنگ سرور منسلک ہوتے ہی فوری پلے ہوگی۔`;
    } else {
      btn.disabled = true;
      btn.setAttribute('aria-disabled', 'true');
      btn.classList.remove('active');
      btn.innerHTML = '<i class="fas fa-headphones"></i> صرف آڈیو (الگ آڈیو غیر میسر)';
      btn.title = 'اس درس کی الگ مجاز اصل آڈیو فائل میسر نہیں ہے؛ ضابطے کے مطابق یوٹیوب اسٹریم سے آواز الگ کرنے یا پلیئر چھپانے کی اجازت نہیں۔';
    }
  }

  window.toggleJtAuthorizedAudioOnly = async function () {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;

    // One-chance live audio origin discovery if user clicked before initial catalog probe completed
    let info = resolveVerifiedAudioInfo(item);
    if (!info.isPlayable && info.hasArchiveAudio && typeof window.__discoverJamiatTubeAudioOrigin === 'function') {
      const discovered = await window.__discoverJamiatTubeAudioOrigin(false);
      if (discovered) {
        info = resolveVerifiedAudioInfo(item);
      }
    }

    const { authUrl, trAudio, isPlayable, hasArchiveAudio } = info;
    if (!isPlayable && !hasArchiveAudio) {
      toast('⚠️ الگ مجاز اصل آڈیو میسر نہ ہونے کے باعث «صرف آڈیو» غیر فعال ہے');
      return;
    }

    const stage = document.getElementById('ytMainPlayerStage');
    if (!stage) return;

    const coreSec = (c && c.getCurrentTimeSec) ? Number(c.getCurrentTimeSec() || 0) : 0;
    const curSec = Math.max(coreSec, Number(state.lastObservedTimeSec || 0));
    state.audioOnlyActive = !state.audioOnlyActive;
    updateAudioOnlyButtonState(item);

    if (state.audioOnlyActive) {
      _ytPlayerState = -1;
      // Cleanly detach YouTube iframe before unmounting (never hide/dim a running YouTube stream!)
      const oldIframe = findMainStageYoutubeIframe();
      if (oldIframe) {
        try { oldIframe.src = 'about:blank'; } catch (_) {}
      }
      const barsHtml = Array.from({ length: 32 }, (_, idx) => {
        const delay = ((idx % 8) * 0.13).toFixed(2);
        const h = 24 + ((idx * 17) % 66);
        return `<span class="jt-wave-bar" style="height:${h}%; animation-delay:${delay}s;"></span>`;
      }).join('');

      if (isPlayable) {
        item.authorizedAudioUrl = authUrl;
        const spdSel = document.getElementById('jtSpeedSelect');
        const initRate = (spdSel && Number(spdSel.value)) || 1;
        const speedPillsHtml = [1, 1.25, 1.5, 1.75, 2]
          .map(
            r =>
              `<button type="button" data-jt-aud-spd="${r}" class="jt-pill-btn ${initRate === r ? 'active' : ''}" style="background:rgba(255,255,255,0.12); color:#fff; border-color:rgba(255,255,255,0.25); padding:3px 10px; font-size:0.78rem;" onclick="setJtDriveAudioStageSpeed(${r})">${urNum(r)}x</button>`
          )
          .join('');

        stage.innerHTML = `
          <div id="jtWaveformAudioStage" class="jt-waveform-stage">
            <div style="display:inline-flex; align-items:center; gap:8px; background:rgba(201,168,76,0.2); border:1px solid rgba(201,168,76,0.55); color:#fde68a; padding:4px 14px; border-radius:999px; font-size:0.8rem; font-weight:700;">
              <i class="fas fa-bolt"></i> گوگل ڈرائیو برق رفتار براہِ راست آڈیو اسٹریم • موبائل بیک گراؤنڈ و لاک اسکرین سپورٹ
            </div>
            <div>
              <h3 style="margin:4px 0; font-size:1.22rem; color:#fff;">${esc(item.title)}</h3>
              <div style="font-size:0.9rem; color:#a7f3d0;">🎙️ ${esc(item.speaker || '')}</div>
            </div>
            <div id="jtWaveBarsRow" class="jt-wave-bars" aria-hidden="true">${barsHtml}</div>
            <audio id="jtAuthorizedAudioEl" controls playsinline preload="auto" crossorigin="anonymous" src="${esc(authUrl)}" style="width:min(560px, 94%);"></audio>
            <div id="jtAudioErrorBanner" style="display:none; color:#fecaca; background:rgba(153,27,27,0.38); border:1px solid rgba(248,113,113,0.45); padding:8px 14px; border-radius:10px; font-size:0.84rem; max-width:560px;"></div>
            <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:6px;">
              <span style="font-size:0.78rem; color:#cbd5e1;">رفتار:</span>
              ${speedPillsHtml}
            </div>
            <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:9px;">
              <button type="button" class="jt-pill-btn" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.28);" onclick="const a=document.getElementById('jtAuthorizedAudioEl'); if(a) a.currentTime=Math.max(0,a.currentTime-10);">
                <i class="fas fa-undo-alt"></i> ۱۰ سیکنڈ پیچھے
              </button>
              <button type="button" class="jt-pill-btn" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.28);" onclick="const a=document.getElementById('jtAuthorizedAudioEl'); if(a) a.currentTime=Math.min(a.duration||99999,a.currentTime+10);">
                ۱۰ سیکنڈ آگے <i class="fas fa-redo-alt"></i>
              </button>
              <a href="${esc(authUrl)}" download class="jt-pill-btn" style="background:linear-gradient(135deg,#c9a84c,#f3d27a); color:#042214; text-decoration:none; border:none;">
                <i class="fas fa-download"></i> مجاز آڈیو ڈاؤن لوڈ
              </a>
              <button type="button" class="jt-pill-btn" style="background:rgba(255,255,255,0.14); color:#fff; border-color:rgba(255,255,255,0.28);" onclick="toggleJtAuthorizedAudioOnly()">
                <i class="fas fa-video"></i> ویڈیو دیکھیں
              </button>
            </div>
            <div class="jt-bg-audio-note">
              <i class="fas fa-mobile-alt"></i> آڈیو فائل گوگل ڈرائیو پر ہی محفوظ ہے اور HTTP 206 Byte-Range کے ذریعے براہِ راست اسٹریم ہو رہی ہے؛ بائیں جانب کی تفریغ وقت کے ساتھ خودکار چلتی رہے گی اور موبائل لاک اسکرین کنٹرولز فعال ہیں۔
            </div>
          </div>
        `;
        const stageCard = document.getElementById('jtWaveformAudioStage');
        const aud = document.getElementById('jtAuthorizedAudioEl');
        const errBanner = document.getElementById('jtAudioErrorBanner');
        if (aud) {
          aud.playbackRate = initRate;
          syncMediaSessionForAudio(aud, item);
          aud.addEventListener('play', () => {
            if (stageCard) stageCard.classList.add('is-playing');
            if (errBanner) errBanner.style.display = 'none';
          });
          aud.addEventListener('pause', () => { if (stageCard) stageCard.classList.remove('is-playing'); });
          aud.addEventListener('ended', () => { if (stageCard) stageCard.classList.remove('is-playing'); });
          aud.addEventListener('error', () => {
            if (stageCard) stageCard.classList.remove('is-playing');
            if (errBanner) {
              errBanner.style.display = 'block';
              errBanner.innerHTML = '⚠️ مجاز آڈیو فائل اس وقت اسٹریم نہیں ہو سکی (سرور یا نیٹ ورک/اجازت کی جانچ کریں)۔ آپ «ویڈیو دیکھیں» بٹن سے اصل ویڈیو اور مکمل تفریغ بدستور ملاحظہ کر سکتے ہیں۔';
            }
          });
          aud.addEventListener('loadedmetadata', () => {
            if (curSec > 1 && Number.isFinite(aud.duration) && curSec < aud.duration) {
              aud.currentTime = curSec;
            }
          }, { once: true });
          aud.addEventListener('timeupdate', () => {
            if (state.abLoop.active && state.abLoop.a !== null && state.abLoop.b !== null && aud.currentTime >= state.abLoop.b) {
              aud.currentTime = state.abLoop.a;
            }
            window.onJamiatTubeTimeTick(aud.currentTime, aud.duration || 0);
          });
          aud.play().catch(() => {});
        }
      } else {
        const mb = trAudio && trAudio.sizeBytes ? `${(trAudio.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : '';
        stage.innerHTML = `
          <div id="jtWaveformAudioStage" class="jt-waveform-stage">
            <div style="display:inline-flex; align-items:center; gap:8px; background:rgba(245,158,11,0.22); border:1px solid rgba(251,191,36,0.6); color:#fef3c7; padding:4px 14px; border-radius:999px; font-size:0.8rem; font-weight:700;">
              <i class="fas fa-shield-alt"></i> مجاز اصل آڈیو ڈرائیو آرکائیو میں مصدقہ — لائیو آڈیو اسٹریمنگ انجن منتظر
            </div>
            <div>
              <h3 style="margin:4px 0; font-size:1.18rem; color:#fff;">${esc(item.title)}</h3>
              <div style="font-size:0.9rem; color:#a7f3d0;">🎙️ ${esc(item.speaker || '')}</div>
            </div>
            <div style="font-size:0.86rem; color:#e2e8f0; max-width:560px; line-height:1.85; background:rgba(255,255,255,0.08); padding:12px 16px; border-radius:12px;">
              <div><strong>مصدقہ اصل فائل:</strong> ${esc((trAudio && trAudio.filename) || 'MP3')} ${mb ? `(${urNum(mb)})` : ''}</div>
              <div style="margin-top:6px; color:#fde68a;">
                اصل Google Drive فولڈر نجی (Private) رکھا گیا ہے؛ جب مقامی ڈرائیو اسٹریمنگ سرور (<code>node scripts/local-staging-server.js</code>) یا Cloudflare Drive Audio Worker فعال ہو تو یہی درس بغیر کسی ڈاؤن لوڈ کے براہِ راست گوگل ڈرائیو سے فرفر پلے ہوتا ہے۔
              </div>
            </div>
            <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:10px;">
              <button type="button" class="jt-pill-btn" style="background:linear-gradient(135deg,#c9a84c,#f3d27a); color:#042214; border:none; font-weight:800;" onclick="toggleJtAuthorizedAudioOnly()">
                <i class="fas fa-video"></i> اصل ویڈیو پلیئر پر واپس جائیں
              </button>
            </div>
          </div>
        `;
      }
    } else {
      const aud = document.getElementById('jtAuthorizedAudioEl');
      const resumeAt = aud ? Math.floor(aud.currentTime || 0) : Math.floor(curSec);
      state.lastObservedTimeSec = resumeAt;
      if (aud) {
        try { aud.pause(); } catch (_) {}
      }
      if (c && c.remountMainVideoAt) {
        c.remountMainVideoAt(resumeAt);
        setTimeout(() => {
          const ifr = findMainStageYoutubeIframe();
          if (ifr) ensureYoutubeIframeApiOriginAndHandshake(ifr, 'itubeMain');
        }, 40);
      }
    }
  };

  // Subtitles (`CC` Urdu / Arabic) & Time-Synced / Scholarly Transcript
  window.setJtSubtitlesMode = function (mode) {
    state.subtitlesMode = mode; // off | ur | ar
    const bar = document.getElementById('jtSubtitleCaptionBar');
    if (bar) {
      if (mode === 'off') {
        bar.classList.remove('visible');
        bar.textContent = '';
      } else {
        bar.classList.add('visible');
        const c = core();
        syncActiveTranscriptAndSubtitleCue((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
      }
    }
  };

  function transcriptHasVerifiedTimestamps(tr) {
    if (!tr || !Array.isArray(tr.segments) || !tr.segments.length) return false;
    if (tr.hasTimestamps === false || tr.timingVerified === false) return false;
    return tr.segments.some(s => s && s.start_time !== null && s.start_time !== undefined && Number.isFinite(Number(s.start_time)));
  }

  async function loadTranscriptForVideo(item) {
    const box = document.getElementById('jtTranscriptListBox');
    const metaEl = document.getElementById('jtTranscriptMetaBadge');
    if (box) box.innerHTML = '<div style="padding:18px; text-align:center; color:var(--yt-text-muted);">تفریغ لوڈ ہو رہی ہے...</div>';

    const ytId = item.youtubeId || '';
    const relPfx = window.__SJAHM_REL_PREFIX__ || '.';
    let loaded = null;

    if (ytId && item.hasTranscript) {
      for (const candidateUrl of [
        `${relPfx}/api/jamiat-tube/transcripts/${encodeURIComponent(ytId)}.json`,
        `/api/jamiat-tube/transcripts/${encodeURIComponent(ytId)}.json`
      ]) {
        try {
          const r = await fetch(candidateUrl);
          if (r.ok) {
            loaded = await r.json();
            break;
          }
        } catch (_) {}
      }
    }

    state.transcript = loaded;
    if (loaded && loaded.authorizedAudio && item && !item.authorizedAudioMeta) {
      item.authorizedAudioMeta = loaded.authorizedAudio;
    }
    updateAudioOnlyButtonState(item);

    if (metaEl) {
      if (loaded && Array.isArray(loaded.segments) && loaded.segments.length) {
        const hasTs = transcriptHasVerifiedTimestamps(loaded);
        if (loaded.transcriptType === 'chapter_outline') {
          metaEl.textContent = `${urNum(loaded.segments.length)} موضوعاتی نکات (چیپٹر فہرست)`;
        } else if (hasTs) {
          metaEl.textContent = `${urNum(loaded.segments.length)} وقت کے ساتھ ہم آہنگ عبارات`;
        } else {
          metaEl.textContent = `${urNum(loaded.segments.length)} مستند پیراگراف (کتابی متن • بغیر وقت نشان)`;
        }
      } else {
        metaEl.textContent = 'تفریغ غیر دستیاب';
      }
    }
    renderTranscriptSegments();
  }

  window.setJtTranscriptTrack = function (trk) {
    state.transcriptTrack = trk;
    document.querySelectorAll('[data-jt-tr-track]').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-jt-tr-track') === trk);
    });
    renderTranscriptSegments();
  };

  window.adjustJtTranscriptFont = function (delta) {
    state.transcriptFontPx = Math.max(14, Math.min(26, state.transcriptFontPx + delta));
    renderTranscriptSegments();
  };

  window.toggleJtTranscriptAutoScroll = function () {
    state.transcriptAutoScroll = !state.transcriptAutoScroll;
    const btn = document.getElementById('jtTrAutoScrollBtn');
    if (btn) btn.classList.toggle('active', state.transcriptAutoScroll);
  };

  window.filterJtTranscriptByTag = function (tag) {
    state.transcriptTagFilter = tag;
    document.querySelectorAll('[data-jt-tr-tag]').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-jt-tr-tag') === tag);
    });
    renderTranscriptSegments();
  };

  window.onJtTranscriptSearchInput = function (val) {
    state.transcriptQuery = val || '';
    renderTranscriptSegments();
  };

  window.scrollToFirstTranscriptMatch = function () {
    const box = document.getElementById('jtTranscriptListBox');
    if (!box) return;
    const firstMark = box.querySelector('mark') || box.querySelector('.jt-transcript-seg');
    if (firstMark && typeof firstMark.scrollIntoView === 'function') {
      firstMark.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  function highlightTranscriptText(text, query) {
    const safe = esc(text);
    const q = (query || '').trim();
    if (!q) return safe;
    if (text.includes(q)) {
      const escQ = esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return safe.replace(new RegExp(escQ, 'gi'), m => `<mark>${m}</mark>`);
    }
    const qTokens = normalizeSearch(q).split(' ').filter(Boolean);
    if (!qTokens.length) return safe;
    const expanded = [];
    qTokens.forEach(t => expandTokenVariants(t).forEach(v => { if (!expanded.includes(v)) expanded.push(v); }));
    return text
      .split(/(\s+)/)
      .map(word => {
        if (/^\s+$/.test(word)) return word;
        const wNorm = normalizeSearch(word);
        if (!wNorm) return esc(word);
        const wVars = expandTokenVariants(wNorm);
        if (expanded.some(t => wNorm.includes(t) || wVars.includes(t))) {
          return `<mark>${esc(word)}</mark>`;
        }
        return esc(word);
      })
      .join('');
  }

  function renderTranscriptSegments() {
    const box = document.getElementById('jtTranscriptListBox');
    const countEl = document.getElementById('jtTranscriptMatchCount');
    if (!box) return;

    if (!state.transcript || !Array.isArray(state.transcript.segments) || state.transcript.segments.length === 0) {
      if (countEl) countEl.textContent = '';
      box.innerHTML = `
        <div style="padding:24px; text-align:center; color:var(--yt-text-muted);">
          اس درس کی تفریغ (Transcript) ابھی منسلک نہیں ہے۔ جن دروس کے ساتھ مصدقہ تفریغ موجود ہے ان میں یہاں مطالعہ، متن میں تلاش، اور درست وقت نشان ہونے پر متعلقہ مقام تک رسائی فعال رہتی ہے۔
        </div>
      `;
      return;
    }

    const q = state.transcriptQuery.trim();
    const tag = state.transcriptTagFilter;
    const isAdmin = Boolean(state.user && state.user.role === 'media_admin');
    const hasTs = transcriptHasVerifiedTimestamps(state.transcript);
    const filtered = [];
    state.transcript.segments.forEach((seg, origIdx) => {
      const ur = seg.content_ur || seg.content || '';
      const ar = seg.content_ar || '';
      const combined = `${ur} ${ar}`;
      if (tag === 'quran' && !seg.is_quran && seg.block_type !== 'quran_verse' && !/قرآن|آیت|سورۃ|سورہ|قال الله|تبارك وتعالى|﴿/.test(combined)) return;
      if (tag === 'hadith' && !seg.is_hadith && !/حدیث|نبی|رسول|ﷺ|صلى الله عليه وسلم|بخاری|مسلم|روایت|سنن/.test(combined)) return;
      if (q && !matchesDiacriticAware(combined, q)) return;
      filtered.push({ seg, origIdx });
    });

    if (countEl) {
      countEl.textContent = q ? `${urNum(filtered.length)} نتائج ملے` : `${urNum(filtered.length)} ${hasTs ? 'عبارات' : 'پیراگراف'}`;
    }

    let noticeHtml = '';
    if (state.transcript.transcriptType === 'verified_booklet_untimed' || !hasTs) {
      noticeHtml = `
        <div class="jt-transcript-notice">
          <span><i class="fas fa-book-open" style="color:var(--yt-emerald);"></i> <strong>مصدقہ علمی کتابی متن (بغیر وقت نشان):</strong> اس درس کا مکمل مستند متن سننے/دیکھنے کے ساتھ پڑھا اور اس کے اندر ہر لفظ تلاش کیا جا سکتا ہے۔ علمی امانت کے تحت فرضی وقت نشان (timestamps) شامل نہیں کیے گئے۔</span>
        </div>
      `;
    } else if (state.transcript.transcriptType === 'chapter_outline') {
      noticeHtml = `
        <div class="jt-transcript-notice" style="background:rgba(245,158,11,0.09); border-color:rgba(245,158,11,0.3);">
          <span><i class="fas fa-list-ul" style="color:#b45309;"></i> <strong>موضوعاتی فہرست (Chapter Outline):</strong> یہ فی الحال صرف موضوعاتی عنوانات ہیں؛ اس درس کی مکمل لفظی تفریغ آئندہ مرحلے میں شامل ہوگی۔</span>
        </div>
      `;
    }

    if (!filtered.length) {
      box.innerHTML = `${noticeHtml}<div style="padding:22px; text-align:center; color:var(--yt-text-muted);">تلاش «${esc(q)}» کے مطابق اس درس کے متن میں کوئی عبارت نہیں ملی۔</div>`;
      return;
    }

    const rowsHtml = filtered.map(({ seg, origIdx }) => {
      const segHasTs = hasTs && seg.start_time !== null && seg.start_time !== undefined && Number.isFinite(Number(seg.start_time));
      const startSec = segHasTs ? Math.floor(Number(seg.start_time)) : null;
      const endSec = segHasTs ? Math.floor(Number(seg.end_time !== undefined && seg.end_time !== null ? seg.end_time : (startSec + 10))) : null;
      const ts = segHasTs ? (seg.formatted_timestamp || formatMmSs(startSec, false)) : '';
      const ur = seg.content_ur || seg.content || '';
      const ar = seg.content_ar || ur;
      const bType = seg.block_type || '';

      let bodyHtml = '';
      if (state.transcriptTrack === 'ar') {
        bodyHtml = `<div lang="ar" style="font-family:'Amiri',serif; font-size:${state.transcriptFontPx + 1}px; line-height:1.95;">${highlightTranscriptText(ar, q)}</div>`;
      } else if (state.transcriptTrack === 'both' && seg.content_ar && seg.content_ar !== ur) {
        bodyHtml = `
          <div style="font-size:${state.transcriptFontPx}px; line-height:1.95;">${highlightTranscriptText(ur, q)}</div>
          <div lang="ar" style="font-family:'Amiri',serif; font-size:${state.transcriptFontPx}px; color:var(--yt-text-sub); margin-top:3px; line-height:1.85;">${highlightTranscriptText(ar, q)}</div>
        `;
      } else {
        const extraStyle = bType === 'quran_verse'
          ? `font-family:'Amiri',serif; font-size:${state.transcriptFontPx + 2}px; line-height:2.05;`
          : (bType === 'subheading' ? `font-size:${state.transcriptFontPx + 1}px; font-weight:800; line-height:1.75;` : `font-size:${state.transcriptFontPx}px; line-height:1.95;`);
        bodyHtml = `<div style="${extraStyle}">${highlightTranscriptText(ur, q)}</div>`;
      }

      const editBtnHtml = isAdmin
        ? `<button type="button" class="jt-pill-btn" style="padding:2px 8px; font-size:0.74rem; flex-shrink:0;" onclick="event.stopPropagation(); openAdminSegmentProofreader(${origIdx})" title="اس عبارت کی تصحیح کریں">✏️ تصحیح</button>`
        : '';

      if (segHasTs) {
        const exactStart = Number(seg.start_time);
        return `
          <div
            class="jt-transcript-seg"
            data-seg-idx="${origIdx}"
            data-start-sec="${startSec}"
            data-exact-start-sec="${exactStart}"
            data-end-sec="${endSec}"
            onclick="seekFromTranscriptSegment(${exactStart})"
            title="اس مقام (${ts}) سے درس سننے کے لیے کلک کریں"
          >
            <span class="jt-seg-time">${esc(ts)}</span>
            <div style="flex:1;">${bodyHtml}</div>
            ${editBtnHtml}
          </div>
        `;
      }

      const extraClass = bType === 'subheading' ? ' untimed-subheading' : (bType === 'quran_verse' ? ' untimed-quran' : '');
      const pillLabel = bType === 'subheading' ? 'عنوان' : (bType === 'quran_verse' ? 'آیت' : `پیرا ${urNum(origIdx + 1)}`);
      return `
        <div class="jt-transcript-seg untimed-block${extraClass}" data-seg-idx="${origIdx}">
          <span class="jt-seg-time untimed-pill">${pillLabel}</span>
          <div style="flex:1;">${bodyHtml}</div>
          ${editBtnHtml}
        </div>
      `;
    }).join('');

    let footnotesHtml = '';
    if (Array.isArray(state.transcript.footnotes) && state.transcript.footnotes.length) {
      const fnItems = state.transcript.footnotes.map((fn) => {
        const fnText = typeof fn === 'string' ? fn : (fn.text || fn.content || '');
        if (!fnText) return '';
        return `<li>${highlightTranscriptText(fnText, q)}</li>`;
      }).filter(Boolean).join('');
      if (fnItems) {
        footnotesHtml = `
          <details class="jt-footnotes-box">
            <summary>📚 علمی حواشی و تخریج (${urNum(state.transcript.footnotes.length)} حوالہ جات)</summary>
            <ol class="jt-footnotes-list">${fnItems}</ol>
          </details>
        `;
      }
    }

    const resumePillHtml = hasTs
      ? `<div id="jtTrAutoScrollResumeBar" style="display:none; position:sticky; top:4px; z-index:8; margin:0 0 8px 0; text-align:center;">
           <button type="button" class="jt-pill-btn" onclick="resumeJtTranscriptAutoScrollNow()" style="background:var(--yt-emerald, #0a5c36); color:#fff; border:none; box-shadow:0 4px 14px rgba(0,0,0,0.22); font-size:0.78rem; padding:4px 14px;">
             ▶️ خودکار ہم آہنگ اسکرول فوری بحال کریں
           </button>
         </div>`
      : '';

    box.innerHTML = resumePillHtml + noticeHtml + rowsHtml + footnotesHtml;
    bindTranscriptBoxManualScrollCooldown(box);
    if (hasTs && state.lastObservedTimeSec > 0) {
      syncActiveTranscriptAndSubtitleCue(state.lastObservedTimeSec);
    }
  }

  function bindTranscriptBoxManualScrollCooldown(box) {
    if (!box || box.dataset.jtManualScrollBound) return;
    box.dataset.jtManualScrollBound = '1';
    const pauseAutoScrollBriefly = () => {
      if (state.isProgrammaticTranscriptScroll || !state.transcriptAutoScroll) return;
      state.manualScrollCooldownUntil = Date.now() + 8000;
      const bar = document.getElementById('jtTrAutoScrollResumeBar');
      if (bar) bar.style.display = 'block';
    };
    box.addEventListener('wheel', pauseAutoScrollBriefly, { passive: true });
    box.addEventListener('touchmove', pauseAutoScrollBriefly, { passive: true });
    box.addEventListener('pointerdown', ev => {
      // Detect user grabbing the scrollbar track
      const rect = box.getBoundingClientRect();
      if (ev.clientX <= rect.left + 20 || ev.clientX >= rect.right - 20) {
        pauseAutoScrollBriefly();
      }
    }, { passive: true });
  }

  window.resumeJtTranscriptAutoScrollNow = function () {
    state.manualScrollCooldownUntil = 0;
    state.transcriptAutoScroll = true;
    const btn = document.getElementById('jtTrAutoScrollBtn');
    if (btn) btn.classList.add('active');
    const bar = document.getElementById('jtTrAutoScrollResumeBar');
    if (bar) bar.style.display = 'none';
    syncActiveTranscriptAndSubtitleCue(state.lastObservedTimeSec || 0, true);
  };

  window.seekFromTranscriptSegment = function (sec) {
    if (sec === null || sec === undefined || !Number.isFinite(Number(sec))) return;
    const targetSec = Math.max(0, Number(sec));
    const c = core();
    state.lastObservedTimeSec = targetSec;
    _ytBaseCurSec = targetSec;
    _ytBasePerfMs = performance.now();
    if (state.audioOnlyActive) {
      const aud = document.getElementById('jtAuthorizedAudioEl');
      if (aud) aud.currentTime = targetSec;
    } else if (c && c.seekMainPlayerTo) {
      c.seekMainPlayerTo(targetSec);
    } else {
      const mainIfr = findMainStageYoutubeIframe();
      if (mainIfr) postYtWidgetMsg(mainIfr, { event: 'command', func: 'seekTo', args: [targetSec, true] });
    }
    syncActiveTranscriptAndSubtitleCue(targetSec, true);
    toast(`⏩ درس کے مقام ${formatMmSs(targetSec, true)} پر منتقل ہو گیا`);
  };

  function scrollRowInsideContainerOnly(box, row) {
    if (!box || !row) return;
    const boxRect = box.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const relativeTop = rowRect.top - boxRect.top + box.scrollTop;
    const targetScrollTop = Math.max(0, relativeTop - box.clientHeight * 0.30);
    state.isProgrammaticTranscriptScroll = true;
    if (typeof box.scrollTo === 'function') {
      box.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
    } else {
      box.scrollTop = targetScrollTop;
    }
    if (_progScrollClearTimer) clearTimeout(_progScrollClearTimer);
    _progScrollClearTimer = setTimeout(() => {
      state.isProgrammaticTranscriptScroll = false;
    }, 480);
  }

  function findActiveSegmentIndex(segs, curSec) {
    if (!Array.isArray(segs) || !segs.length) return -1;
    for (let i = 0; i < segs.length; i++) {
      const rawSt = segs[i].start_time !== undefined ? segs[i].start_time : segs[i].start_sec;
      if (rawSt === null || rawSt === undefined || !Number.isFinite(Number(rawSt))) continue;
      const st = Number(rawSt);
      const rawEn = segs[i].end_time !== undefined ? segs[i].end_time : null;
      const nextSt = (rawEn !== null && Number.isFinite(Number(rawEn)) && Number(rawEn) > st)
        ? Number(rawEn)
        : ((i + 1 < segs.length && Number.isFinite(Number(segs[i + 1].start_time))) ? Number(segs[i + 1].start_time) : (st + 12));
      if (curSec >= st && curSec < nextSt) {
        return i;
      }
    }
    return -1;
  }

  function syncActiveTranscriptAndSubtitleCue(curSec, forceScroll) {
    if (!state.transcript || !transcriptHasVerifiedTimestamps(state.transcript)) return;
    const segs = state.transcript.segments;
    const activeIdx = findActiveSegmentIndex(segs, curSec);
    const activeSeg = activeIdx >= 0 ? segs[activeIdx] : null;

    // Update live CC subtitle bar
    const bar = document.getElementById('jtSubtitleCaptionBar');
    if (bar && state.subtitlesMode !== 'off') {
      if (activeSeg) {
        const txt = state.subtitlesMode === 'ar'
          ? (activeSeg.content_ar || activeSeg.content_ur || activeSeg.content || '')
          : (activeSeg.content_ur || activeSeg.content || '');
        bar.textContent = txt;
        bar.classList.add('visible');
      } else {
        bar.textContent = '…';
      }
    }

    // Highlight active segment row in left-side transcript panel by exact `data-seg-idx` (sub-second safe!)
    const box = document.getElementById('jtTranscriptListBox');
    if (!box || activeIdx < 0) return;

    const now = Date.now();
    const inCooldown = !forceScroll && state.manualScrollCooldownUntil > now;
    const resumeBar = document.getElementById('jtTrAutoScrollResumeBar');
    if (resumeBar && !inCooldown && resumeBar.style.display !== 'none') {
      resumeBar.style.display = 'none';
    }

    const rows = box.querySelectorAll('.jt-transcript-seg[data-seg-idx]');
    let newlyActivated = null;
    rows.forEach(row => {
      const rIdx = Number(row.getAttribute('data-seg-idx'));
      const isMatch = rIdx === activeIdx;
      const wasActive = row.classList.contains('active-cue');
      row.classList.toggle('active-cue', isMatch);
      if (isMatch && (!wasActive || forceScroll)) {
        newlyActivated = row;
      }
    });

    if (newlyActivated && state.transcriptAutoScroll && !state.transcriptQuery && !inCooldown) {
      scrollRowInsideContainerOnly(box, newlyActivated);
    }
  }

  // Shorts / Reels `#shortSidePanel` (`تفریغ` tab) Live Synced Transcript Integration
  window.seekJtActiveShortTo = function (sec) {
    const target = Math.max(0, Number(sec) || 0);
    _shortCurSec = target;
    const shortModal = document.getElementById('ytReelsModal') || document.querySelector('.shorts-stage, #shortsStage, body.shorts-mode');
    if (shortModal) {
      const iframes = shortModal.querySelectorAll('iframe[src*="youtube.com/embed"], iframe[src*="youtube-nocookie.com/embed"]');
      iframes.forEach(ifr => postYtWidgetMsg(ifr, { event: 'command', func: 'seekTo', args: [target, true] }));
    }
    syncActiveShortTranscriptCue(target);
  };

  function syncActiveShortTranscriptCue(curSec) {
    if (!state.shortTranscript || !transcriptHasVerifiedTimestamps(state.shortTranscript)) return;
    const box = document.getElementById('jtShortTranscriptListBox');
    if (!box) return;
    const activeIdx = findActiveSegmentIndex(state.shortTranscript.segments, curSec);
    if (activeIdx < 0) return;
    let newlyActivated = null;
    box.querySelectorAll('.jt-transcript-seg[data-seg-idx]').forEach(row => {
      const isMatch = Number(row.getAttribute('data-seg-idx')) === activeIdx;
      const wasActive = row.classList.contains('active-cue');
      row.classList.toggle('active-cue', isMatch);
      if (isMatch && !wasActive) newlyActivated = row;
    });
    if (newlyActivated) scrollRowInsideContainerOnly(box, newlyActivated);
  }

  window.loadAndRenderJtShortTranscript = async function (videoOrYoutubeId, mountEl) {
    const yid = extractCleanYoutubeIdFromItem(videoOrYoutubeId);
    const targetBox =
      mountEl ||
      document.getElementById('shortTranscriptMount') ||
      document.querySelector('#shortSidePanel [data-short-pane="transcript"], #shortSidePanel .short-transcript-body');
    if (!targetBox || !yid) return;
    if (targetBox.dataset.renderedYtId === yid && state.shortYoutubeId === yid) return;
    targetBox.dataset.renderedYtId = yid;
    state.shortYoutubeId = yid;
    targetBox.innerHTML = '<div style="padding:16px; text-align:center; color:var(--yt-text-muted);">تفریغ لوڈ ہو رہی ہے...</div>';

    const c = core();
    const matchedItem =
      typeof videoOrYoutubeId === 'object' && videoOrYoutubeId
        ? videoOrYoutubeId
        : c && c.getAllItems
        ? c.getAllItems().find(x => x && (x.youtubeId === yid || x.id === videoOrYoutubeId))
        : null;
    const relPfx = window.__SJAHM_REL_PREFIX__ || '.';
    let loaded = null;
    if (!matchedItem || matchedItem.hasTranscript) {
      for (const u of [
        `${relPfx}/api/jamiat-tube/transcripts/${encodeURIComponent(yid)}.json`,
        `/api/jamiat-tube/transcripts/${encodeURIComponent(yid)}.json`
      ]) {
        try {
          const r = await fetch(u);
          if (r.ok) {
            loaded = await r.json();
            break;
          }
        } catch (_) {}
      }
    }
    state.shortTranscript = loaded;
    if (!loaded || !Array.isArray(loaded.segments) || !loaded.segments.length) {
      targetBox.innerHTML = '<div style="padding:18px; text-align:center; color:var(--yt-text-muted);">اس شارٹ/ریل کی تفریغ ابھی منسلک نہیں ہے۔</div>';
      return;
    }
    const hasTs = transcriptHasVerifiedTimestamps(loaded);
    const rows = loaded.segments
      .map((seg, idx) => {
        const txt = esc(seg.content_ur || seg.content || seg.content_ar || '');
        if (hasTs && seg.start_time !== null && seg.start_time !== undefined && Number.isFinite(Number(seg.start_time))) {
          const st = Number(seg.start_time);
          const ts = esc(seg.formatted_timestamp || formatMmSs(st, false));
          return `<div class="jt-transcript-seg" data-seg-idx="${idx}" onclick="seekJtActiveShortTo(${st})" style="cursor:pointer;">
            <span class="jt-seg-time">${ts}</span>
            <div style="flex:1; line-height:1.9;">${txt}</div>
          </div>`;
        }
        return `<div class="jt-transcript-seg untimed-block" data-seg-idx="${idx}">
          <span class="jt-seg-time untimed-pill">پیرا ${urNum(idx + 1)}</span>
          <div style="flex:1; line-height:1.9;">${txt}</div>
        </div>`;
      })
      .join('');
    targetBox.innerHTML = `<div id="jtShortTranscriptListBox" style="max-height:calc(100dvh - 180px); overflow-y:auto; position:relative; padding:6px;">${rows}</div>`;

    // Ensure active Short iframe has `listening` handshake attached so live time sync flows!
    document
      .querySelectorAll('#ytReelsModal iframe[src*="youtube"], .shorts-stage iframe[src*="youtube"], body.shorts-mode iframe[src*="youtube"]')
      .forEach((ifr, i) => ensureYoutubeIframeApiOriginAndHandshake(ifr, `itubeShort_${i}`));
  };

  function maybeHydrateOpenShortSideTranscript() {
    const panel = document.getElementById('shortSidePanel');
    if (!panel || (!panel.classList.contains('open') && panel.style.display === 'none')) return;
    const mount =
      document.getElementById('shortTranscriptMount') ||
      panel.querySelector('[data-short-pane="transcript"], .short-transcript-body');
    if (!mount) return;
    const yid =
      panel.getAttribute('data-yt-id') ||
      panel.getAttribute('data-video-id') ||
      mount.getAttribute('data-yt-id') ||
      '';
    if (yid) window.loadAndRenderJtShortTranscript(yid, mount);
  }

  window.downloadCurrentTranscriptVtt = function () {
    if (!state.transcript || !Array.isArray(state.transcript.segments) || !state.transcript.segments.length) {
      toast('اس درس کی تفریغ دستیاب نہیں');
      return;
    }
    if (!transcriptHasVerifiedTimestamps(state.transcript)) {
      toast('⚠️ اس درس کے متن میں مصدقہ وقت نشان (timestamps) موجود نہیں؛ فرضی VTT بنانے کے بجائے TXT یا MD ڈاؤن لوڈ کریں');
      return;
    }
    const toVttTime = s => {
      const sec = Math.max(0, Number(s) || 0);
      const hh = String(Math.floor(sec / 3600)).padStart(2, '0');
      const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
      const ss = String(Math.floor(sec % 60)).padStart(2, '0');
      const ms = String(Math.round((sec - Math.floor(sec)) * 1000)).padStart(3, '0');
      return `${hh}:${mm}:${ss}.${ms}`;
    };
    const lines = ['WEBVTT\n'];
    state.transcript.segments.forEach((seg, idx) => {
      if (seg.start_time === null || seg.start_time === undefined) return;
      const st = Number(seg.start_time || 0);
      const en = Number(seg.end_time || (st + 6));
      const txt = state.transcriptTrack === 'ar'
        ? (seg.content_ar || seg.content_ur || seg.content || '')
        : (seg.content_ur || seg.content || '');
      lines.push(`${idx + 1}\n${toVttTime(st)} --> ${toVttTime(en)}\n${txt}\n`);
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/vtt;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `jamiat-tube-${state.activeYoutubeId || 'lesson'}-${state.transcriptTrack}.vtt`;
    a.click();
  };

  // Workspace Sub-Tabs Switcher
  window.switchJtWorkspaceTab = function (paneKey) {
    document.querySelectorAll('[data-jt-ws-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-jt-ws-tab') === paneKey);
    });
    document.querySelectorAll('[data-jt-ws-pane]').forEach(pane => {
      pane.classList.toggle('active', pane.getAttribute('data-jt-ws-pane') === paneKey);
    });
  };

  // Timestamped Bookmarks, Notes, Timestamped Sharing & Scholarly Citation PNG Card
  window.addJtTimestampBookmark = function () {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const sec = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
    const labelInput = document.getElementById('jtBookmarkLabelInput');
    const label = ((labelInput && labelInput.value) || '').trim() || `مقامِ درس ${formatMmSs(sec, true)}`;

    const allBm = readLocal(JT_STORAGE.BOOKMARKS, []);
    allBm.unshift({
      id: `bm_${Date.now()}`,
      videoId: item.id,
      videoTitle: item.title,
      speaker: item.speaker || '',
      sec,
      label,
      createdAt: new Date().toISOString()
    });
    writeLocal(JT_STORAGE.BOOKMARKS, allBm);
    if (labelInput) labelInput.value = '';
    renderStudyBookmarksAndNotes();
    renderLibraryBookmarksSection();
    toast(`🔖 وقت ${formatMmSs(sec, true)} پر بک مارک محفوظ ہو گیا`);
  };

  window.removeJtBookmark = function (bmId) {
    const allBm = readLocal(JT_STORAGE.BOOKMARKS, []).filter(b => b.id !== bmId);
    writeLocal(JT_STORAGE.BOOKMARKS, allBm);
    renderStudyBookmarksAndNotes();
    renderLibraryBookmarksSection();
  };

  window.addJtTimestampNote = function () {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const sec = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
    const inp = document.getElementById('jtTimestampNoteInput');
    const tagSel = document.getElementById('jtTimestampNoteTag');
    const text = ((inp && inp.value) || '').trim();
    if (!text) {
      toast('براہِ کرم علمی نوٹ تحریر کریں');
      return;
    }
    const notesMap = readLocal(JT_STORAGE.STUDY_NOTES, {});
    if (!Array.isArray(notesMap[item.id])) notesMap[item.id] = [];
    notesMap[item.id].unshift({
      id: `nt_${Date.now()}`,
      sec,
      tag: (tagSel && tagSel.value) || 'علمی فائدہ',
      text,
      createdAt: new Date().toISOString()
    });
    writeLocal(JT_STORAGE.STUDY_NOTES, notesMap);
    if (inp) inp.value = '';
    renderStudyBookmarksAndNotes();
    toast(`📝 وقت [${formatMmSs(sec, true)}] کے ساتھ علمی نوٹ محفوظ ہو گیا`);
  };

  function renderStudyBookmarksAndNotes() {
    const bmBox = document.getElementById('jtVideoBookmarksList');
    const ntBox = document.getElementById('jtVideoTimestampNotesList');
    const vid = state.activeVideoId;
    if (bmBox) {
      const list = readLocal(JT_STORAGE.BOOKMARKS, []).filter(b => b.videoId === vid);
      bmBox.innerHTML = list.length === 0
        ? '<div style="font-size:0.83rem; color:var(--yt-text-muted);">اس درس میں ابھی کوئی بک مارک محفوظ نہیں۔</div>'
        : list.map(b => `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 10px; background:var(--yt-surface-2); border-radius:9px; margin-top:6px; font-size:0.86rem;">
              <a href="javascript:void(0)" onclick="seekFromTranscriptSegment(${b.sec})" style="color:var(--yt-emerald); font-weight:700; text-decoration:none;">
                <span class="jt-seg-time">${formatMmSs(b.sec, false)}</span> ${esc(b.label)}
              </a>
              <button type="button" class="jt-pill-btn" style="padding:2px 8px; color:#dc2626;" onclick="removeJtBookmark('${esc(b.id)}')"><i class="fas fa-times"></i></button>
            </div>
          `).join('');
    }
    if (ntBox) {
      const list = (readLocal(JT_STORAGE.STUDY_NOTES, {})[vid]) || [];
      ntBox.innerHTML = list.length === 0
        ? ''
        : list.map(n => `
            <div style="padding:8px 12px; background:var(--yt-surface-2); border-right:3px solid #c9a84c; border-radius:9px; margin-top:6px; font-size:0.86rem;">
              <a href="javascript:void(0)" onclick="seekFromTranscriptSegment(${n.sec})" class="jt-seg-time" style="text-decoration:none;">${formatMmSs(n.sec, false)}</a>
              <strong style="color:var(--yt-emerald); margin:0 6px;">[${esc(n.tag)}]</strong>
              <span>${esc(n.text)}</span>
            </div>
          `).join('');
    }
  }

  function buildTimestampedDeepLink(item, sec) {
    const u = new URL(window.location.href.split('#')[0]);
    u.searchParams.set('v', item.youtubeId || item.id);
    if (sec > 0) u.searchParams.set('t', String(Math.floor(sec)));
    return u.toString();
  }

  window.copyJtTimestampLink = function () {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const sec = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
    const link = buildTimestampedDeepLink(item, sec);
    navigator.clipboard.writeText(link).then(() => {
      toast(`🔗 وقت (${formatMmSs(sec, true)}) سمیت لنک کاپی ہو گیا`);
    });
  };

  window.shareJtTimestampWhatsApp = function () {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const sec = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
    const link = buildTimestampedDeepLink(item, sec);
    const text = `*${item.title}*\n🎙️ ${item.speaker || 'صوبائی جمعیت اہل حدیث ممبئی'}\n⏱️ مقامِ درس: ${formatMmSs(sec, false)}\n🔗 جمعیت ٹیوب پر اسی مقام سے سنیں:\n${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };

  window.copyJtScholarlyCitation = function () {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const sec = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
    const ytLink = item.youtubeId
      ? `https://youtu.be/${item.youtubeId}?t=${sec}`
      : buildTimestampedDeepLink(item, sec);
    const citation = `حوالہ درس: «${item.title}»، مقرر: ${item.speaker || 'علمائے صوبائی جمعیت اہل حدیث ممبئی'}، مقامِ استشہاد: [${formatMmSs(sec, false)}]، ناشر: جمعیت ٹیوب — صوبائی جمعیت اہلِ حدیث ممبئی (${OFFICIAL_CHANNEL_HANDLE})، ربط: ${ytLink}`;
    navigator.clipboard.writeText(citation).then(() => {
      toast('📜 وقت سمیت مکمل علمی حوالہ کاپی ہو گیا!');
    });
  };

  window.downloadJtCitationCardPng = function () {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const sec = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);

    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 1280, 720);
    grad.addColorStop(0, '#042214');
    grad.addColorStop(0.55, '#0a5c36');
    grad.addColorStop(1, '#063720');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1280, 720);

    ctx.strokeStyle = '#c9a84c';
    ctx.lineWidth = 5;
    ctx.strokeRect(34, 34, 1212, 652);

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('جمعیت ٹیوب • صوبائی جمعیت اہلِ حدیث ممبئی', 1200, 105);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px serif';
    const title = String(item.title || '').slice(0, 95);
    ctx.fillText(title, 1200, 230);

    ctx.fillStyle = '#a7f3d0';
    ctx.font = 'bold 32px serif';
    ctx.fillText(`🎙️ ${item.speaker || 'صوبائی جمعیت اہل حدیث ممبئی'}`, 1200, 320);

    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 28px monospace';
    ctx.fillText(`⏱️ مستند حوالہ مقام: [${formatMmSs(sec, false)}]`, 1200, 410);

    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '24px monospace';
    ctx.fillText(
      item.youtubeId ? `https://youtu.be/${item.youtubeId}?t=${sec}  |  ${OFFICIAL_CHANNEL_HANDLE}` : OFFICIAL_CHANNEL_HANDLE,
      70,
      635
    );

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `jamiat-tube-citation-${item.youtubeId || item.id}-${sec}s.png`;
    a.click();
    toast('🖼️ علمی حوالہ کارڈ (PNG) ڈاؤن لوڈ ہو گیا');
  };

  // Public Video Extras: Human-Reviewed Grounded Summary, Approved Comments, Authorized Audio & Social Extras
  async function loadPublicVideoExtras(videoId) {
    const sumBox = document.getElementById('jtPublicSummaryBox');
    const cmBox = document.getElementById('jtPublicCommentsList');
    try {
      const res = await apiFetchJson(`/api/jamiat-tube/public/video/${encodeURIComponent(videoId)}/extras`);
      if (res.ok) {
        state.videoExtras = {
          comments: res.data.comments || [],
          scholarlySummary: res.data.scholarlySummary || null,
          authorizedAudioUrl: res.data.authorizedAudioUrl || ''
        };
      } else {
        state.videoExtras = { comments: [], scholarlySummary: null, authorizedAudioUrl: '' };
      }
    } catch (_) {
      state.videoExtras = { comments: [], scholarlySummary: null, authorizedAudioUrl: '' };
    }

    const c = core();
    const curItem = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (curItem && curItem.id === videoId) {
      if (state.videoExtras.authorizedAudioUrl) {
        curItem.authorizedAudioUrl = state.videoExtras.authorizedAudioUrl;
        curItem.hasAuthorizedAudio = true;
      }
      updateAudioOnlyButtonState(curItem);
    }

    if (window.onJamiatTubeExtrasLoaded) {
      window.onJamiatTubeExtrasLoaded(videoId);
    }

    if (sumBox) {
      const sm = state.videoExtras.scholarlySummary;
      if (!sm) {
        sumBox.innerHTML = `
          <div style="padding:18px; background:var(--yt-surface-2); border-radius:12px; color:var(--yt-text-sub); font-size:0.88rem;">
            <i class="fas fa-user-check" style="color:var(--yt-emerald);"></i>
            ضابطہ: جمعیت ٹیوب پر خودکار علمی خلاصے اور سوالات کے جوابات صرف <strong>اصل درس کے ٹائم اسٹیمپ حوالے اور مجاز علمی/انسانی مراجعے</strong> کے بعد شائع کیے جاتے ہیں۔ اس درس کا مراجعہ شدہ خلاصہ ابھی شائع نہیں ہوا۔
            ${state.user && state.user.role === 'media_admin' ? `
              <div style="margin-top:8px;">
                <button type="button" class="jt-pill-btn" onclick="openAdminModerationModal('summaries')">
                  <i class="fas fa-edit"></i> اسٹوڈیو میں خلاصہ تیار و مراجعہ کریں
                </button>
              </div>
            ` : ''}
          </div>
        `;
      } else {
        sumBox.innerHTML = `
          <div style="padding:15px; background:rgba(10,92,54,0.06); border:1px solid rgba(10,92,54,0.28); border-radius:13px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
              <span class="jt-badge published"><i class="fas fa-check-circle"></i> مراجعہ شدہ علمی خلاصہ (مراجعہ: ${esc(sm.reviewedByName || 'میڈیا ایڈمن')})</span>
            </div>
            <p style="margin:0 0 10px 0; line-height:1.85;">${esc(sm.summaryUr)}</p>
            ${Array.isArray(sm.citations) && sm.citations.length ? `
              <div style="margin-top:8px;">
                <strong>اصل درس کے حوالہ جات (کلک کر کے متعلقہ مقام سنیں):</strong>
                <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:5px;">
                  ${sm.citations.map(ct => `
                    <button type="button" class="jt-pill-btn" onclick="seekFromTranscriptSegment(${Number(ct.startSec || 0)})">
                      <span class="jt-seg-time">${esc(ct.timestamp || '0:00')}</span> ${esc((ct.excerpt || '').slice(0, 55))}
                    </button>
                  `).join('')}
                </div>
              </div>
            ` : ''}
            ${Array.isArray(sm.qa) && sm.qa.length ? `
              <div style="margin-top:12px; border-top:1px solid var(--yt-border); padding-top:10px;">
                <strong>مستند سوال و جواب:</strong>
                ${sm.qa.map(q => `
                  <div style="margin-top:6px; font-size:0.88rem;">
                    <div style="font-weight:700; color:var(--yt-emerald);">سوال: ${esc(q.question)}</div>
                    <div>جواب: ${esc(q.answer)} <a href="javascript:void(0)" onclick="seekFromTranscriptSegment(${Number(q.startSec || 0)})">[مقام ${esc(q.timestamp || '0:00')}]</a></div>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        `;
      }
    }

    if (cmBox) {
      const list = state.videoExtras.comments || [];
      cmBox.innerHTML = list.length === 0
        ? '<div style="font-size:0.84rem; color:var(--yt-text-muted);">ابھی کوئی منظور شدہ تبصرہ موجود نہیں۔</div>'
        : list.map(cm => `
            <div style="padding:9px 12px; background:var(--yt-surface-2); border-radius:10px; margin-top:7px; font-size:0.88rem;">
              <div style="display:flex; justify-content:space-between;">
                <strong>${esc(cm.authorName)}</strong>
                ${cm.timestampSec > 0 ? `<a href="javascript:void(0)" onclick="seekFromTranscriptSegment(${cm.timestampSec})" class="jt-seg-time">${formatMmSs(cm.timestampSec, false)}</a>` : ''}
              </div>
              <div style="margin-top:3px;">${esc(cm.body)}</div>
            </div>
          `).join('');
    }
  }

  window.submitJtViewerComment = async function (ev) {
    ev.preventDefault();
    if (!state.activeVideoId) return;
    const nameEl = document.getElementById('jtCommentAuthorInput');
    const bodyEl = document.getElementById('jtCommentBodyInput');
    const body = (bodyEl ? bodyEl.value : '').trim();
    if (!body) {
      toast('براہِ کرم تبصرہ درج کریں');
      return;
    }
    const c = core();
    const sec = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
    const res = await apiFetchJson('/api/jamiat-tube/public/comments', {
      method: 'POST',
      body: {
        video_id: state.activeVideoId,
        author_name: (nameEl ? nameEl.value : '').trim() || 'طالبِ علم',
        timestamp_sec: sec,
        body
      }
    });
    if (res.ok) {
      if (bodyEl) bodyEl.value = '';
      toast(res.data.message || 'تبصرہ ایڈمن کی نگرانی کے لیے ارسال ہو گیا');
    } else {
      toast(res.data.message || 'تبصرہ محفوظ نہ ہو سکا');
    }
  };

  window.submitJtViewerReport = async function (ev) {
    ev.preventDefault();
    if (!state.activeVideoId) return;
    const typeEl = document.getElementById('jtReportTypeSelect');
    const detEl = document.getElementById('jtReportDetailsInput');
    const details = (detEl ? detEl.value : '').trim();
    if (!details) {
      toast('براہِ کرم مسئلے کی وضاحت لکھیں');
      return;
    }
    const res = await apiFetchJson('/api/jamiat-tube/public/reports', {
      method: 'POST',
      body: {
        video_id: state.activeVideoId,
        issue_type: (typeEl ? typeEl.value : 'تکنیکی یا صوتی مسئلہ'),
        details
      }
    });
    if (res.ok) {
      if (detEl) detEl.value = '';
      toast(res.data.message || 'رپورٹ میڈیا ایڈمن کو ارسال کر دی گئی');
    }
  };

  // ==========================================================================
  // 7. LIVE BROADCASTS («لائیو نشریات») & STRUCTURED LEARNING TRACKS («تعلیمی ترتیب»)
  // ==========================================================================

  window.renderJtLiveBroadcastsTab = function () {
    const grid = document.getElementById('jtLiveBroadcastsGrid');
    const badge = document.getElementById('tabBadgeLive');
    const c = core();
    if (!c || !c.getAllItems) return;

    const all = c.getAllItems().filter(v => !v.isReel && v.type !== 'playlist_item');
    const liveMatches = all.filter(v => /لائیو|live|کانفرنس|اجلاس|خطبہ جمعہ|خطبۂ جمعہ|درسِ حدیث|سیمینار/i.test(`${v.title || ''} ${v.category || ''}`));
    if (badge) badge.textContent = urNum(liveMatches.length);
    if (!grid) return;

    grid.innerHTML = liveMatches.slice(0, 24).map(v => c.buildStandardVideoCardHtml(v)).join('');
  };

  const LEARNING_TRACKS_DEF = [
    {
      id: 'track-aqeedah',
      title: 'مسار العقیدۃ والتوحید (منہجِ سلف کی بنیادی تعلیم)',
      desc: 'کتاب التوحید، القواعد الاربع، اصل السنۃ اور العقیدۃ الواسطیہ کے مستند سلسلہ وار دروس',
      matchRe: /توحید|عقیدہ|واسطیہ|قواعد الاربع|اصل السنۃ|منہج/i
    },
    {
      id: 'track-tafseer',
      title: 'مسار التفسیر وعلوم القرآن',
      desc: 'تفسیر سورۃ الفاتحہ، سورۃ الحجرات اور تدبرِ قرآن کے منتخب علمی دروس',
      matchRe: /تفسیر|قرآن|فاتحہ|حجرات/i
    },
    {
      id: 'track-hadith-fiqh',
      title: 'مسار الحدیث والفقہ والعبادات',
      desc: 'شرح حدیثِ جبریل، نمازِ نبوی ﷺ، احکامِ صیام، زکوٰۃ اور حج و عمرہ کے دروس',
      matchRe: /حدیث|نماز|صلاۃ|رمضان|صیام|زکوٰۃ|حج|فقہ/i
    },
    {
      id: 'track-adab-tazkiyah',
      title: 'مسار الآداب وتزکیۃ النفس وطلب العلم',
      desc: 'تعظیمِ علم، حلیۃ طالب العلم، تقویٰ اور اصلاحِ معاشرہ کا تربیتی نصاب',
      matchRe: /طالب العلم|تعظیم العلم|تزکیہ|اخلاق|تقویٰ|تربیت/i
    }
  ];

  window.toggleLearningTrackLessonDone = function (videoId) {
    const done = readLocal(JT_STORAGE.TRACK_COMPLETED, []);
    const next = done.includes(videoId) ? done.filter(x => x !== videoId) : [...done, videoId];
    writeLocal(JT_STORAGE.TRACK_COMPLETED, next);
    window.renderJtLearningTracksTab();
  };

  window.renderJtLearningTracksTab = function () {
    const container = document.getElementById('jtLearningTracksContainer');
    const badge = document.getElementById('tabBadgeTracks');
    if (badge) badge.textContent = urNum(LEARNING_TRACKS_DEF.length);
    const c = core();
    if (!container || !c || !c.getAllItems) return;

    const std = c.getAllItems().filter(v => !v.isReel && v.type !== 'playlist_item');
    const doneSet = new Set(readLocal(JT_STORAGE.TRACK_COMPLETED, []));

    container.innerHTML = LEARNING_TRACKS_DEF.map(tr => {
      const lessons = std.filter(v => tr.matchRe.test(`${v.title || ''} ${v.category || ''} ${v.seriesPlaylistTitle || ''}`)).slice(0, 6);
      const completedCount = lessons.filter(l => doneSet.has(l.id)).length;
      const pct = lessons.length > 0 ? Math.round((completedCount / lessons.length) * 100) : 0;
      const nextLesson = lessons.find(l => !doneSet.has(l.id)) || lessons[0];

      return `
        <div class="jt-track-card">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <span class="jt-badge published">تعلیمی مسار</span>
              <span style="font-size:0.82rem; font-weight:700; color:var(--yt-emerald);">تکمیل: ${urNum(completedCount)} / ${urNum(lessons.length)} (${urNum(pct)}٪)</span>
            </div>
            <h3 style="margin:8px 0 4px 0; font-size:1.15rem;">${esc(tr.title)}</h3>
            <p style="margin:0; font-size:0.86rem; color:var(--yt-text-sub);">${esc(tr.desc)}</p>
          </div>
          <div class="jt-progress-bar-outer" style="margin:2px 0;">
            <div class="jt-progress-bar-inner" style="width:${pct}%;"></div>
          </div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            ${lessons.map((l, idx) => {
              const isDone = doneSet.has(l.id);
              return `
                <div class="jt-track-step">
                  <label style="display:flex; align-items:center; gap:8px; cursor:pointer; flex:1; min-width:0;">
                    <input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleLearningTrackLessonDone('${esc(l.id)}')" style="accent-color:#0a5c36;" />
                    <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><strong>درس ${urNum(idx + 1)}:</strong> ${esc(l.title)}</span>
                  </label>
                  <button type="button" class="jt-pill-btn" style="padding:3px 10px;" onclick="playYtItem('${esc(l.id)}')">
                    <i class="fas fa-play"></i> سنیں
                  </button>
                </div>
              `;
            }).join('')}
          </div>
          ${nextLesson ? `
            <button type="button" class="yt-create-btn" style="justify-content:center; padding:8px 16px; font-size:0.88rem;" onclick="playYtItem('${esc(nextLesson.id)}')">
              <i class="fas fa-graduation-cap"></i> اگلا مقررہ درس شروع کریں
            </button>
          ` : ''}
        </div>
      `;
    }).join('');
  };

  function renderLibraryBookmarksSection() {
    const box = document.getElementById('jtLibraryBookmarksList');
    if (!box) return;
    const list = readLocal(JT_STORAGE.BOOKMARKS, []);
    if (!list.length) {
      box.innerHTML = '<div style="padding:18px; color:var(--yt-text-muted); font-size:0.88rem;">ابھی کوئی وقت کے ساتھ بک مارک محفوظ نہیں کیا گیا۔</div>';
      return;
    }
    box.innerHTML = list.map(b => `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:10px 14px; background:var(--yt-surface); border:1px solid var(--yt-border); border-radius:12px; margin-bottom:8px;">
        <div style="cursor:pointer;" onclick="playYtItem('${esc(b.videoId)}', ${b.sec})">
          <span class="jt-seg-time">${formatMmSs(b.sec, false)}</span>
          <strong style="margin-right:8px;">${esc(b.label)}</strong>
          <span style="color:var(--yt-text-sub); font-size:0.84rem;">— ${esc(b.videoTitle)}</span>
        </div>
        <button type="button" class="jt-pill-btn" style="color:#dc2626;" onclick="removeJtBookmark('${esc(b.id)}')"><i class="fas fa-trash-alt"></i></button>
      </div>
    `).join('');
  }

  // Deep-link `?v=<youtubeId_or_id>&t=<sec>`, `?clip=<clip_id>` & `#studio-admin` auto-open on page load
  function handleInitialDeepLinks() {
    const params = new URLSearchParams(window.location.search);
    const clipParam = (params.get('clip') || '').trim();
    const vParam = (params.get('v') || '').trim();
    const tParam = Math.max(0, parseInt(params.get('t') || '0', 10) || 0);
    const c = core();

    if (clipParam && window.openJtSharedClipById) {
      window.openJtSharedClipById(clipParam);
    } else if (vParam && c && c.getAllItems) {
      const target = c.getAllItems().find(x => x.id === vParam || x.youtubeId === vParam);
      if (target) {
        if (target.isReel && c.openReelViewerById) {
          c.openReelViewerById(target.id);
        } else if (window.playYtItem) {
          window.playYtItem(target.id, tParam);
        }
      }
    }

    if (window.location.hash === '#studio-admin' || params.get('studio') === 'admin') {
      setTimeout(() => window.openAdminModerationModal('submissions'), 250);
    } else if (window.location.hash === '#my-videos') {
      setTimeout(() => window.openScholarMyVideosModal('all'), 250);
    } else if (window.location.hash === '#scholar-register' || params.get('onboarding') === 'register') {
      setTimeout(() => window.openJtAuthModal(null, 'register'), 250);
    }
  }

  window.JamiatTubeEngineAPI = {
    state,
    JT_STORAGE,
    OFFICIAL_CHANNEL_ID,
    OFFICIAL_CHANNEL_HANDLE,
    apiFetchJson,
    uploadFileResumable,
    getAuthHeaders,
    loadServerHealthAndSession,
    refreshNotificationsSilent,
    renderAuthAndNotificationHeader,
    loadAndRenderScholarPanel,
    renderAdminPanelUi,
    buildAdminSectionHeaderTabs,
    updateAudioOnlyButtonState,
    renderTranscriptSegments,
    loadTranscriptForVideo,
    loadPublicVideoExtras,
    renderStudyBookmarksAndNotes,
    renderLibraryBookmarksSection,
    formatMmSs,
    formatIsoDateTimeUr,
    urNum,
    esc,
    toast,
    readLocal,
    writeLocal,
    normalizeSearch,
    expandTokenVariants,
    matchesDiacriticAware,
    syncMediaSessionForAudio,
    transcriptHasVerifiedTimestamps,
    resolveVerifiedAudioInfo,
    setAfterLoginCallback: function (cb) { _afterLoginCallback = typeof cb === 'function' ? cb : null; },
    consumeAfterLoginCallback: function () {
      const cb = _afterLoginCallback;
      _afterLoginCallback = null;
      return cb;
    }
  };

  // Initialize Engine once DOM & Core Gallery are ready
  function bootJamiatTubeEngine() {
    window.renderJtLiveBroadcastsTab();
    window.renderJtLearningTracksTab();
    renderLibraryBookmarksSection();
    const trInp = document.getElementById('jtTranscriptSearchInput');
    if (trInp && !trInp.dataset.imeBound) {
      trInp.dataset.imeBound = '1';
      trInp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          if (ev.isComposing || ev.keyCode === 229) return;
          window.onJtTranscriptSearchInput(trInp.value);
          window.scrollToFirstTranscriptMatch();
        }
      });
    }
    loadServerHealthAndSession().then(() => {
      if (window.onJamiatTubeEngineBooted) {
        window.onJamiatTubeEngineBooted();
      }
      handleInitialDeepLinks();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootJamiatTubeEngine);
  } else {
    setTimeout(bootJamiatTubeEngine, 0);
  }
})();
