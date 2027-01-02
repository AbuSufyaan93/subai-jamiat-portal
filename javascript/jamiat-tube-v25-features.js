/**
 * ============================================================================
 * جمعیت ٹیوب (JAMIAT TUBE v25) — UNIFIED 3-PROJECT FEATURE & ONBOARDING ENGINE
 * Subai Jamiat Ahle Hadees Mumbai (@SubaiJamiatAhleHadeesMumbai)
 *
 * Unifies:
 *  1) Jamiat Tube — Official @SubaiJamiatAhleHadeesMumbai governance & RBAC
 *  2) Salafi Tube — Scholar onboarding, 4-point Manhaj audit, Clip Cutter,
 *     Fawa'id Wall, Timestamped Istifta Q&A, Community Announcements & Polls,
 *     Interactive Course Quizzes & Certificates, Custom Playlists, Pause History,
 *     Sleep Timer, Command Palette (Ctrl+K), and Admin JSON Governance Backup
 *  3) Faqih Tube — Cross-catalog FTS5 spoken transcript search (843 lessons /
 *     10,468 segments), SRT/VTT/MD/TXT/JSON/Book-Print exports, Inline Admin
 *     Segment Proofreader, Separate Authorized Audio Attachment & Audio Hub,
 *     Study Focus Mode, and Al-Kunnashah Global Scholarly Research Notebook.
 * ============================================================================
 */
(function () {
  'use strict';

  const V25_STORAGE = {
    PAUSE_HISTORY: 'jt_pause_watch_history_v25',
    USER_PLAYLISTS: 'jt_custom_study_playlists_v25',
    SAVED_CLIPS: 'jt_saved_clips_local_v25',
    QUIZ_CERTS: 'jt_earned_course_certs_v25',
    POLL_VOTER_KEY: 'jt_poll_voter_anon_v25'
  };

  let _sleepTimerId = null;
  let _sleepRemainingSec = 0;
  let _staticSpokenSegmentsCache = null;
  let _globalSearchDebounce = null;
  let _attachAudioTargetItem = null;
  let _coursesCache = [];
  let _adminScholarFilter = 'all';
  let _adminScholarSearch = '';
  let _lastRecoveryRequestCode = '';

  function eng() {
    return window.JamiatTubeEngineAPI || null;
  }

  function core() {
    return window.JamiatTubeCore || null;
  }

  function esc(s) {
    const e = eng();
    if (e && e.esc) return e.esc(s);
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function urNum(v) {
    const e = eng();
    if (e && e.urNum) return e.urNum(v);
    return String(v === undefined || v === null ? '' : v).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
  }

  function toast(m) {
    const e = eng();
    if (e && e.toast) e.toast(m);
    else if (window.showYtToast) window.showYtToast(m);
  }

  function fmtTime(sec, urdu) {
    const e = eng();
    if (e && e.formatMmSs) return e.formatMmSs(sec, urdu);
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    const raw = `${m < 10 ? '0' + m : m}:${r < 10 ? '0' + r : r}`;
    return urdu ? urNum(raw) : raw;
  }

  function readLocal(k, fb) {
    const e = eng();
    if (e && e.readLocal) return e.readLocal(k, fb);
    try {
      const r = localStorage.getItem(k);
      return r ? JSON.parse(r) : fb;
    } catch (_) {
      return fb;
    }
  }

  function writeLocal(k, v) {
    const e = eng();
    if (e && e.writeLocal) return e.writeLocal(k, v);
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (_) {}
  }

  async function apiJson(path, opts) {
    const e = eng();
    if (e && e.apiFetchJson) return e.apiFetchJson(path, opts);
    const resp = await fetch(path, opts);
    const data = await resp.json().catch(() => ({}));
    return { status: resp.status, ok: resp.ok && data.ok !== false, data };
  }

  function getOrCreateAnonVoterKey() {
    let key = localStorage.getItem(V25_STORAGE.POLL_VOTER_KEY);
    if (!key) {
      key = `vtr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      try { localStorage.setItem(V25_STORAGE.POLL_VOTER_KEY, key); } catch (_) {}
    }
    return key;
  }

  // ==========================================================================
  // 1. MODERN WEB GUIDANCE: INTERACTION-AWARE ARIA VALIDATION & ESCAPE DIALOGS
  // ==========================================================================

  function initModernFormAccessibility() {
    document.addEventListener('blur', function (ev) {
      const t = ev.target;
      if (!t || !t.matches || !t.matches('.jt-modern-form input, .jt-modern-form textarea, .jt-modern-form select')) return;
      t.dataset.interacted = 'true';
      if (typeof t.checkValidity === 'function') {
        t.setAttribute('aria-invalid', t.checkValidity() ? 'false' : 'true');
      }
    }, true);

    document.addEventListener('input', function (ev) {
      const t = ev.target;
      if (!t || !t.dataset || t.dataset.interacted !== 'true') return;
      if (typeof t.checkValidity === 'function') {
        t.setAttribute('aria-invalid', t.checkValidity() ? 'false' : 'true');
      }
    }, true);
  }

  // ==========================================================================
  // 2. 3-TAB SCHOLAR ONBOARDING, REGISTRATION & PASSWORD RECOVERY (PROMPT §2)
  // ==========================================================================

  window.switchJtOnboardTab = function (tabKey) {
    const key = ['register', 'login', 'recover'].includes(tabKey) ? tabKey : 'login';
    document.querySelectorAll('[data-onboard-tab]').forEach(btn => {
      const active = btn.getAttribute('data-onboard-tab') === key;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('[data-onboard-pane]').forEach(pane => {
      pane.classList.toggle('active', pane.getAttribute('data-onboard-pane') === key);
    });
  };

  window.submitJtScholarRegistration = async function (ev) {
    ev.preventDefault();
    const errBox = document.getElementById('jtRegErrorBox');
    const okBox = document.getElementById('jtRegSuccessBox');
    const btn = document.getElementById('jtRegSubmitBtn');
    if (errBox) errBox.style.display = 'none';
    if (okBox) okBox.style.display = 'none';

    const val = id => ((document.getElementById(id) || {}).value || '').trim();
    const pledge = Boolean((document.getElementById('jtRegManhajPledge') || {}).checked);

    const payload = {
      full_name_ur: val('jtRegFullNameUr'),
      full_name_en: val('jtRegFullNameEn'),
      father_or_kunyah: val('jtRegCanonicalName'),
      username: val('jtRegUsername'),
      password: (document.getElementById('jtRegPassword') || {}).value || '',
      email: val('jtRegEmail'),
      phone_whatsapp: val('jtRegPhone'),
      city_state: val('jtRegCity'),
      country: 'ہندوستان',
      jamiah_alma_mater: val('jtRegAlmaMater'),
      graduation_year: val('jtRegGradYear'),
      degrees_sanad: val('jtRegDegreeSanad'),
      mashayikh_tazkiyah: val('jtRegTazkiyah'),
      specialization: val('jtRegSpecialization'),
      institution_name: val('jtRegInstitution'),
      designation: val('jtRegDesignation'),
      bio_ur: val('jtRegBioUr'),
      manhaj_pledge_accepted: pledge
    };

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> رجسٹریشن محفوظ ہو رہی ہے...';
    }

    try {
      const res = await apiJson('/api/jamiat-tube/auth/scholar-register', {
        method: 'POST',
        body: payload
      });
      if (!res.ok) {
        if (errBox) {
          errBox.textContent = res.data.message || 'رجسٹریشن جمع کرنے میں خرابی پیش آئی۔';
          errBox.style.display = 'block';
        }
        return;
      }

      const e = eng();
      if (e) {
        e.state.user = res.data.user;
        e.state.token = res.data.token || '';
        if (e.state.token) {
          sessionStorage.setItem(e.JT_STORAGE.AUTH_TOKEN, e.state.token);
        }
        e.consumeAfterLoginCallback(); // Never jump into Upload Studio before Media Admin verification!
        await e.refreshNotificationsSilent();
        e.renderAuthAndNotificationHeader();
      }

      const form = document.getElementById('jtScholarRegisterForm');
      if (form) form.reset();
      if (window.closeJtAuthModal) window.closeJtAuthModal();
      toast(res.data.message || 'الحمد للہ! رجسٹریشن جمع ہو گئی — میڈیا ایڈمن کی تصدیق کے بعد منفرد عالم آئی ڈی جاری ہو گی۔');
      if (window.openScholarMyVideosModal) {
        await window.openScholarMyVideosModal('profile');
      }
    } catch (_) {
      if (errBox) {
        errBox.textContent = 'سرور سے رابطہ ممکن نہ ہو سکا؛ براہِ کرم دوبارہ کوشش کریں۔';
        errBox.style.display = 'block';
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-paper-plane"></i> رجسٹریشن برائے تصدیق جمع کریں';
      }
    }
  };

  window.submitJtPasswordRecoveryRequest = async function (ev) {
    ev.preventDefault();
    const msgBox = document.getElementById('jtRecoverMsgBox');
    const btn = document.getElementById('jtRecReqBtn');
    const identifier = ((document.getElementById('jtRecIdentifier') || {}).value || '').trim();
    const phone_or_email_verify = ((document.getElementById('jtRecContact') || {}).value || '').trim();

    if (btn) btn.disabled = true;
    try {
      const res = await apiJson('/api/jamiat-tube/auth/password-recovery/request', {
        method: 'POST',
        body: { identifier, phone_or_email_verify }
      });
      if (msgBox) {
        msgBox.style.display = 'block';
        msgBox.style.background = res.ok ? '#dcfce7' : '#fee2e2';
        msgBox.style.color = res.ok ? '#14532d' : '#991b1b';
        msgBox.style.border = `1px solid ${res.ok ? '#86efac' : '#fca5a5'}`;
        if (res.ok && res.data.recoveryToken && res.data.requestCode) {
          _lastRecoveryRequestCode = res.data.requestCode;
          const combinedCode = `${res.data.requestCode}:${res.data.recoveryToken}`;
          msgBox.innerHTML = `
            <div><strong><i class="fas fa-check-circle"></i> شناخت اور رابطہ تصدیق ہو گیا!</strong></div>
            <div style="margin-top:4px;">آپ کا وقتی بازیابی کوڈ: <code style="font-weight:800; background:#fff; padding:2px 8px; border-radius:6px;" dir="ltr">${esc(combinedCode)}</code> (نیچے مرحلہ ۲ میں خودکار درج کر دیا گیا ہے — ۲۰ منٹ تک کارآمد)۔</div>
          `;
          const tokInp = document.getElementById('jtRecTokenInput');
          if (tokInp) tokInp.value = combinedCode;
          const pwInp = document.getElementById('jtRecNewPassword');
          if (pwInp) pwInp.focus();
        } else {
          if (res.ok && res.data.requestCode) _lastRecoveryRequestCode = res.data.requestCode;
          msgBox.textContent = res.data.message || 'درخواست پر کارروائی مکمل نہ ہو سکی۔';
        }
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.submitJtPasswordRecoveryReset = async function (ev) {
    ev.preventDefault();
    const msgBox = document.getElementById('jtRecoverMsgBox');
    const btn = document.getElementById('jtRecResetBtn');
    const rawCode = ((document.getElementById('jtRecTokenInput') || {}).value || '').trim();
    const new_password = ((document.getElementById('jtRecNewPassword') || {}).value || '');

    let request_code = _lastRecoveryRequestCode;
    let recovery_token = rawCode;
    if (rawCode.includes(':')) {
      const parts = rawCode.split(':');
      request_code = (parts[0] || '').trim();
      recovery_token = (parts[1] || '').trim();
    }

    if (btn) btn.disabled = true;
    try {
      const res = await apiJson('/api/jamiat-tube/auth/password-recovery/reset', {
        method: 'POST',
        body: { request_code, recovery_token, new_password }
      });
      if (!res.ok) {
        if (msgBox) {
          msgBox.style.display = 'block';
          msgBox.style.background = '#fee2e2';
          msgBox.style.color = '#991b1b';
          msgBox.textContent = res.data.message || 'بازیابی کوڈ درست نہیں یا مدت ختم ہو چکی ہے۔';
        }
        return;
      }
      toast(res.data.message || 'پاس ورڈ کامیابی سے تبدیل ہو گیا — اب لاگ اِن کریں');
      const recId = ((document.getElementById('jtRecIdentifier') || {}).value || '').trim();
      const loginId = document.getElementById('jtAuthUsername');
      if (loginId && recId) loginId.value = recId;
      const tokInp = document.getElementById('jtRecTokenInput');
      const pwInp = document.getElementById('jtRecNewPassword');
      if (tokInp) tokInp.value = '';
      if (pwInp) pwInp.value = '';
      window.switchJtOnboardTab('login');
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  // ==========================================================================
  // 3. PERSONAL SCHOLAR PROFILE, CREDENTIALS & ISTIFTA DESK (PROMPT §2)
  // ==========================================================================

  window.renderJtScholarProfileTab = async function (container, identityBannerHtml, fiveTabsHtml) {
    if (!container) return;
    const [profRes, istRes] = await Promise.all([
      apiJson('/api/jamiat-tube/scholar/profile'),
      apiJson('/api/jamiat-tube/istifta?status=open')
    ]);

    if (!profRes.ok || !profRes.data.user) {
      container.innerHTML = `${identityBannerHtml}${fiveTabsHtml}<div style="padding:22px; color:#dc2626;">پروفائل لوڈ کرنے میں خرابی پیش آئی۔</div>`;
      return;
    }

    const u = profRes.data.user;
    const p = profRes.data.profile || {};
    const stats = profRes.data.stats || {};
    const isVerified = u.role === 'media_admin' || u.verification_status === 'verified';
    const openIstifta = (istRes.ok && Array.isArray(istRes.data.items)) ? istRes.data.items : [];

    container.innerHTML = `
      ${identityBannerHtml}
      ${fiveTabsHtml}

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:16px; margin-top:12px;">
        <!-- Verification Status & Permissions Card -->
        <div style="background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:15px; padding:16px;">
          <h4 style="margin:0 0 10px 0; color:var(--yt-emerald);"><i class="fas fa-shield-alt"></i> تصدیقی حیثیت اور اسٹوڈیو اختیارات</h4>
          <div style="font-size:0.9rem; line-height:1.9;">
            <div><strong>منفرد عالم صارف آئی ڈی:</strong> <code style="font-weight:800; color:var(--yt-emerald);">${esc(u.unique_scholar_id || 'میڈیا ایڈمن کی منظوری کے بعد جاری ہو گا')}</code></div>
            ${p.application_code ? `<div><strong>درخواست کوڈ:</strong> <code dir="ltr">${esc(p.application_code)}</code></div>` : ''}
            <div><strong>صارف نام (Username):</strong> <span dir="ltr">${esc(u.username)}</span></div>
            <div><strong>موجودہ تصدیقی حیثیت:</strong> <span class="jt-badge ${isVerified ? 'published' : (u.verification_status === 'rejected' ? 'rejected' : 'under_review')}">${esc(p.verification_status_ur || (isVerified ? 'تصدیق شدہ و مجاز' : 'زیرِ تصدیق'))}</span></div>
            <div style="margin-top:6px;">
              <strong>تفویض شدہ اختیارات:</strong>
              <span class="jt-badge ${isVerified && u.can_upload_video ? 'published' : 'rejected'}" style="margin:2px;">🎬 ویڈیو اپلوڈ: ${isVerified && u.can_upload_video ? 'فعال' : 'غیر فعال'}</span>
              <span class="jt-badge ${isVerified && u.can_upload_reel ? 'published' : 'rejected'}" style="margin:2px;">📱 ریل اپلوڈ: ${isVerified && u.can_upload_reel ? 'فعال' : 'غیر فعال'}</span>
              <span class="jt-badge ${isVerified && u.can_attach_audio ? 'published' : 'rejected'}" style="margin:2px;">🎧 مجاز آڈیو: ${isVerified && u.can_attach_audio ? 'فعال' : 'غیر فعال'}</span>
            </div>
            <div style="margin-top:8px; font-size:0.84rem; color:var(--yt-text-sub);">
              مجموعی درخواستیں: <strong>${urNum(stats.totalSubmissions || 0)}</strong> (زیرِ جائزہ: ${urNum(stats.underReviewSubmissions || 0)} • شائع شدہ: ${urNum(stats.publishedSubmissions || 0)})
            </div>
          </div>

          ${p.verification_notes ? `
            <div class="${u.verification_status === 'rejected' ? 'jt-rejection-callout' : 'jt-publish-error-callout'}" style="margin-top:10px;">
              <strong>میڈیا ایڈمن کا نوٹ / ہدایت:</strong> ${esc(p.verification_notes)}
            </div>
          ` : ''}

          ${!isVerified ? `
            <div style="margin-top:10px; padding:10px 12px; border-radius:10px; background:rgba(201,168,76,0.14); font-size:0.84rem;">
              <i class="fas fa-info-circle" style="color:#92400e;"></i>
              ضابطے کے مطابق رجسٹریشن اور میڈیا ایڈمن کی تصدیق مکمل ہونے کے بعد ہی اپلوڈ اسٹوڈیو کھلتا ہے۔ آپ نیچے اپنی معلومات اپڈیٹ کر سکتے ہیں۔
            </div>
          ` : ''}
        </div>

        <!-- Editable Scholar Academic & Institutional Record Form -->
        <form onsubmit="saveJtScholarProfileForm(event)" style="background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:15px; padding:16px;">
          <h4 style="margin:0 0 10px 0; color:var(--yt-emerald);"><i class="fas fa-user-edit"></i> ذاتی، علمی و ادارتی کوائف میں ترمیم</h4>
          <div class="yt-form-grid">
            <div class="yt-form-group">
              <label>مکمل اردو نام</label>
              <input type="text" id="jtProfNameUr" class="yt-input" value="${esc(p.full_name_ur || u.display_name_ur || '')}" required />
            </div>
            <div class="yt-form-group">
              <label>انگریزی نام</label>
              <input type="text" id="jtProfNameEn" class="yt-input" dir="ltr" value="${esc(p.full_name_en || '')}" />
            </div>
          </div>
          <div class="yt-form-grid">
            <div class="yt-form-group">
              <label>مادرِ علمی / جامعہ</label>
              <input type="text" id="jtProfJamia" class="yt-input" value="${esc(p.jamiah_alma_mater || '')}" />
            </div>
            <div class="yt-form-group">
              <label>سند / ڈگری</label>
              <input type="text" id="jtProfDegree" class="yt-input" value="${esc(p.degrees_sanad || '')}" />
            </div>
          </div>
          <div class="yt-form-grid">
            <div class="yt-form-group">
              <label>ادارہ / مسجد / یونٹ اور منصب</label>
              <div style="display:flex; gap:6px;">
                <input type="text" id="jtProfInst" class="yt-input" value="${esc(p.institution_name || u.institution_name || '')}" placeholder="ادارہ" style="flex:1;" />
                <input type="text" id="jtProfDesig" class="yt-input" value="${esc(p.designation || u.designation || '')}" placeholder="منصب" style="max-width:130px;" />
              </div>
            </div>
            <div class="yt-form-group">
              <label>ای میل اور موبائل/واٹس ایپ</label>
              <div style="display:flex; gap:6px;">
                <input type="email" id="jtProfEmail" class="yt-input" dir="ltr" value="${esc(u.email || '')}" style="flex:1;" />
                <input type="text" id="jtProfPhone" class="yt-input" dir="ltr" value="${esc(u.phone_whatsapp || '')}" style="max-width:135px;" />
              </div>
            </div>
          </div>
          <div class="yt-form-grid">
            <div class="yt-form-group">
              <label>تزکیہ کنندہ ذمہ دار</label>
              <input type="text" id="jtProfTazkiyah" class="yt-input" value="${esc(p.mashayikh_tazkiyah || '')}" />
            </div>
            <div class="yt-form-group">
              <label>پاس ورڈ تبدیلی (موجودہ / نیا)</label>
              <div style="display:flex; gap:6px;">
                <input type="password" id="jtProfCurPass" class="yt-input" dir="ltr" placeholder="موجودہ" style="flex:1;" />
                <input type="password" id="jtProfNewPass" class="yt-input" dir="ltr" minlength="8" placeholder="نیا (۸+ حروف)" style="flex:1;" />
              </div>
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">
            <button type="submit" class="yt-create-btn" style="padding:8px 20px; font-size:0.88rem;">
              <i class="fas fa-save"></i> ${(u.verification_status === 'rejected' || u.verification_status === 'revision_requested') ? 'اصلاح محفوظ کر کے دوبارہ برائے تصدیق بھیجیں' : 'پروفائل محفوظ کریں'}
            </button>
          </div>
        </form>
      </div>

      ${isVerified ? `
        <div style="margin-top:18px; background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:15px; padding:16px;">
          <h4 style="margin:0 0 10px 0; color:var(--yt-emerald);">
            <i class="fas fa-question-circle"></i> دروس کے مقامات پر طلبہ کے علمی سوالات (استفتاء — منتظرِ جواب: ${urNum(openIstifta.length)})
          </h4>
          ${openIstifta.length === 0
            ? '<div style="font-size:0.86rem; color:var(--yt-text-muted);">اس وقت کوئی نیا علمی سوال جواب کا منتظر نہیں ہے۔</div>'
            : openIstifta.slice(0, 8).map(q => `
                <div style="padding:10px 13px; background:var(--yt-surface); border:1px solid var(--yt-border); border-radius:11px; margin-bottom:9px;">
                  <div style="font-size:0.82rem; color:var(--yt-text-sub);">
                    <strong>سائل:</strong> ${esc(q.askerName)} • <strong>درس:</strong> ${esc(q.videoTitle || q.videoId)} • <span class="jt-seg-time">${fmtTime(q.timestampSec, false)}</span>
                  </div>
                  <div style="font-weight:700; margin:5px 0;">سوال: ${esc(q.questionUr)}</div>
                  <div style="display:flex; gap:7px; flex-wrap:wrap;">
                    <input type="text" id="jtAnsIstifta_${q.id}" class="yt-input" placeholder="مستند علمی و شرعی جواب تحریر کریں..." style="flex:1; min-width:200px; padding:6px 11px;" />
                    <button type="button" class="jt-pill-btn" style="background:var(--yt-emerald); color:#fff;" onclick="answerLessonIstiftaById(${q.id})">
                      <i class="fas fa-reply"></i> جواب شائع کریں
                    </button>
                  </div>
                </div>
              `).join('')}
        </div>
      ` : ''}
    `;
  };

  window.saveJtScholarProfileForm = async function (ev) {
    ev.preventDefault();
    const e = eng();
    const u = e && e.state.user;
    const val = id => ((document.getElementById(id) || {}).value || '').trim();
    const curPass = ((document.getElementById('jtProfCurPass') || {}).value || '');
    const newPass = ((document.getElementById('jtProfNewPass') || {}).value || '').trim();
    const res = await apiJson('/api/jamiat-tube/scholar/profile', {
      method: 'PUT',
      body: {
        full_name_ur: val('jtProfNameUr'),
        full_name_en: val('jtProfNameEn'),
        jamiah_alma_mater: val('jtProfJamia'),
        degrees_sanad: val('jtProfDegree'),
        institution_name: val('jtProfInst'),
        designation: val('jtProfDesig'),
        email: val('jtProfEmail'),
        phone_whatsapp: val('jtProfPhone'),
        mashayikh_tazkiyah: val('jtProfTazkiyah'),
        current_password: newPass ? curPass : undefined,
        new_password: newPass || undefined,
        resubmit_for_verification: Boolean(u && (u.verification_status === 'rejected' || u.verification_status === 'revision_requested'))
      }
    });
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'پروفائل محفوظ نہ ہو سکا'}`);
      return;
    }
    toast(res.data.message || 'پروفائل کامیابی سے محفوظ ہو گیا');
    if (e) {
      await e.loadServerHealthAndSession();
      await e.loadAndRenderScholarPanel();
    }
  };

  window.answerLessonIstiftaById = async function (qid) {
    const inp = document.getElementById(`jtAnsIstifta_${qid}`);
    const answer_ur = (inp ? inp.value : '').trim();
    if (!answer_ur) {
      toast('⚠️ براہِ کرم جواب درج کریں');
      return;
    }
    const res = await apiJson(`/api/jamiat-tube/istifta/${qid}/answer`, {
      method: 'POST',
      body: { answer_ur }
    });
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'جواب محفوظ نہ ہو سکا'}`);
      return;
    }
    toast(res.data.message || 'علمی جواب شائع کر دیا گیا');
    const e = eng();
    if (e) {
      if (e.state.scholarTab === 'profile') await e.loadAndRenderScholarPanel();
      if (e.state.adminSection === 'community_admin') await window.renderJtAdminCustomSection('community_admin');
      if (e.state.activeVideoId) await loadLessonIstiftaAndFawaid(e.state.activeVideoId);
    }
  };

  // ==========================================================================
  // 4. MEDIA ADMIN GOVERNANCE DESKS: SCHOLARS VERIFICATION, AUDIO, COMMUNITY,
  //    4-POINT MANHAJ AUDIT & JSON BACKUP
  // ==========================================================================

  window.filterAdminScholarsDesk = async function (statusKey, qVal) {
    if (statusKey !== null && statusKey !== undefined) _adminScholarFilter = statusKey;
    if (qVal !== null && qVal !== undefined) _adminScholarSearch = qVal;
    await window.renderJtAdminCustomSection('scholars');
  };

  window.renderJtAdminCustomSection = async function (sec) {
    const container = document.getElementById('adminPendingQueueContainer');
    const e = eng();
    if (!container || !e) return;
    const headerHtml = e.buildAdminSectionHeaderTabs();

    if (sec === 'scholars') {
      const qs = new URLSearchParams();
      if (_adminScholarFilter && _adminScholarFilter !== 'all') qs.set('status', _adminScholarFilter);
      if (_adminScholarSearch) qs.set('q', _adminScholarSearch);

      const res = await apiJson(`/api/jamiat-tube/admin/scholars?${qs.toString()}`);
      if (!res.ok) {
        container.innerHTML = `${headerHtml}<div style="padding:22px; color:#dc2626;">علماء کا ریکارڈ لوڈ کرنے میں خرابی۔</div>`;
        return;
      }
      const counts = res.data.counts || {};
      const scholars = Array.isArray(res.data.scholars) ? res.data.scholars : [];
      const tabs = [
        { k: 'all', l: 'تمام علماء', c: counts.all || 0 },
        { k: 'pending_verification', l: 'زیرِ تصدیق', c: counts.pending_verification || 0 },
        { k: 'verified', l: 'تصدیق شدہ', c: counts.verified || 0 },
        { k: 'rejected', l: 'اصلاح طلب / مسترد', c: (counts.rejected || 0) + (counts.revision_requested || 0) },
        { k: 'suspended', l: 'معطل شدہ', c: counts.suspended || 0 }
      ];

      container.innerHTML = `
        ${headerHtml}
        <div class="jt-status-tabs">
          ${tabs.map(t => `
            <button type="button" class="jt-status-tab ${_adminScholarFilter === t.k ? 'active' : ''}" data-scholar-tab="${t.k}" onclick="filterAdminScholarsDesk('${t.k}', null)">
              <span>${t.l}</span>
              <span class="jt-cnt">${urNum(t.c)}</span>
            </button>
          `).join('')}
        </div>

        <div style="display:flex; gap:8px; margin-bottom:14px; flex-wrap:wrap;">
          <input type="text" id="jtAdmScholarSearchInp" class="yt-input" value="${esc(_adminScholarSearch)}" placeholder="عالم کا نام، منفرد آئی ڈی، جامعہ، ادارہ، ای میل یا موبائل سے تلاش..." style="flex:1; min-width:240px;" onkeydown="if(event.key==='Enter'){event.preventDefault();filterAdminScholarsDesk(null, this.value);}" />
          <button type="button" class="yt-create-btn" style="padding:7px 16px;" onclick="filterAdminScholarsDesk(null, document.getElementById('jtAdmScholarSearchInp').value)">
            <i class="fas fa-search"></i> تلاش کریں
          </button>
          ${_adminScholarSearch ? `<button type="button" class="jt-pill-btn" onclick="filterAdminScholarsDesk('all', '')">صاف کریں</button>` : ''}
        </div>

        ${scholars.length === 0
          ? '<div style="padding:32px; text-align:center; background:var(--yt-surface-2); border-radius:14px; color:var(--yt-text-muted);">اس فلٹر میں کوئی عالم رجسٹریشن موجود نہیں۔</div>'
          : scholars.map(sc => {
              const sid = sc.user_id;
              const st = sc.verification_status || 'pending_verification';
              const badgeCls = st === 'verified' ? 'published' : (st === 'rejected' || st === 'suspended' ? 'rejected' : 'under_review');
              const badgeLbl = sc.verification_status_ur || (st === 'verified' ? 'تصدیق شدہ' : 'زیرِ تصدیق');
              return `
                <div style="padding:16px; background:var(--yt-surface); border:1.5px solid ${st === 'pending_verification' ? '#c9a84c' : 'var(--yt-border)'}; border-radius:15px; margin-bottom:12px;" data-admin-scholar-id="${sid}">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px; margin-bottom:8px;">
                    <div>
                      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <span class="jt-badge ${badgeCls}">${esc(badgeLbl)}</span>
                        <strong style="font-size:1.08rem;">${esc(sc.full_name_ur)}</strong>
                        ${sc.full_name_en ? `<span dir="ltr" style="font-size:0.84rem; color:var(--yt-text-sub);">(${esc(sc.full_name_en)})</span>` : ''}
                        ${sc.unique_scholar_id ? `<code style="background:rgba(10,92,54,0.1); color:var(--yt-emerald); padding:2px 9px; border-radius:999px; font-weight:800;">${esc(sc.unique_scholar_id)}</code>` : '<span style="font-size:0.78rem; color:#92400e;">(منظوری پر منفرد آئی ڈی جاری ہو گی)</span>'}
                      </div>
                      <div style="font-size:0.84rem; color:var(--yt-text-sub); margin-top:4px;">
                        <strong>صارف نام:</strong> <span dir="ltr">${esc(sc.username)}</span> •
                        <strong>ای میل:</strong> <span dir="ltr">${esc(sc.email || '—')}</span> •
                        <strong>فون/واٹس ایپ:</strong> <span dir="ltr">${esc(sc.phone_whatsapp || '—')}</span>
                      </div>
                      <div style="font-size:0.85rem; margin-top:4px;">
                        <strong>مادرِ علمی:</strong> ${esc(sc.jamiah_alma_mater || '—')} (${esc(sc.degrees_sanad || '—')} ${sc.graduation_year ? '• ' + esc(sc.graduation_year) : ''}) •
                        <strong>تخصص:</strong> ${esc(sc.specialization || '—')}
                      </div>
                      <div style="font-size:0.85rem; margin-top:3px;">
                        <strong>ادارہ و منصب:</strong> ${esc(sc.institution_name || '—')} (${esc(sc.designation || '—')} • ${esc(sc.city_state || '—')}) •
                        <strong>تزکیہ کنندہ:</strong> ${esc(sc.mashayikh_tazkiyah || '—')}
                      </div>
                    </div>
                    <button type="button" class="jt-pill-btn" onclick="adminIssueScholarResetToken(${sid})" title="پاس ورڈ ری سیٹ کوڈ جاری کریں">
                      <i class="fas fa-key" style="color:#c9a84c;"></i> ری سیٹ کوڈ جاری کریں
                    </button>
                  </div>

                  <div style="padding:10px 12px; background:var(--yt-surface-2); border-radius:11px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">
                    <div style="display:flex; flex-wrap:wrap; gap:12px; font-size:0.85rem;">
                      <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer;">
                        <input type="checkbox" id="jtAdmSchPermVid_${sid}" ${(st !== 'verified' || sc.can_upload_video !== false) ? 'checked' : ''} /> 🎬 ویڈیو اپلوڈ
                      </label>
                      <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer;">
                        <input type="checkbox" id="jtAdmSchPermReel_${sid}" ${(st !== 'verified' || sc.can_upload_reel !== false) ? 'checked' : ''} /> 📱 ریل اپلوڈ
                      </label>
                      <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer;">
                        <input type="checkbox" id="jtAdmSchPermAud_${sid}" ${(st !== 'verified' || sc.can_attach_audio !== false) ? 'checked' : ''} /> 🎧 مجاز آڈیو منسلک کرنا
                      </label>
                    </div>
                    <div style="display:flex; flex-wrap:wrap; gap:7px; flex:1; min-width:260px; justify-content:flex-end;">
                      <input type="text" id="jtAdmSchNotes_${sid}" class="yt-input" value="${esc(sc.verification_notes || '')}" placeholder="تصدیقی نوٹ یا استرداد/معطلی کی وجہ..." style="flex:1; min-width:180px; padding:6px 10px;" />
                      <button type="button" class="yt-create-btn" style="padding:6px 14px; font-size:0.83rem; background:linear-gradient(135deg,#0a5c36,#063720);" onclick="adminDecideScholarVerification(${sid}, 'approve')">
                        <i class="fas fa-check-circle"></i> تصدیق و منظوری
                      </button>
                      <button type="button" class="jt-pill-btn" style="background:#fee2e2; color:#991b1b; border-color:#fca5a5;" onclick="adminDecideScholarVerification(${sid}, 'reject')">
                        مسترد / اصلاح
                      </button>
                      ${st === 'verified' ? `
                        <button type="button" class="jt-pill-btn" onclick="adminDecideScholarVerification(${sid}, 'suspend')">معطل</button>
                      ` : ''}
                    </div>
                  </div>
                  <div id="jtAdmSchResetResult_${sid}" style="display:none; margin-top:8px; padding:8px 12px; background:#fef3c7; color:#78350f; border-radius:9px; font-size:0.84rem;"></div>
                </div>
              `;
            }).join('')}
      `;
      return;
    }

    if (sec === 'audio_admin') {
      const res = await apiJson('/api/jamiat-tube/public/authorized-audio-catalog');
      const items = (res.ok && Array.isArray(res.data.items)) ? res.data.items : [];
      const c = core();
      const allLessons = (c && c.getAllItems ? c.getAllItems() : []).filter(x => !x.isReel && x.type !== 'playlist_item');

      container.innerHTML = `
        ${headerHtml}
        <div style="padding:14px 16px; background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:14px; margin-bottom:14px;">
          <h4 style="margin:0 0 8px 0; color:var(--yt-emerald);"><i class="fas fa-headphones-alt"></i> کسی بھی درس کے ساتھ الگ مجاز اصل آڈیو فائل منسلک کریں</h4>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <select id="jtAdmPickAudioLessonSel" class="yt-select" style="flex:1; min-width:260px;">
              ${allLessons.slice(0, 120).map(v => `<option value="${esc(v.id)}">${esc(v.title)} — ${esc(v.speaker || '')}</option>`).join('')}
            </select>
            <button type="button" class="yt-create-btn" style="padding:8px 18px;" onclick="openAttachAuthorizedAudioModal(document.getElementById('jtAdmPickAudioLessonSel').value)">
              <i class="fas fa-upload"></i> + مجاز آڈیو اپ لوڈ کریں
            </button>
          </div>
        </div>

        <h4 style="margin:0 0 10px 0;">منسلک شدہ مجاز اصل آڈیو ریکارڈنگز (${urNum(items.length)})</h4>
        ${items.length === 0
          ? '<div style="padding:24px; text-align:center; background:var(--yt-surface-2); border-radius:12px; color:var(--yt-text-muted);">ابھی کوئی الگ مجاز آڈیو فائل منسلک نہیں کی گئی۔ اوپر سے کسی بھی درس کے لیے فائل اپ لوڈ کریں۔</div>'
          : items.map(a => `
              <div style="padding:12px 14px; border:1px solid var(--yt-border); border-radius:12px; margin-bottom:9px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                <div>
                  <strong>${esc(a.title)}</strong>
                  <div style="font-size:0.82rem; color:var(--yt-text-sub);">🎙️ ${esc(a.speaker)} • منسلک کنندہ: ${esc(a.attachedBy || 'اسٹوڈیو')}</div>
                </div>
                <audio controls preload="none" src="${esc(a.authorizedAudioUrl)}" style="height:36px;"></audio>
              </div>
            `).join('')}
      `;
      return;
    }

    if (sec === 'community_admin') {
      const [fwRes, istRes] = await Promise.all([
        apiJson('/api/jamiat-tube/fawaid?status=all'),
        apiJson('/api/jamiat-tube/istifta?status=open')
      ]);
      const pendingFawaid = ((fwRes.ok && fwRes.data.items) || []).filter(f => f.status !== 'approved');
      const openIstifta = (istRes.ok && istRes.data.items) || [];

      container.innerHTML = `
        ${headerHtml}
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:16px;">
          <!-- Publish Official Announcement or Interactive Poll -->
          <form onsubmit="submitAdminCommunityPost(event)" style="padding:15px; background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:14px;">
            <h4 style="margin:0 0 10px 0; color:var(--yt-emerald);"><i class="fas fa-bullhorn"></i> نیا سرکاری علمی اعلان یا رائے شماری (Poll) شائع کریں</h4>
            <div class="yt-form-group">
              <label>قسم</label>
              <select id="jtAdmCommKind" class="yt-select" onchange="document.getElementById('jtAdmPollOptsGroup').style.display = this.value === 'poll' ? 'block' : 'none';">
                <option value="announcement">📢 علمی اعلان / دعوتی اطلاع</option>
                <option value="poll">📊 انٹرایکٹو علمی رائے شماری (Poll)</option>
              </select>
            </div>
            <div class="yt-form-group">
              <label>عنوان *</label>
              <input type="text" id="jtAdmCommTitle" class="yt-input" required placeholder="اعلان یا رائے شماری کا عنوان..." />
            </div>
            <div class="yt-form-group">
              <label>تفصیل *</label>
              <textarea id="jtAdmCommBody" rows="2" class="yt-textarea" required placeholder="مکمل پیغام تحریر کریں..."></textarea>
            </div>
            <div id="jtAdmPollOptsGroup" class="yt-form-group" style="display:none;">
              <label>رائے شماری کے اختیارات (ہر سطر میں ایک اختیار لکھیں — کم از کم ۲)</label>
              <textarea id="jtAdmCommPollOpts" rows="3" class="yt-textarea" placeholder="کتاب التوحید کی شرح\nبلوغ المرام کے دروس\nتفسیر سورۃ البقرۃ"></textarea>
            </div>
            <button type="submit" class="yt-create-btn" style="padding:7px 18px; font-size:0.86rem;">
              <i class="fas fa-paper-plane"></i> شائع کریں
            </button>
          </form>

          <!-- Moderate Fawa'id Wall & Answer Open Istifta -->
          <div>
            <div style="padding:15px; background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:14px; margin-bottom:14px;">
              <h4 style="margin:0 0 8px 0; color:var(--yt-emerald);"><i class="fas fa-gem"></i> زیرِ نگرانی دیوارِ فوائد (${urNum(pendingFawaid.length)})</h4>
              ${pendingFawaid.length === 0
                ? '<div style="font-size:0.84rem; color:var(--yt-text-muted);">کوئی نیا علمی فائدہ منظوری کا منتظر نہیں۔</div>'
                : pendingFawaid.map(f => `
                    <div style="padding:9px 11px; background:var(--yt-surface); border:1px solid var(--yt-border); border-radius:10px; margin-bottom:8px; font-size:0.86rem;">
                      <div><strong>${esc(f.authorName)}</strong> <span class="jt-badge under_review">${esc(f.tag)}</span></div>
                      <div style="margin:4px 0;">${esc(f.body)}</div>
                      <div style="display:flex; gap:6px;">
                        <button type="button" class="jt-pill-btn" style="background:#dcfce7; color:#166534;" onclick="moderateJtFaida(${f.id}, 'approved')">منظور و شائع کریں</button>
                        <button type="button" class="jt-pill-btn" style="background:#fee2e2; color:#991b1b;" onclick="moderateJtFaida(${f.id}, 'rejected')">رد کریں</button>
                      </div>
                    </div>
                  `).join('')}
            </div>

            <div style="padding:15px; background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:14px;">
              <h4 style="margin:0 0 8px 0; color:var(--yt-emerald);"><i class="fas fa-question-circle"></i> منتظرِ جواب استفتاء سوالات (${urNum(openIstifta.length)})</h4>
              ${openIstifta.length === 0
                ? '<div style="font-size:0.84rem; color:var(--yt-text-muted);">کوئی سوال منتظرِ جواب نہیں۔</div>'
                : openIstifta.slice(0, 6).map(q => `
                    <div style="padding:9px 11px; background:var(--yt-surface); border:1px solid var(--yt-border); border-radius:10px; margin-bottom:8px; font-size:0.86rem;">
                      <div><strong>${esc(q.askerName)}</strong> • <span class="jt-seg-time">${fmtTime(q.timestampSec, false)}</span></div>
                      <div style="font-weight:700; margin:4px 0;">${esc(q.questionUr)}</div>
                      <div style="display:flex; gap:6px;">
                        <input type="text" id="jtAnsIstifta_${q.id}" class="yt-input" placeholder="جواب لکھیں..." style="flex:1; padding:5px 9px;" />
                        <button type="button" class="jt-pill-btn" style="background:var(--yt-emerald); color:#fff;" onclick="answerLessonIstiftaById(${q.id})">جواب دیں</button>
                      </div>
                    </div>
                  `).join('')}
            </div>
          </div>
        </div>
      `;
    }
  };

  window.adminDecideScholarVerification = async function (scholarId, action) {
    const notes = ((document.getElementById(`jtAdmSchNotes_${scholarId}`) || {}).value || '').trim();
    if ((action === 'reject' || action === 'suspend' || action === 'request_revision') && !notes) {
      toast('⚠️ مسترد یا معطل کرنے کے لیے واضح وجہ لکھنا لازمی ہے');
      const inp = document.getElementById(`jtAdmSchNotes_${scholarId}`);
      if (inp) inp.focus();
      return;
    }
    const can_upload_video = Boolean((document.getElementById(`jtAdmSchPermVid_${scholarId}`) || {}).checked);
    const can_upload_reel = Boolean((document.getElementById(`jtAdmSchPermReel_${scholarId}`) || {}).checked);
    const can_attach_audio = Boolean((document.getElementById(`jtAdmSchPermAud_${scholarId}`) || {}).checked);

    const res = await apiJson(`/api/jamiat-tube/admin/scholars/${scholarId}/verify`, {
      method: 'POST',
      body: {
        action,
        notes,
        can_upload_video,
        can_upload_reel,
        can_attach_audio
      }
    });
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'فیصلہ محفوظ نہ ہو سکا'}`);
      return;
    }
    toast(res.data.message || 'عالم کے اکاؤنٹ پر فیصلہ نافذ ہو گیا');
    await window.renderJtAdminCustomSection('scholars');
  };

  window.adminIssueScholarResetToken = async function (scholarId) {
    const res = await apiJson(`/api/jamiat-tube/admin/scholars/${scholarId}/issue-reset-token`, {
      method: 'POST',
      body: {}
    });
    const box = document.getElementById(`jtAdmSchResetResult_${scholarId}`);
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'ری سیٹ کوڈ جاری نہ ہو سکا'}`);
      return;
    }
    const combined = `${res.data.requestCode}:${res.data.recoveryToken}`;
    if (box) {
      box.style.display = 'block';
      box.innerHTML = `🔑 <strong>وقتی بازیابی کوڈ:</strong> <code dir="ltr" style="font-weight:800; background:#fff; padding:2px 8px; border-radius:6px;">${esc(combined)}</code> (۳۰ منٹ تک کارآمد — عالم کو ارسال کریں)`;
    }
    toast('✓ پاس ورڈ ری سیٹ کوڈ جاری ہو گیا');
  };

  window.submitAdminCommunityPost = async function (ev) {
    ev.preventDefault();
    const post_type = ((document.getElementById('jtAdmCommKind') || {}).value || 'announcement');
    const title = ((document.getElementById('jtAdmCommTitle') || {}).value || '').trim();
    const body = ((document.getElementById('jtAdmCommBody') || {}).value || '').trim();
    const rawOpts = ((document.getElementById('jtAdmCommPollOpts') || {}).value || '');
    const poll_options = rawOpts.split('\n').map(x => x.trim()).filter(Boolean);

    const res = await apiJson('/api/jamiat-tube/admin/community', {
      method: 'POST',
      body: { post_type, title, body, poll_options, is_pinned: false }
    });
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'اعلان محفوظ نہ ہو سکا'}`);
      return;
    }
    toast(res.data.message || 'کامیابی سے شائع ہو گیا');
    await window.renderJtAdminCustomSection('community_admin');
    window.renderJtCommunityTab();
  };

  window.moderateJtFaida = async function (fid, status) {
    const res = await apiJson(`/api/jamiat-tube/admin/fawaid/${fid}/moderate`, {
      method: 'POST',
      body: { status }
    });
    if (res.ok) {
      toast('فیصلہ محفوظ ہو گیا');
      await window.renderJtAdminCustomSection('community_admin');
      window.renderJtCommunityTab();
    }
  };

  // 4-Point Salafi Manhaj & Sharia Compliance Audit inside Admin Submission Drawer
  window.mountAdminManhajChecklist = async function (subId) {
    const mount = document.getElementById('jtAdmManhajChecklistMount');
    if (!mount || !subId) return;
    const res = await apiJson(`/api/jamiat-tube/admin/submissions/${encodeURIComponent(subId)}/manhaj-audit`);
    const a = (res.ok && res.data.audit) ? res.data.audit : {
      aqeedahVerified: false,
      takhrijVerified: false,
      noMusicVerified: false,
      rightsVerified: false,
      notes: ''
    };
    mount.innerHTML = `
      <div style="background:rgba(201,168,76,0.09); border:1.5px solid rgba(201,168,76,0.45); border-radius:14px; padding:13px 15px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <strong style="color:var(--yt-emerald);"><i class="fas fa-clipboard-check"></i> سلفی ٹیوب ۴-نکاتی منہجی و شرعی معیار کی جانچ</strong>
          ${a.auditedAt ? `<span style="font-size:0.76rem; color:var(--yt-text-muted);">آخری تصدیق: ${esc(a.auditedByName || '')}</span>` : ''}
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(230px, 1fr)); gap:8px; font-size:0.86rem; margin-bottom:9px;">
          <label style="display:flex; align-items:center; gap:7px; cursor:pointer;">
            <input type="checkbox" id="jtManhajChk1" ${a.aqeedahVerified ? 'checked' : ''} /> ۱۔ عقیدہ و منہجِ سلف صالحین کی موافقت
          </label>
          <label style="display:flex; align-items:center; gap:7px; cursor:pointer;">
            <input type="checkbox" id="jtManhajChk2" ${a.takhrijVerified ? 'checked' : ''} /> ۲۔ آیات و احادیث کی تخریج و استدلال کی صحت
          </label>
          <label style="display:flex; align-items:center; gap:7px; cursor:pointer;">
            <input type="checkbox" id="jtManhajChk3" ${a.noMusicVerified ? 'checked' : ''} /> ۳۔ موسیقی و غیر شرعی صوتی/بصری اثرات سے پاک
          </label>
          <label style="display:flex; align-items:center; gap:7px; cursor:pointer;">
            <input type="checkbox" id="jtManhajChk4" ${a.rightsVerified ? 'checked' : ''} /> ۴۔ سرکاری چینل اور اشاعتی حقوق کی تصدیق
          </label>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <input type="text" id="jtManhajNotesInp" class="yt-input" value="${esc(a.notes || '')}" placeholder="منہجی و فنی مراجعہ کا مختصر نوٹ..." style="flex:1; min-width:200px; padding:6px 11px;" />
          <button type="button" class="jt-pill-btn" style="background:var(--yt-emerald); color:#fff;" onclick="saveAdminManhajChecklist('${esc(subId)}')">
            <i class="fas fa-check"></i> منہجی جانچ محفوظ کریں
          </button>
        </div>
      </div>
    `;
  };

  window.saveAdminManhajChecklist = async function (subId) {
    const res = await apiJson(`/api/jamiat-tube/admin/submissions/${encodeURIComponent(subId)}/manhaj-audit`, {
      method: 'POST',
      body: {
        aqeedah_verified: Boolean((document.getElementById('jtManhajChk1') || {}).checked),
        takhrij_verified: Boolean((document.getElementById('jtManhajChk2') || {}).checked),
        no_music_verified: Boolean((document.getElementById('jtManhajChk3') || {}).checked),
        rights_verified: Boolean((document.getElementById('jtManhajChk4') || {}).checked),
        notes: ((document.getElementById('jtManhajNotesInp') || {}).value || '').trim()
      }
    });
    if (res.ok) {
      toast(res.data.message || '۴-نکاتی منہجی آڈٹ محفوظ ہو گیا');
    }
  };

  window.downloadAdminGovernanceBackupJson = async function () {
    const res = await apiJson('/api/jamiat-tube/admin/backup-export');
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'بیک اپ حاصل کرنے میں خرابی'}`);
      return;
    }
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `jamiat-tube-governance-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    toast('💾 مکمل انتظامی JSON بیک اپ ڈاؤن لوڈ ہو گیا');
  };

  // ==========================================================================
  // 5. FAQIH TUBE: CROSS-CATALOG FTS5 SPOKEN SEARCH, MULTI-FORMAT EXPORTS &
  //    INLINE ADMIN SEGMENT PROOFREADER
  // ==========================================================================

  window.onGlobalTranscriptSearchInput = function (val) {
    const clr = document.getElementById('jtGtsClearBtn');
    if (clr) clr.style.display = (val && val.trim()) ? 'inline-flex' : 'none';
    clearTimeout(_globalSearchDebounce);
    if (!val || val.trim().length < 2) {
      const panel = document.getElementById('jtGlobalTranscriptResultsBox');
      if (panel && (!val || !val.trim())) panel.classList.remove('open');
      return;
    }
    _globalSearchDebounce = setTimeout(() => {
      window.runGlobalTranscriptSearchNow();
    }, 240);
  };

  window.clearGlobalTranscriptSearch = function () {
    const inp = document.getElementById('jtGlobalTranscriptSearchInput');
    const clr = document.getElementById('jtGtsClearBtn');
    const panel = document.getElementById('jtGlobalTranscriptResultsBox');
    if (inp) inp.value = '';
    if (clr) clr.style.display = 'none';
    if (panel) {
      panel.classList.remove('open');
      panel.innerHTML = '';
    }
  };

  let _shardedManifestCache = null;
  let _shardedVocabCache = null;
  const _shardedBucketCache = new Map();
  const _lessonTranscriptCache = new Map();
  let _globalSearchScope = 'all'; // all | verified | timed | salafi_booklets

  function fnv1a32Utf8(str) {
    const s = String(str || '');
    let bytes;
    if (typeof TextEncoder !== 'undefined') {
      bytes = new TextEncoder().encode(s);
    } else {
      const utf8 = unescape(encodeURIComponent(s));
      bytes = new Uint8Array(utf8.length);
      for (let i = 0; i < utf8.length; i++) bytes[i] = utf8.charCodeAt(i);
    }
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  async function fetchPortalJsonFirst(relPath) {
    const pfx = window.__SJAHM_REL_PREFIX__ || '.';
    const clean = relPath.replace(/^\/+/, '');
    const candidates = [`${pfx}/${clean}`, `/${clean}`];
    for (const u of candidates) {
      try {
        const r = await fetch(u);
        if (r.ok) return await r.json();
      } catch (_) {}
    }
    return null;
  }

  async function loadShardedSearchManifest() {
    if (_shardedManifestCache) return _shardedManifestCache;
    const j = await fetchPortalJsonFirst('api/jamiat-tube/search-index/manifest.json');
    if (j && Array.isArray(j.lessons)) {
      _shardedManifestCache = j;
      return j;
    }
    return null;
  }

  async function loadShardedVocab() {
    if (_shardedVocabCache) return _shardedVocabCache;
    const j = await fetchPortalJsonFirst('api/jamiat-tube/search-index/vocab.json');
    if (Array.isArray(j)) {
      _shardedVocabCache = j;
      return j;
    }
    if (j && Array.isArray(j.tokens)) {
      _shardedVocabCache = j.tokens;
      return j.tokens;
    }
    return null;
  }

  async function loadShardedBucket(bucketIdx) {
    if (_shardedBucketCache.has(bucketIdx)) return _shardedBucketCache.get(bucketIdx);
    const pad = String(bucketIdx).padStart(2, '0');
    const j = await fetchPortalJsonFirst(`api/jamiat-tube/search-index/b-${pad}.json`);
    const obj = (j && typeof j === 'object') ? j : {};
    _shardedBucketCache.set(bucketIdx, obj);
    return obj;
  }

  async function fetchLessonTranscriptCached(youtubeId) {
    if (!youtubeId) return null;
    if (_lessonTranscriptCache.has(youtubeId)) return _lessonTranscriptCache.get(youtubeId);
    const j = await fetchPortalJsonFirst(`api/jamiat-tube/transcripts/${encodeURIComponent(youtubeId)}.json`);
    if (j) _lessonTranscriptCache.set(youtubeId, j);
    return j;
  }

  function normQuery(q) {
    const e = eng();
    if (e && e.normalizeSearch) return e.normalizeSearch(q);
    if (window.normalizeUrduArabicSearch) return window.normalizeUrduArabicSearch(q);
    return String(q || '').toLowerCase().trim();
  }

  function tokenVariants(tok) {
    const e = eng();
    if (e && e.expandTokenVariants) return e.expandTokenVariants(tok);
    if (window.expandUrduArabicTokenVariants) return window.expandUrduArabicTokenVariants(tok);
    return [tok];
  }

  function extractHighlightedSnippet(text, q, maxLen) {
    const raw = String(text || '').replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    const limit = maxLen || 240;
    const e = eng();
    const normQ = normQuery(q);
    const qToks = normQ.split(' ').filter(Boolean);
    const expanded = [];
    qToks.forEach(t => tokenVariants(t).forEach(v => { if (!expanded.includes(v)) expanded.push(v); }));

    let slice = raw;
    if (raw.length > limit) {
      const words = raw.split(/\s+/);
      let hitWordIdx = -1;
      for (let i = 0; i < words.length; i++) {
        const wn = normQuery(words[i]);
        if (wn && expanded.some(t => wn.includes(t) || tokenVariants(wn).includes(t))) {
          hitWordIdx = i;
          break;
        }
      }
      if (hitWordIdx >= 0) {
        const startW = Math.max(0, hitWordIdx - 12);
        const endW = Math.min(words.length, hitWordIdx + 24);
        slice = (startW > 0 ? '… ' : '') + words.slice(startW, endW).join(' ') + (endW < words.length ? ' …' : '');
      } else {
        slice = raw.slice(0, limit) + '…';
      }
    }

    const safe = esc(slice);
    if (!qToks.length) return safe;
    return slice.split(/(\s+)/).map(w => {
      if (/^\s+$/.test(w)) return w;
      const wn = normQuery(w);
      if (!wn) return esc(w);
      const wv = tokenVariants(wn);
      if (expanded.some(t => wn.includes(t) || wv.includes(t))) {
        return `<mark>${esc(w)}</mark>`;
      }
      return esc(w);
    }).join('');
  }

  async function searchShardedTranscriptIndex(q, opts) {
    const options = opts || {};
    const limit = options.limit || 40;
    const scope = options.scope || _globalSearchScope || 'all';
    const onlyYoutubeIds = options.onlyYoutubeIds || null;

    const manifest = await loadShardedSearchManifest();
    if (!manifest || !Array.isArray(manifest.lessons) || !manifest.buckets) {
      return null;
    }

    const norm = normQuery(q);
    const qToks = norm.split(' ').filter(Boolean);
    if (!qToks.length) return { matches: [], totalLessonsMatched: 0, manifest, engineLabel: 'Sharded Full-Text Index' };

    const vocab = await loadShardedVocab();
    const vocabSet = vocab ? new Set(vocab) : null;
    const bucketsCount = Number(manifest.buckets) || 64;

    // For each query token, build its candidate index keys (exact + ال variants + conservative prefix for >=3 char tokens)
    const tokenKeyGroups = qToks.map(tok => {
      const variants = tokenVariants(tok);
      const keys = new Set();
      variants.forEach(v => {
        if (!vocabSet || vocabSet.has(v)) keys.add(v);
      });
      // Prefix expansion ONLY when no exact/orthographic/ال variant matched (keeps common queries like اللہ to 1 bucket!)
      if (vocab && tok.length >= 3 && keys.size === 0) {
        let added = 0;
        for (let i = 0; i < vocab.length && added < 8; i++) {
          const w = vocab[i];
          if (w.length > tok.length && w.startsWith(tok) && !keys.has(w)) {
            keys.add(w);
            added++;
          }
        }
      }
      return Array.from(keys);
    });

    if (tokenKeyGroups.some(grp => grp.length === 0)) {
      return { matches: [], totalLessonsMatched: 0, manifest, engineLabel: 'Sharded Full-Text Index' };
    }

    // Fetch only required buckets in parallel
    const neededBuckets = new Set();
    tokenKeyGroups.forEach(grp => {
      grp.forEach(k => neededBuckets.add(fnv1a32Utf8(k) % bucketsCount));
    });
    const bucketEntries = await Promise.all(
      Array.from(neededBuckets).map(async bIdx => [bIdx, await loadShardedBucket(bIdx)])
    );
    const bucketMap = new Map(bucketEntries);

    // Collect doc -> Map(segIdx -> score/startSec) per token group, then intersect strictly across ALL query tokens
    const groupDocMaps = tokenKeyGroups.map(grp => {
      const docMap = new Map();
      grp.forEach((k, kOrder) => {
        const bData = bucketMap.get(fnv1a32Utf8(k) % bucketsCount);
        const postings = bData && bData[k];
        if (!Array.isArray(postings)) return;
        const isExact = kOrder === 0;
        for (let i = 0; i < postings.length; i++) {
          const p = postings[i];
          const docId = p[0];
          const segIdx = p[1];
          const startSec = p[2]; // -1 for untimed
          let entry = docMap.get(docId);
          if (!entry) {
            entry = { segs: new Map(), exactHit: false };
            docMap.set(docId, entry);
          }
          if (isExact) entry.exactHit = true;
          if (!entry.segs.has(segIdx)) entry.segs.set(segIdx, startSec);
        }
      });
      return docMap;
    });

    // Sort token groups smallest-first for fastest intersection
    groupDocMaps.sort((a, b) => a.size - b.size);
    const baseDocs = groupDocMaps[0];
    const scoredDocs = [];

    baseDocs.forEach((baseInfo, docId) => {
      for (let g = 1; g < groupDocMaps.length; g++) {
        if (!groupDocMaps[g].has(docId)) return;
      }
      const meta = manifest.lessons[docId];
      if (!meta) return;
      const [yid, title, speaker, category, trType, hasTsFlag, hasAudioFlag, durStr] = meta;
      if (onlyYoutubeIds && !onlyYoutubeIds.has(yid)) return;
      if (scope === 'verified' && trType === 'chapter_outline') return;
      if (scope === 'timed' && !hasTsFlag) return;
      if (scope === 'salafi_booklets' && !String(trType || '').startsWith('verified_booklet')) return;

      // Prefer exact co-occurrence in the SAME segment/passage (or within +/-2 adjacent cues)
      let bestSegIdx = -1;
      let bestStartSec = -1;
      let sameSegHit = false;
      let nearSegHit = false;

      if (groupDocMaps.length === 1) {
        const firstPair = baseInfo.segs.entries().next().value;
        if (firstPair) {
          bestSegIdx = firstPair[0];
          bestStartSec = firstPair[1];
          sameSegHit = true;
        }
      } else {
        for (const [segIdx, st] of baseInfo.segs.entries()) {
          let allSame = true;
          let allNear = true;
          for (let g = 1; g < groupDocMaps.length; g++) {
            const gSegs = groupDocMaps[g].get(docId).segs;
            if (!gSegs.has(segIdx)) {
              allSame = false;
              let foundNear = false;
              for (let d = -2; d <= 2; d++) {
                if (gSegs.has(segIdx + d)) { foundNear = true; break; }
              }
              if (!foundNear) { allNear = false; break; }
            }
          }
          if (allSame) {
            bestSegIdx = segIdx;
            bestStartSec = st;
            sameSegHit = true;
            break;
          }
          if (allNear && bestSegIdx === -1) {
            bestSegIdx = segIdx;
            bestStartSec = st;
            nearSegHit = true;
          }
        }
        if (bestSegIdx === -1) {
          const firstPair = baseInfo.segs.entries().next().value;
          if (firstPair) {
            bestSegIdx = firstPair[0];
            bestStartSec = firstPair[1];
          }
        }
      }

      // Rank verified full transcripts above chapter outlines, same-segment co-occurrence highest
      let score = 0;
      if (trType !== 'chapter_outline') score += 50;
      if (sameSegHit) score += 40;
      else if (nearSegHit) score += 20;
      if (groupDocMaps.every(m => m.get(docId).exactHit)) score += 15;
      if (normQuery(title).includes(norm)) score += 25;
      if (hasTsFlag) score += 5;

      scoredDocs.push({
        docId, yid, title, speaker, category, trType,
        hasTimestamps: Boolean(hasTsFlag),
        hasAudio: Boolean(hasAudioFlag),
        durationStr: durStr || '',
        bestSegIdx,
        bestStartSec,
        sameSegHit,
        score
      });
    });

    scoredDocs.sort((a, b) => b.score - a.score);
    const totalLessonsMatched = scoredDocs.length;
    const topSlice = scoredDocs.slice(0, limit);

    // Fetch verbatim excerpts from the top matched lesson JSONs in parallel (tiny ~25KB files)
    const e = eng();
    const hydrated = await Promise.all(topSlice.map(async doc => {
      const tr = await fetchLessonTranscriptCached(doc.yid);
      let excerptRaw = '';
      let segStart = doc.hasTimestamps && doc.bestStartSec >= 0 ? doc.bestStartSec : null;
      let segTs = '';
      let matchedSegIdx = doc.bestSegIdx;

      if (tr && Array.isArray(tr.segments) && tr.segments.length) {
        const segs = tr.segments;
        // Try the indexed segment first, then scan for the sharpest full-query match in this lesson
        let chosen = (matchedSegIdx >= 0 && segs[matchedSegIdx]) ? segs[matchedSegIdx] : null;
        const textOf = s => (s && (s.content_ur || s.content || '')) || '';
        const matchesAll = s => (e && e.matchesDiacriticAware) ? e.matchesDiacriticAware(textOf(s), q) : normQuery(textOf(s)).includes(norm);

        if (!chosen || !matchesAll(chosen)) {
          for (let i = 0; i < segs.length; i++) {
            if (matchesAll(segs[i])) {
              chosen = segs[i];
              matchedSegIdx = i;
              break;
            }
          }
        }
        // For short 3-6s VTT cues, join immediate +/-1 neighbor cues into a coherent readable snippet while preserving the matched cue's exact timestamp
        if (chosen) {
          const hasSt = tr.hasTimestamps !== false && chosen.start_time !== null && chosen.start_time !== undefined && Number.isFinite(Number(chosen.start_time));
          segStart = hasSt ? Math.max(0, Math.floor(Number(chosen.start_time))) : null;
          segTs = hasSt ? (chosen.formatted_timestamp || fmtTime(segStart, false)) : '';
          const txt = textOf(chosen);
          if (hasSt && txt.length < 120 && segs.length > 1) {
            const parts = [];
            if (matchedSegIdx > 0) parts.push(textOf(segs[matchedSegIdx - 1]));
            parts.push(txt);
            if (matchedSegIdx + 1 < segs.length) parts.push(textOf(segs[matchedSegIdx + 1]));
            excerptRaw = parts.filter(Boolean).join(' ');
          } else {
            excerptRaw = txt;
          }
        }
      }

      return {
        youtubeId: doc.yid,
        videoId: `yt-auto-vid-${doc.yid}`,
        videoTitle: doc.title,
        speaker: doc.speaker,
        category: doc.category,
        transcriptType: doc.trType,
        hasTimestamps: doc.hasTimestamps && segStart !== null,
        hasAudio: doc.hasAudio,
        startSec: segStart,
        timestamp: segTs,
        excerptUr: excerptRaw || doc.title,
        excerptHtml: extractHighlightedSnippet(excerptRaw || doc.title, q, 240)
      };
    }));

    return {
      matches: hydrated,
      totalLessonsMatched,
      manifest,
      engineLabel: 'Sharded Full-Text Index'
    };
  }

  // Fixed legacy fallback over spoken-segments-index.json (reads row.u + row.r instead of timestamp row.t!)
  async function searchStaticSpokenSegmentsFallback(q) {
    if (!_staticSpokenSegmentsCache) {
      const j = await fetchPortalJsonFirst('api/jamiat-tube/spoken-segments-index.json');
      _staticSpokenSegmentsCache = (j && Array.isArray(j.segments)) ? j.segments : [];
    }
    const list = _staticSpokenSegmentsCache || [];
    const e = eng();
    const c = core();
    const allItems = (c && c.getAllItems) ? c.getAllItems() : [];
    const byYid = new Map();
    allItems.forEach(x => { if (x && x.youtubeId && !byYid.has(x.youtubeId)) byYid.set(x.youtubeId, x); });

    const hits = [];
    for (let i = 0; i < list.length && hits.length < 40; i++) {
      const row = list[i];
      const itemMeta = byYid.get(row.y);
      const bodyText = row.u || row.text || '';
      const romanText = row.r || '';
      const titleText = (itemMeta && itemMeta.title) || row.title || '';
      const hay = `${bodyText} ${romanText} ${titleText}`;
      const matched = (e && e.matchesDiacriticAware)
        ? e.matchesDiacriticAware(hay, q)
        : normQuery(hay).includes(normQuery(q));
      if (matched) {
        const hasTs = row.s !== null && row.s !== undefined && Number(row.s) >= 0 && row.t !== '';
        const sec = hasTs ? Number(row.s) : null;
        hits.push({
          youtubeId: row.y,
          videoId: (itemMeta && itemMeta.id) || `yt-auto-vid-${row.y}`,
          videoTitle: titleText,
          speaker: (itemMeta && itemMeta.speaker) || row.speaker || '',
          transcriptType: row.k || 'verified_final_timed',
          hasTimestamps: hasTs,
          startSec: sec,
          timestamp: hasTs ? (row.t || fmtTime(sec, false)) : '',
          excerptUr: bodyText,
          excerptHtml: extractHighlightedSnippet(bodyText, q, 240)
        });
      }
    }
    return hits;
  }

  window.setGlobalTranscriptSearchScope = function (scope) {
    _globalSearchScope = scope || 'all';
    window.runGlobalTranscriptSearchNow();
  };

  window.runGlobalTranscriptSearchNow = async function () {
    const inp = document.getElementById('jtGlobalTranscriptSearchInput');
    const panel = document.getElementById('jtGlobalTranscriptResultsBox');
    if (!inp || !panel) return;
    const q = (inp.value || '').trim();
    if (q.length < 2) {
      toast('براہِ کرم تلاش کے لیے کم از کم ۲ حروف درج کریں');
      return;
    }

    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    panel.classList.add('open');
    panel.innerHTML = '<div style="padding:14px; text-align:center; color:var(--yt-text-muted);"><i class="fas fa-spinner fa-spin"></i> مصدقہ تفریغات کے مکمل متن میں تلاش جاری ہے...</div>';

    let results = [];
    let totalMatched = 0;
    let engineLabel = 'Sharded Full-Text Index';

    try {
      // Primary: lightning-fast client-side sharded inverted full-text index (100% static-compatible, zero dead-tunnel latency!)
      const sharded = await searchShardedTranscriptIndex(q, { limit: 24, scope: _globalSearchScope });
      if (sharded) {
        results = sharded.matches;
        totalMatched = sharded.totalLessonsMatched;
        engineLabel = 'مکمل تفریغی انڈیکس';
      } else {
        engineLabel = 'Static Spoken Index';
        results = await searchStaticSpokenSegmentsFallback(q);
        totalMatched = results.length;
      }
    } catch (_) {
      engineLabel = 'Static Spoken Index';
      results = await searchStaticSpokenSegmentsFallback(q);
      totalMatched = results.length;
    }

    const elapsedMs = Math.max(1, Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0));

    const scopeBarHtml = `
      <div class="jt-search-scope-row" role="group" aria-label="تلاش کی قسم">
        <button type="button" class="jt-search-scope-chip ${_globalSearchScope === 'all' ? 'active' : ''}" onclick="setGlobalTranscriptSearchScope('all')">تمام تفریغات</button>
        <button type="button" class="jt-search-scope-chip ${_globalSearchScope === 'verified' ? 'active' : ''}" onclick="setGlobalTranscriptSearchScope('verified')">✅ مصدقہ مکمل تفریغات</button>
        <button type="button" class="jt-search-scope-chip ${_globalSearchScope === 'timed' ? 'active' : ''}" onclick="setGlobalTranscriptSearchScope('timed')">⏱️ وقت نشان والے دروس</button>
        <button type="button" class="jt-search-scope-chip ${_globalSearchScope === 'salafi_booklets' ? 'active' : ''}" onclick="setGlobalTranscriptSearchScope('salafi_booklets')">📚 خطبات و دروس شیخ عبد السلام سلفی حفظہ اللہ</button>
      </div>
    `;

    if (!results.length) {
      panel.innerHTML = `${scopeBarHtml}<div style="padding:16px; text-align:center; color:var(--yt-text-muted);">«${esc(q)}» کے مطابق تفریغ شدہ دروس کے متن میں کوئی نتیجہ نہیں ملا۔</div>`;
      return;
    }

    const c = core();
    const allItems = (c && c.getAllItems) ? c.getAllItems() : [];

    panel.innerHTML = `
      ${scopeBarHtml}
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px; font-size:0.82rem; color:var(--yt-text-sub);">
        <span><strong>${urNum(totalMatched)}</strong> دروس میں «<strong>${esc(q)}</strong>» ملا (ابتدائی ${urNum(results.length)} نتائج • ${urNum(elapsedMs)} ms • ${esc(engineLabel)})</span>
        <button type="button" class="jt-pill-btn" style="padding:2px 9px;" onclick="clearGlobalTranscriptSearch()">بند کریں</button>
      </div>
      ${results.map(hit => {
        const matchedItem = allItems.find(x => x.youtubeId === hit.youtubeId || x.id === hit.videoId);
        const playId = matchedItem ? matchedItem.id : hit.videoId;
        const hasTs = Boolean(hit.hasTimestamps && hit.startSec !== null && hit.startSec !== undefined);
        const secArg = hasTs ? Math.max(0, Math.floor(Number(hit.startSec))) : -1;
        const badgeHtml = hasTs
          ? `<span class="jt-seg-time">${esc(hit.timestamp || fmtTime(secArg, false))}</span>`
          : `<span class="jt-seg-time untimed-pill">📜 کتابی متن (بغیر وقت نشان)</span>`;
        const typeTag = hit.transcriptType === 'chapter_outline'
          ? '<span style="font-size:0.72rem; color:#b45309; margin-right:6px;">[فہرستِ مضامین]</span>'
          : '';
        const excerptHtml = hit.excerptHtml || esc(hit.excerptUr || hit.snippetUr || '');
        const safeQAttr = esc(q).replace(/'/g, '&#39;');
        return `
          <div class="jt-gts-hit jt-fts-hit-card" data-yt-id="${esc(hit.youtubeId)}" data-has-ts="${hasTs ? '1' : '0'}" onclick="openFtsTranscriptHit('${esc(playId)}', ${secArg}, '${safeQAttr}', ${hasTs ? 'true' : 'false'})">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <div style="font-weight:800; color:var(--yt-emerald); font-size:0.95rem;">
                ${badgeHtml}
                <span style="margin-right:7px;">${esc((matchedItem && matchedItem.title) || hit.videoTitle || hit.title || hit.youtubeId)}</span>
                ${typeTag}
              </div>
              <span style="font-size:0.78rem; color:var(--yt-text-sub);">🎙️ ${esc((matchedItem && matchedItem.speaker) || hit.speaker || '')}</span>
            </div>
            <div style="margin-top:5px; font-size:0.92rem; line-height:1.85;">${excerptHtml}</div>
          </div>
        `;
      }).join('')}
    `;
  };

  window.openFtsTranscriptHit = function (videoId, startSec, queryText, hasTimestamp) {
    const validTs = hasTimestamp !== false && startSec !== null && startSec !== undefined && Number(startSec) >= 0;
    if (window.playYtItem) {
      window.playYtItem(videoId, validTs ? Math.floor(Number(startSec)) : 0);
      setTimeout(() => {
        if (window.switchJtWorkspaceTab) window.switchJtWorkspaceTab('transcript');
        const inLessonInp = document.getElementById('jtTranscriptSearchInput');
        if (inLessonInp && queryText) {
          inLessonInp.value = queryText;
          if (window.onJtTranscriptSearchInput) window.onJtTranscriptSearchInput(queryText);
          setTimeout(() => {
            if (window.scrollToFirstTranscriptMatch) window.scrollToFirstTranscriptMatch();
          }, 260);
        }
      }, 650);
    }
  };

  // Multi-Format Transcript Export (SRT, Markdown, TXT, JSON, Book-Print View)
  window.printCurrentTranscriptBookView = function () {
    window.exportCurrentTranscriptFormat('print');
  };

  window.exportCurrentTranscriptFormat = function (fmt) {
    const e = eng();
    const tr = e && e.state && e.state.transcript;
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!tr || !Array.isArray(tr.segments) || !tr.segments.length) {
      toast('⚠️ اس درس کی تفریغ موجود نہیں ہے');
      return;
    }

    const hasTs = e && e.transcriptHasVerifiedTimestamps
      ? e.transcriptHasVerifiedTimestamps(tr)
      : (tr.hasTimestamps !== false && tr.segments.some(s => s && s.start_time !== null && s.start_time !== undefined));

    if (fmt === 'srt' && !hasTs) {
      toast('⚠️ اس درس میں مصدقہ وقت نشان (timestamps) موجود نہیں؛ فرضی SRT کے بجائے MD یا TXT ڈاؤن لوڈ کریں');
      return;
    }

    const title = (item && item.title) || tr.title || 'درس جمعیت ٹیوب';
    const speaker = (item && item.speaker) || tr.speaker || 'صوبائی جمعیت اہل حدیث ممبئی';
    const ytId = (item && item.youtubeId) || tr.youtubeId || 'lesson';
    const track = (e && e.state.transcriptTrack) || 'ur';

    const pickText = seg => track === 'ar'
      ? (seg.content_ar || seg.content_ur || seg.content || '')
      : (track === 'both' && seg.content_ar && seg.content_ar !== (seg.content_ur || seg.content)
          ? `${seg.content_ur || seg.content || ''}\n${seg.content_ar || ''}`.trim()
          : (seg.content_ur || seg.content || ''));

    const toSrtTime = s => {
      const sec = Math.max(0, Number(s) || 0);
      const hh = String(Math.floor(sec / 3600)).padStart(2, '0');
      const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
      const ss = String(Math.floor(sec % 60)).padStart(2, '0');
      const ms = String(Math.round((sec - Math.floor(sec)) * 1000)).padStart(3, '0');
      return `${hh}:${mm}:${ss},${ms}`;
    };

    if (fmt === 'print') {
      const win = window.open('', '_blank');
      if (!win) {
        toast('پرنٹ ونڈو کھولنے کے لیے پاپ اپ کی اجازت دیں');
        return;
      }
      const rows = tr.segments.map(seg => {
        const segHasTs = hasTs && seg.start_time !== null && seg.start_time !== undefined;
        const prefix = segHasTs ? `<strong style="color:#0a5c36; font-family:monospace;">[${fmtTime(Math.floor(Number(seg.start_time)), false)}]</strong> ` : '';
        return `<p style="margin:0 0 12px 0; line-height:2;">${prefix}${esc(pickText(seg))}</p>`;
      }).join('');
      win.document.write(`<!DOCTYPE html><html lang="ur" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)} — کتابی تفریغ</title></head><body style="font-family:'Noto Nastaliq Urdu','Amiri',serif; max-width:820px; margin:32px auto; padding:24px; color:#1c1917;"><div style="border-bottom:3px double #0a5c36; padding-bottom:14px; margin-bottom:20px;"><div style="color:#0a5c36; font-weight:700;">جمعیت ٹیوب • صوبائی جمعیت اہلِ حدیث ممبئی (@SubaiJamiatAhleHadeesMumbai)</div><h1 style="margin:8px 0; font-size:1.55rem;">${esc(title)}</h1><div>🎙️ مقرر: <strong>${esc(speaker)}</strong></div></div>${rows}<script>setTimeout(()=>window.print(),350);<\/script></body></html>`);
      win.document.close();
      return;
    }

    let content = '';
    let mime = 'text/plain;charset=utf-8';
    let ext = fmt;

    if (fmt === 'srt') {
      content = tr.segments.filter(s => s.start_time !== null && s.start_time !== undefined).map((seg, i) => {
        const st = Number(seg.start_time || 0);
        const en = Number(seg.end_time || (st + 6));
        return `${i + 1}\n${toSrtTime(st)} --> ${toSrtTime(en)}\n${pickText(seg)}\n`;
      }).join('\n');
      mime = 'application/x-subrip;charset=utf-8';
    } else if (fmt === 'md') {
      const header = `# ${title}\n\n- **مقرر:** ${speaker}\n- **ناشر:** جمعیت ٹیوب — صوبائی جمعیت اہلِ حدیث ممبئی (@SubaiJamiatAhleHadeesMumbai)\n- **ربط:** https://www.youtube.com/watch?v=${ytId}\n\n---\n\n`;
      content = header + tr.segments.map(seg => {
        const segHasTs = hasTs && seg.start_time !== null && seg.start_time !== undefined;
        return segHasTs ? `**[${fmtTime(seg.start_time, false)}]** ${pickText(seg)}` : pickText(seg);
      }).join('\n\n');
      mime = 'text/markdown;charset=utf-8';
    } else if (fmt === 'json') {
      content = JSON.stringify(tr, null, 2);
      mime = 'application/json;charset=utf-8';
    } else {
      ext = 'txt';
      content = `${title}\nمقرر: ${speaker}\nجمعیت ٹیوب (@SubaiJamiatAhleHadeesMumbai)\n\n` +
        tr.segments.map(seg => {
          const segHasTs = hasTs && seg.start_time !== null && seg.start_time !== undefined;
          return segHasTs ? `[${fmtTime(seg.start_time, false)}] ${pickText(seg)}` : pickText(seg);
        }).join('\n');
    }

    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `jamiat-tube-${ytId}-${track}.${ext}`;
    a.click();
    toast(`📥 تفریغ (${ext.toUpperCase()}) ڈاؤن لوڈ ہو گئی`);
  };

  // Inline Media Admin Segment Proofreader
  window.openAdminSegmentProofreader = function (segIdx) {
    const e = eng();
    if (!e || !e.state.user || e.state.user.role !== 'media_admin') return;
    const tr = e.state.transcript;
    if (!tr || !Array.isArray(tr.segments) || !tr.segments[segIdx]) return;
    const seg = tr.segments[segIdx];
    const row = document.querySelector(`.jt-transcript-seg[data-seg-idx="${segIdx}"]`);
    if (!row) return;

    row.onclick = null;
    row.innerHTML = `
      <div style="width:100%; display:flex; flex-direction:column; gap:7px;" onclick="event.stopPropagation()">
        <div style="font-size:0.8rem; font-weight:700; color:var(--yt-emerald);">✏️ عبارت نمبر ${urNum(segIdx + 1)} کی تصحیح (مقام ${fmtTime(seg.start_time || 0, false)})</div>
        <textarea id="jtProofUr_${segIdx}" rows="2" class="yt-textarea" placeholder="اردو متن...">${esc(seg.content_ur || seg.content || '')}</textarea>
        <textarea id="jtProofAr_${segIdx}" rows="2" class="yt-textarea" lang="ar" placeholder="عربی متن...">${esc(seg.content_ar || '')}</textarea>
        <div style="display:flex; gap:7px; justify-content:flex-end;">
          <button type="button" class="jt-pill-btn" onclick="window.JamiatTubeEngineAPI.renderTranscriptSegments()">منسوخ کریں</button>
          <button type="button" class="yt-create-btn" style="padding:5px 15px; font-size:0.82rem;" onclick="saveAdminSegmentProofread(${segIdx})">
            <i class="fas fa-save"></i> تصحیح محفوظ کریں
          </button>
        </div>
      </div>
    `;
  };

  window.saveAdminSegmentProofread = async function (segIdx) {
    const e = eng();
    if (!e || !e.state.transcript) return;
    const tr = e.state.transcript;
    const seg = tr.segments[segIdx];
    if (!seg) return;

    const newUr = ((document.getElementById(`jtProofUr_${segIdx}`) || {}).value || '').trim();
    const newAr = ((document.getElementById(`jtProofAr_${segIdx}`) || {}).value || '').trim();
    if (!newUr) {
      toast('⚠️ اردو عبارت خالی نہیں ہو سکتی');
      return;
    }

    const ytId = e.state.activeYoutubeId || tr.youtubeId;
    if (ytId) {
      const res = await apiJson(`/api/jamiat-tube/admin/transcripts/${encodeURIComponent(ytId)}`, {
        method: 'PUT',
        body: {
          segment_index: segIdx,
          content_ur: newUr,
          content_ar: newAr || undefined
        }
      });
      if (!res.ok) {
        toast(`⚠️ ${res.data.message || 'تفریغ سرور پر محفوظ نہ ہو سکی'}`);
        return;
      }
    }
    seg.content_ur = newUr;
    seg.content = newUr;
    if (newAr) seg.content_ar = newAr;
    toast('✓ عبارت کی تصحیح سرور اور FTS5 انڈیکس میں محفوظ ہو گئی');
    e.renderTranscriptSegments();
  };

  // ==========================================================================
  // 6. SEPARATE AUTHORIZED AUDIO ATTACHMENT & DEDICATED AUDIO HUB (PROMPT §4)
  // ==========================================================================

  window.openAttachAuthorizedAudioModal = function (optionalVideoId) {
    const e = eng();
    const c = core();
    if (!e || !e.state.user) {
      toast('🔒 الگ مجاز اصل آڈیو منسلک کرنے کے لیے پہلے تصدیق شدہ عالم یا میڈیا ایڈمن اکاؤنٹ سے لاگ اِن کریں');
      if (window.openJtAuthModal) window.openJtAuthModal(() => window.openAttachAuthorizedAudioModal(optionalVideoId), 'login');
      return;
    }
    if (e.state.user.role === 'scholar' && e.state.user.verification_status !== 'verified') {
      toast('🔒 مجاز آڈیو منسلک کرنے کے لیے آپ کے عالم اکاؤنٹ کی تصدیق ضروری ہے');
      window.openScholarMyVideosModal('profile');
      return;
    }

    const all = (c && c.getAllItems) ? c.getAllItems() : [];
    const target = optionalVideoId
      ? all.find(x => x.id === optionalVideoId || x.youtubeId === optionalVideoId)
      : (c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null);

    if (!target) {
      toast('⚠️ پہلے کوئی درس منتخب کریں');
      return;
    }
    _attachAudioTargetItem = target;
    const meta = document.getElementById('jtAttachAudioLessonMeta');
    if (meta) {
      meta.innerHTML = `<strong>منتخب درس:</strong> ${esc(target.title)}<br><span style="color:var(--yt-text-sub);">🎙️ ${esc(target.speaker || '')}</span>`;
    }
    const fileInp = document.getElementById('jtAttachAudioFileInput');
    if (fileInp) fileInp.value = '';
    const prog = document.getElementById('jtAttachAudioProgress');
    if (prog) prog.style.display = 'none';
    const modal = document.getElementById('jtAttachAudioModal');
    if (modal) modal.classList.add('open');
  };

  window.closeAttachAuthorizedAudioModal = function () {
    const modal = document.getElementById('jtAttachAudioModal');
    if (modal) modal.classList.remove('open');
  };

  window.submitAttachAuthorizedAudio = async function (ev) {
    ev.preventDefault();
    const e = eng();
    const c = core();
    if (!e || !_attachAudioTargetItem) return;
    const fileInp = document.getElementById('jtAttachAudioFileInput');
    const file = (fileInp && fileInp.files && fileInp.files[0]) || null;
    if (!file) {
      toast('⚠️ براہِ کرم مجاز آڈیو فائل منتخب کریں');
      return;
    }

    const btn = document.getElementById('jtAttachAudioSubmitBtn');
    const prog = document.getElementById('jtAttachAudioProgress');
    if (btn) btn.disabled = true;
    if (prog) {
      prog.style.display = 'block';
      prog.textContent = 'مجاز آڈیو فائل اپ لوڈ ہو رہی ہے...';
    }

    try {
      const uploadId = await e.uploadFileResumable(file, 'audio', (rec, tot) => {
        const pct = tot > 0 ? Math.round((rec / tot) * 100) : 0;
        if (prog) prog.textContent = `اپ لوڈ جاری ہے: ${urNum(pct)}٪`;
      });

      const res = await apiJson(`/api/jamiat-tube/lessons/${encodeURIComponent(_attachAudioTargetItem.id)}/authorized-audio`, {
        method: 'POST',
        body: {
          audio_upload_id: uploadId,
          youtube_id: _attachAudioTargetItem.youtubeId || '',
          title: _attachAudioTargetItem.title || '',
          speaker: _attachAudioTargetItem.speaker || '',
          category: _attachAudioTargetItem.category || '',
          duration: _attachAudioTargetItem.duration || ''
        }
      });

      if (!res.ok) {
        toast(`⚠️ ${res.data.message || 'آڈیو منسلک نہ ہو سکی'}`);
        return;
      }

      const streamUrl = res.data.authorizedAudioUrl || `/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(_attachAudioTargetItem.id)}`;
      _attachAudioTargetItem.authorizedAudioUrl = streamUrl;
      _attachAudioTargetItem.hasAuthorizedAudio = true;
      if (e.state.activeVideoId === _attachAudioTargetItem.id) {
        e.state.videoExtras.authorizedAudioUrl = streamUrl;
        e.updateAudioOnlyButtonState(_attachAudioTargetItem);
      }

      window.closeAttachAuthorizedAudioModal();
      toast(res.data.message || 'الحمد للہ! الگ مجاز اصل آڈیو منسلک ہو گئی — اب «صرف آڈیو» فعال ہے');
      await hydrateAuthorizedAudioCatalog();
      if (c && c.renderAllSections) c.renderAllSections();
      if (e.state.adminSection === 'audio_admin') {
        await window.renderJtAdminCustomSection('audio_admin');
      }
    } catch (err) {
      toast(`⚠️ ${(err && err.message) || 'اپ لوڈ میں رکاوٹ پیش آئی'}`);
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  let _audioCatalogCache = [];
  let _audioHubQuery = '';
  let _audioHubSourceFilter = 'all'; // all | playable | drive_folder1 | drive_folder2
  let _audioHubRenderLimit = 24;
  let _audioHubSearchDebounce = null;
  let _audioHubLiveStreamBase = null;
  let _audioHubPlaybackRate = 1;

  async function hydrateAuthorizedAudioCatalog(forceRefresh) {
    if (_audioCatalogCache.length && !forceRefresh) return _audioCatalogCache;
    const byYt = new Map();

    // 1. Load verified static authorized audio catalog (1,583+ Google Drive audio lessons)
    const staticCat = await fetchPortalJsonFirst('api/jamiat-tube/authorized-audio-catalog.json');
    if (staticCat && Array.isArray(staticCat.items)) {
      if (staticCat.liveStreamBase) _audioHubLiveStreamBase = String(staticCat.liveStreamBase).replace(/\/+$/, '');
      staticCat.items.forEach(a => {
        if (!a || !a.youtubeId) return;
        byYt.set(a.youtubeId, Object.assign({}, a));
      });
    }

    // 2. Discover healthy live Google Drive audio streaming origin (same-origin / audio-origin.json Worker / local engine)
    let discoveredOrigin = window.__JAMIAT_TUBE_LIVE_AUDIO_ORIGIN__ || '';
    if (!discoveredOrigin && typeof window.__discoverJamiatTubeAudioOrigin === 'function') {
      try {
        discoveredOrigin = (await window.__discoverJamiatTubeAudioOrigin(Boolean(forceRefresh))) || '';
      } catch (_) {}
    }
    if (discoveredOrigin) {
      _audioHubLiveStreamBase = discoveredOrigin.replace(/\/+$/, '');
    }

    // 3. Probe live server authorized audio catalog (merges any local overrides + live Drive stream URLs)
    try {
      const res = await apiJson('/api/jamiat-tube/public/authorized-audio-catalog');
      if (res.ok && Array.isArray(res.data.items)) {
        if (res.data.liveStreamBase && !_audioHubLiveStreamBase) {
          _audioHubLiveStreamBase = String(res.data.liveStreamBase).replace(/\/+$/, '');
        }
        res.data.items.forEach(a => {
          const yid = a.youtubeId || (a.videoId || '').replace(/^yt-auto-(?:vid|reel)-/, '');
          const prev = yid ? (byYt.get(yid) || {}) : {};
          let streamUrl = a.authorizedAudioUrl || a.audioStreamUrl || prev.authorizedAudioUrl || '';
          if (streamUrl && streamUrl.startsWith('/') && _audioHubLiveStreamBase && _audioHubLiveStreamBase !== window.location.origin) {
            streamUrl = `${_audioHubLiveStreamBase}${streamUrl}`;
          }
          const merged = Object.assign({}, prev, a, {
            youtubeId: yid || prev.youtubeId || '',
            playableStream: Boolean(streamUrl),
            authorizedAudioUrl: streamUrl
          });
          if (merged.youtubeId) byYt.set(merged.youtubeId, merged);
        });
      }
    } catch (_) {}

    // 4. If a verified live Drive streaming origin is active, ensure every Drive-backed record has a direct stream URL
    if (_audioHubLiveStreamBase) {
      const isSameOrigin = _audioHubLiveStreamBase === window.location.origin;
      const prefix = isSameOrigin ? '' : _audioHubLiveStreamBase;
      byYt.forEach((rec, yid) => {
        if (!rec.authorizedAudioUrl && rec.driveFileId) {
          const streamUrl = `${prefix}/api/jamiat-tube/public/lesson-audio/${encodeURIComponent(yid)}`;
          rec.authorizedAudioUrl = streamUrl;
          rec.audioStreamUrl = streamUrl;
          rec.playableStream = true;
          rec.accessStatus = 'verified_drive_live_stream';
        }
      });
    }

    const items = Array.from(byYt.values());
    _audioCatalogCache = items;

    const badge = document.getElementById('tabBadgeAudio');
    if (badge) badge.textContent = urNum(items.length);

    const c = core();
    const playableRows = items.filter(x => Boolean(x.authorizedAudioUrl));
    if (c && c.setAuthorizedAudioMap && playableRows.length) {
      c.setAuthorizedAudioMap(playableRows);
    }
    // Attach verified Drive audio metadata + playable URLs to all gallery catalog items
    if (c && c.getAllItems) {
      const all = c.getAllItems();
      all.forEach(v => {
        if (!v || !v.youtubeId) return;
        const m = byYt.get(v.youtubeId);
        if (m) {
          v.authorizedAudioMeta = {
            availableOnDrive: Boolean(m.driveFileId || m.availableOnDrive),
            driveFileId: m.driveFileId || '',
            filename: m.filename || '',
            mimeType: m.mimeType || 'audio/mpeg',
            sizeBytes: m.sizeBytes || 0,
            accessStatus: m.accessStatus || 'private_drive_requires_authorized_host_or_proxy'
          };
          if (m.authorizedAudioUrl) {
            v.authorizedAudioUrl = m.authorizedAudioUrl;
            v.hasAuthorizedAudio = true;
          }
        }
      });
      const e = eng();
      const curPlaying = c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
      if (e && e.updateAudioOnlyButtonState && curPlaying) {
        e.updateAudioOnlyButtonState(curPlaying);
      }
    }
    return items;
  }

  window.playLessonDirectlyInAudioMode = function (videoId, startAtSec) {
    if (window.prewarmJtDriveAudio) {
      window.prewarmJtDriveAudio(videoId);
    }
    if (!window.playYtItem) return;
    const seekSec = Math.max(0, Number(startAtSec) || 0);
    window.playYtItem(videoId, seekSec);
    if (window.switchJtWorkspaceTab) {
      window.switchJtWorkspaceTab('transcript');
    }
    setTimeout(() => {
      const e = eng();
      if (e && !e.state.audioOnlyActive && window.toggleJtAuthorizedAudioOnly) {
        window.toggleJtAuthorizedAudioOnly();
      }
    }, 180);
  };

  window.setJtAudioHubSpeed = function (rateNum) {
    const r = Number(rateNum) || 1;
    _audioHubPlaybackRate = r;
    document.querySelectorAll('#jtAudioHubContainer audio[data-jt-yt-id]').forEach(aud => {
      aud.playbackRate = r;
    });
    document.querySelectorAll('#jtAudioHubContainer [data-jt-hub-spd]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.getAttribute('data-jt-hub-spd')) === r);
    });
    toast(`⚡ آڈیو ہب پلے بیک رفتار: ${urNum(r)}x`);
  };

  window.onJtAudioHubSearchInput = function (val) {
    _audioHubQuery = String(val || '');
    _audioHubRenderLimit = 24;
    clearTimeout(_audioHubSearchDebounce);
    _audioHubSearchDebounce = setTimeout(() => {
      window.renderJtAudioHubTab(true);
    }, 200);
  };

  window.setJtAudioHubSourceFilter = function (flt) {
    _audioHubSourceFilter = flt || 'all';
    _audioHubRenderLimit = 24;
    window.renderJtAudioHubTab(true);
  };

  window.loadMoreJtAudioHubCards = function () {
    _audioHubRenderLimit += 24;
    window.renderJtAudioHubTab(true);
  };

  function bindAudioHubMediaSessionAndExclusivity(containerEl, itemsByYt) {
    if (!containerEl) return;
    const e = eng();
    containerEl.querySelectorAll('audio[data-jt-yt-id]').forEach(aud => {
      aud.playbackRate = _audioHubPlaybackRate || 1;
      if (aud.dataset.msBound) return;
      aud.dataset.msBound = '1';
      const yid = aud.getAttribute('data-jt-yt-id');
      const item = itemsByYt.get(yid);
      if (e && e.syncMediaSessionForAudio && item) {
        e.syncMediaSessionForAudio(aud, item);
      }
      aud.addEventListener('play', () => {
        aud.playbackRate = _audioHubPlaybackRate || 1;
        document.querySelectorAll('audio').forEach(other => {
          if (other !== aud && !other.paused) {
            try { other.pause(); } catch (_) {}
          }
        });
      });
    });
  }

  let _lastSyncedTopSearch = '';

  window.renderJtAudioHubTab = async function (fromAudioSearch) {
    const box = document.getElementById('jtAudioHubContainer');
    if (!box) return;
    const items = await hydrateAuthorizedAudioCatalog();
    const c = core();
    const allLessons = (c && c.getAllItems ? c.getAllItems() : []).filter(x => !x.isReel && x.type !== 'playlist_item');

    // Sync with top gallery search query whenever #ytSearchInput changes
    const topSearchEl = document.getElementById('ytSearchInput');
    if (!fromAudioSearch && topSearchEl) {
      const topVal = topSearchEl.value || '';
      if (topVal !== _lastSyncedTopSearch) {
        _lastSyncedTopSearch = topVal;
        _audioHubQuery = topVal;
      }
    }

    const q = (_audioHubQuery || '').trim();
    const e = eng();
    const audioYtSet = new Set(items.map(x => x.youtubeId).filter(Boolean));
    const itemsByYt = new Map(items.map(x => [x.youtubeId, x]));

    let filtered = items.slice();
    if (_audioHubSourceFilter === 'playable') {
      filtered = filtered.filter(a => Boolean(a.authorizedAudioUrl));
    } else if (_audioHubSourceFilter === 'drive_folder1') {
      filtered = filtered.filter(a => a.source === 'drive_folder1_youtube_tafreegh');
    } else if (_audioHubSourceFilter === 'drive_folder2') {
      filtered = filtered.filter(a => a.source === 'drive_folder2_sheikh_salafi');
    }

    let matchedExcerptsByYt = new Map();
    if (q.length >= 2) {
      // 1. Metadata match (title, speaker, category, filename)
      const metaHitIds = new Set();
      filtered.forEach(a => {
        const hay = `${a.title || ''} ${a.speaker || ''} ${a.category || ''} ${a.filename || ''}`;
        const ok = (e && e.matchesDiacriticAware) ? e.matchesDiacriticAware(hay, q) : normQuery(hay).includes(normQuery(q));
        if (ok) metaHitIds.add(a.youtubeId);
      });
      // 2. Full-text transcript match restricted to lessons in the Audio Hub!
      try {
        const trSearch = await searchShardedTranscriptIndex(q, { limit: 60, scope: 'all', onlyYoutubeIds: audioYtSet });
        if (trSearch && Array.isArray(trSearch.matches)) {
          trSearch.matches.forEach(m => {
            if (m && m.youtubeId) {
              metaHitIds.add(m.youtubeId);
              matchedExcerptsByYt.set(m.youtubeId, m);
            }
          });
        }
      } catch (_) {}
      filtered = filtered.filter(a => metaHitIds.has(a.youtubeId));
      // Put lessons with direct transcript text hits or title hits first
      filtered.sort((a, b) => (matchedExcerptsByYt.has(b.youtubeId) ? 1 : 0) - (matchedExcerptsByYt.has(a.youtubeId) ? 1 : 0));
    }

    const playableCount = items.filter(a => Boolean(a.authorizedAudioUrl)).length;
    const f1Count = items.filter(a => a.source === 'drive_folder1_youtube_tafreegh').length;
    const f2Count = items.filter(a => a.source === 'drive_folder2_sheikh_salafi').length;

    const speedChipsHtml = [1, 1.25, 1.5, 2]
      .map(
        r =>
          `<button type="button" data-jt-hub-spd="${r}" class="jt-search-scope-chip ${_audioHubPlaybackRate === r ? 'active' : ''}" onclick="setJtAudioHubSpeed(${r})" title="پلے بیک رفتار ${r}x">${urNum(r)}x</button>`
      )
      .join('');

    const toolbarHtml = `
      <div class="jt-audio-hub-toolbar">
        <div style="display:flex; align-items:center; gap:8px; flex:1; min-width:240px;">
          <label for="jtAudioHubSearchInput" class="sr-only">صوتی دروس اور تفریغی متن میں تلاش</label>
          <input
            type="search"
            id="jtAudioHubSearchInput"
            class="jt-audio-hub-search-input"
            value="${esc(_audioHubQuery)}"
            placeholder="صوتی دروس کے عنوان، مقرر یا مکمل تفریغی متن میں تلاش کریں (مثلاً: اللہ، سورۃ الحجرات، توحید)..."
            oninput="onJtAudioHubSearchInput(this.value)"
          />
          ${q ? `<button type="button" class="jt-pill-btn" onclick="onJtAudioHubSearchInput('')">صاف کریں</button>` : ''}
        </div>
        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
          <button type="button" class="jt-search-scope-chip ${_audioHubSourceFilter === 'all' ? 'active' : ''}" onclick="setJtAudioHubSourceFilter('all')">کل مصدقہ (${urNum(items.length)})</button>
          ${playableCount > 0 ? `<button type="button" class="jt-search-scope-chip ${_audioHubSourceFilter === 'playable' ? 'active' : ''}" onclick="setJtAudioHubSourceFilter('playable')">⚡ فوری ڈرائیو پلے (${urNum(playableCount)})</button>` : ''}
          <button type="button" class="jt-search-scope-chip ${_audioHubSourceFilter === 'drive_folder1' ? 'active' : ''}" onclick="setJtAudioHubSourceFilter('drive_folder1')">🎙️ جمعیت یوٹیوب تفریغ (${urNum(f1Count)})</button>
          <button type="button" class="jt-search-scope-chip ${_audioHubSourceFilter === 'drive_folder2' ? 'active' : ''}" onclick="setJtAudioHubSourceFilter('drive_folder2')">📚 شیخ عبد السلام سلفی (${urNum(f2Count)})</button>
          <span style="margin-right:4px; font-size:0.78rem; color:var(--yt-text-muted);">رفتار:</span>
          ${speedChipsHtml}
        </div>
      </div>
    `;

    const archiveNoticeHtml = playableCount === 0 && items.length > 0 ? `
      <div class="jt-transcript-notice" style="background:rgba(245,158,11,0.09); border-color:rgba(245,158,11,0.32); margin-bottom:14px;">
        <span><i class="fas fa-info-circle" style="color:#b45309;"></i> <strong>آڈیو رسائی کی مصدقہ صورتحال:</strong> تمام ${urNum(items.length)} دروس کی مجاز اصل آڈیو فائلیں (MP3) گوگل ڈرائیو آرکائیو میں محفوظ ہیں۔ مقامی ڈرائیو اسٹریمنگ سرور (<code>node scripts/local-staging-server.js</code>) یا Cloudflare Drive Audio Worker فعال ہوتے ہی تمام دروس براہِ راست گوگل ڈرائیو سے برق رفتاری کے ساتھ پلے ہوتے ہیں۔</span>
      </div>
    ` : '';

    const attachBarHtml = `
      <div style="padding:12px 16px; background:var(--yt-surface); border:1px solid var(--yt-border); border-radius:14px; margin-bottom:16px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">
        <div style="font-size:0.86rem;">
          <strong style="color:var(--yt-emerald);"><i class="fas fa-plus-circle"></i> کسی موجودہ درس کی الگ مجاز اصل آڈیو فائل منسلک کریں:</strong>
          <span style="color:var(--yt-text-sub);"> (تصدیق شدہ علمائے کرام اور میڈیا ایڈمن)</span>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; flex:1; min-width:240px; justify-content:flex-end;">
          <select id="jtPublicPickAudioLessonSel" class="yt-select" style="max-width:340px;">
            ${allLessons.slice(0, 80).map(v => `<option value="${esc(v.id)}">${esc(v.title)} — ${esc(v.speaker || '')}</option>`).join('')}
          </select>
          <button type="button" class="yt-create-btn" style="padding:7px 14px; font-size:0.84rem;" onclick="openAttachAuthorizedAudioModal(document.getElementById('jtPublicPickAudioLessonSel').value)">
            <i class="fas fa-headphones-alt"></i> + مجاز آڈیو
          </button>
        </div>
      </div>
    `;

    if (!filtered.length) {
      box.innerHTML = `
        ${toolbarHtml}
        ${archiveNoticeHtml}
        <div style="padding:36px; text-align:center; background:var(--yt-surface); border:1px dashed var(--yt-border); border-radius:18px; color:var(--yt-text-sub);">
          <i class="fas fa-search" style="font-size:2rem; color:var(--yt-emerald); margin-bottom:10px; display:block;"></i>
          <h3 style="margin:0 0 6px 0; color:var(--yt-text);">${q ? `«${esc(q)}» کے مطابق کوئی صوتی درس یا تفریغی حوالہ نہیں ملا` : 'الگ مجاز اصل آڈیو ذخیرہ'}</h3>
          <p style="max-width:620px; margin:0 auto; line-height:1.85;">
            ${q ? 'کوئی دوسرا لفظ یا املا آزمائیں، یا فلٹر کو «کل مصدقہ» پر تبدیل کریں۔' : 'کوئی صوتی ریکارڈ دستیاب نہیں۔'}
          </p>
        </div>
      `;
      bindAudioHubInputIme();
      return;
    }

    const slice = filtered.slice(0, _audioHubRenderLimit);
    const remaining = filtered.length - slice.length;

    box.innerHTML = `
      ${toolbarHtml}
      ${archiveNoticeHtml}
      ${attachBarHtml}
      <div style="margin-bottom:10px; font-size:0.85rem; color:var(--yt-text-sub);">
        ${q ? `«<strong>${esc(q)}</strong>» کے لیے <strong>${urNum(filtered.length)}</strong> صوتی دروس/تفریغات ملیں` : `کل <strong>${urNum(filtered.length)}</strong> مصدقہ گوگل ڈرائیو صوتی دروس`} (نمائش: ${urNum(slice.length)})
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(310px, 1fr)); gap:16px;">
        ${slice.map(a => {
          const streamUrl = a.authorizedAudioUrl || '';
          const isPlayable = Boolean(streamUrl);
          const mb = a.sizeBytes ? `${(a.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : '';
          const hitInfo = matchedExcerptsByYt.get(a.youtubeId);
          const excerptBox = hitInfo ? `
            <div style="padding:8px 10px; border-radius:10px; background:rgba(10,92,54,0.06); border-right:3px solid var(--yt-emerald); font-size:0.84rem; line-height:1.75;">
              ${hitInfo.hasTimestamps && hitInfo.timestamp ? `<span class="jt-seg-time" style="margin-left:6px;">${esc(hitInfo.timestamp)}</span>` : ''}
              ${hitInfo.excerptHtml || esc(hitInfo.excerptUr || '')}
            </div>
          ` : '';
          const openSecArg = hitInfo && hitInfo.hasTimestamps && hitInfo.startSec !== null ? hitInfo.startSec : 0;
          const safeQAttr = esc(q).replace(/'/g, '&#39;');
          const statusPill = isPlayable
            ? '<span class="jt-audio-status-pill playable"><i class="fas fa-bolt"></i> گوگل ڈرائیو لائیو اسٹریم</span>'
            : `<span class="jt-audio-status-pill archive-only"><i class="fas fa-archive"></i> مصدقہ ڈرائیو آڈیو ${mb ? `• ${urNum(mb)}` : ''}</span>`;
          return `
            <div
              onpointerenter="window.prewarmJtDriveAudio && window.prewarmJtDriveAudio('${esc(a.youtubeId)}')"
              onfocusin="window.prewarmJtDriveAudio && window.prewarmJtDriveAudio('${esc(a.youtubeId)}')"
              ontouchstart="window.prewarmJtDriveAudio && window.prewarmJtDriveAudio('${esc(a.youtubeId)}')"
              style="padding:16px; background:var(--yt-surface); border:1.5px solid rgba(10,92,54,0.24); border-radius:16px; display:flex; flex-direction:column; gap:10px; box-shadow:0 8px 22px rgba(10,92,54,0.06);"
            >
              <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
                ${statusPill}
                ${a.duration ? `<span style="font-size:0.8rem; color:var(--yt-text-muted);">${urNum(a.duration)}</span>` : ''}
              </div>
              <h3 style="margin:0; font-size:1.04rem; line-height:1.6;">${esc(a.title)}</h3>
              <div style="font-size:0.86rem; color:var(--yt-emerald); font-weight:700;">🎙️ ${esc(a.speaker || 'صوبائی جمعیت اہل حدیث ممبئی')}</div>
              ${excerptBox}
              ${isPlayable
                ? `<audio controls loading="lazy" playsinline preload="none" crossorigin="anonymous" data-jt-yt-id="${esc(a.youtubeId)}" src="${esc(streamUrl)}" style="width:100%; height:38px;"></audio>`
                : ''
              }
              <div style="display:flex; justify-content:space-between; gap:8px; margin-top:auto;">
                ${isPlayable
                  ? `<button type="button" class="yt-create-btn" style="flex:1; justify-content:center; padding:7px 12px; font-size:0.84rem;" onclick="playLessonDirectlyInAudioMode('${esc(a.videoId)}', ${openSecArg})">
                       <i class="fas fa-headphones-alt"></i> تفریغ کے ساتھ سنیں
                     </button>
                     <a href="${esc(streamUrl)}" download class="jt-pill-btn" style="text-decoration:none;" title="مجاز آڈیو ڈاؤن لوڈ"><i class="fas fa-download"></i></a>`
                  : `<button type="button" class="yt-create-btn" style="flex:1; justify-content:center; padding:7px 12px; font-size:0.84rem;" onclick="openFtsTranscriptHit('${esc(a.videoId)}', ${openSecArg}, '${safeQAttr}', ${hitInfo && hitInfo.hasTimestamps ? 'true' : 'false'})">
                       <i class="fas fa-book-reader"></i> درس + مکمل تفریغ کھولیں
                     </button>`
                }
              </div>
            </div>
          `;
        }).join('')}
      </div>
      ${remaining > 0 ? `
        <div style="text-align:center; margin-top:18px;">
          <button type="button" class="yt-create-btn" onclick="loadMoreJtAudioHubCards()" style="padding:9px 24px;">
            مزید صوتی دروس لوڈ کریں (${urNum(remaining)} باقی)
          </button>
        </div>
      ` : ''}
    `;
    bindAudioHubInputIme();
    bindAudioHubMediaSessionAndExclusivity(box, itemsByYt);
  };

  function bindAudioHubInputIme() {
    const inp = document.getElementById('jtAudioHubSearchInput');
    if (inp && !inp.dataset.imeBound) {
      inp.dataset.imeBound = '1';
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          if (ev.isComposing || ev.keyCode === 229) return;
          _audioHubQuery = inp.value;
          window.renderJtAudioHubTab(true);
        }
      });
    }
  }

  // ==========================================================================
  // 7. SLEEP TIMER, STUDY FOCUS MODE, CLIP CUTTER, FAWA'ID, ISTIFTA,
  //    COMMUNITY POLLS, COURSES/QUIZZES, AL-KUNNASHAH & COMMAND PALETTE
  // ==========================================================================

  // Sleep Timer
  window.setJtSleepTimer = function (minutesStr) {
    const mins = parseInt(minutesStr || '0', 10) || 0;
    if (_sleepTimerId) {
      clearInterval(_sleepTimerId);
      _sleepTimerId = null;
    }
    const sel = document.getElementById('jtSleepTimerSelect');
    if (mins <= 0) {
      _sleepRemainingSec = 0;
      toast('🌙 نیند ٹائمر بند کر دیا گیا');
      return;
    }
    _sleepRemainingSec = mins * 60;
    toast(`🌙 نیند ٹائمر فعال: ${urNum(mins)} منٹ بعد پلے بیک خودکار رک جائے گا`);

    _sleepTimerId = setInterval(() => {
      _sleepRemainingSec -= 1;
      if (_sleepRemainingSec <= 0) {
        clearInterval(_sleepTimerId);
        _sleepTimerId = null;
        const aud = document.getElementById('jtAuthorizedAudioEl');
        if (aud && !aud.paused) aud.pause();
        const vid = document.getElementById('itubeDirectVideo');
        if (vid && !vid.paused) vid.pause();
        const ifr = document.getElementById('itubeMainIframe');
        if (ifr && ifr.contentWindow) {
          try {
            ifr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
          } catch (_) {}
        }
        if (sel) sel.value = '0';
        toast('🌙 مقررہ وقت مکمل ہونے پر نیند ٹائمر نے پلے بیک روک دیا');
      }
    }, 1000);
  };

  // Study Focus Mode
  window.toggleJtStudyFocusMode = function () {
    const active = document.body.classList.toggle('jt-study-focus-mode');
    const btn = document.getElementById('jtFocusModeBtn');
    if (btn) btn.classList.toggle('active', active);
    toast(active ? '🕯️ یکسوئی و مطالعہ فوکس موڈ فعال (بند کرنے کے لیے دوبارہ دبائیں یا Esc)' : 'مطالعہ فوکس موڈ بند کر دیا گیا');
  };

  // Clip Cutter
  window.openJtClipCutterModal = function () {
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const cur = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
    const stInp = document.getElementById('jtClipStartSec');
    const enInp = document.getElementById('jtClipEndSec');
    const ttInp = document.getElementById('jtClipTitleInput');
    const resBox = document.getElementById('jtClipResultBox');
    if (stInp) stInp.value = String(cur);
    if (enInp) enInp.value = String(cur + 45);
    if (ttInp) ttInp.value = `${item.title} — منتخب علمی نکتہ`;
    if (resBox) resBox.style.display = 'none';
    const modal = document.getElementById('jtClipCutterModal');
    if (modal) modal.classList.add('open');
  };

  window.closeJtClipCutterModal = function () {
    const modal = document.getElementById('jtClipCutterModal');
    if (modal) modal.classList.remove('open');
  };

  window.submitJtClipCreate = async function (ev) {
    ev.preventDefault();
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const clip_title = ((document.getElementById('jtClipTitleInput') || {}).value || '').trim();
    const start_sec = parseInt(((document.getElementById('jtClipStartSec') || {}).value || '0'), 10) || 0;
    const end_sec = parseInt(((document.getElementById('jtClipEndSec') || {}).value || '30'), 10) || 30;
    const created_by_name = ((document.getElementById('jtClipCreatorInput') || {}).value || '').trim() || 'طالبِ علم';

    const res = await apiJson('/api/jamiat-tube/clips', {
      method: 'POST',
      body: {
        video_id: item.id,
        youtube_id: item.youtubeId || '',
        video_title: item.title || '',
        speaker: item.speaker || '',
        clip_title,
        start_sec,
        end_sec,
        created_by_name
      }
    });

    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'کلپ تیار کرنے میں خرابی'}`);
      return;
    }

    const clip = res.data.clip;
    const clipId = clip.clipId || clip.id;
    const savedLocal = readLocal(V25_STORAGE.SAVED_CLIPS, []);
    savedLocal.unshift(Object.assign({ id: clipId }, clip));
    writeLocal(V25_STORAGE.SAVED_CLIPS, savedLocal.slice(0, 50));

    const u = new URL(window.location.href.split('#')[0]);
    u.searchParams.set('clip', clipId);
    const shareUrl = u.toString();

    const resBox = document.getElementById('jtClipResultBox');
    if (resBox) {
      resBox.style.display = 'block';
      resBox.innerHTML = `
        <div><strong>✂️ کلپ تیار ہو گیا!</strong> (${fmtTime(clip.startSec, false)} تا ${fmtTime(clip.endSec, false)})</div>
        <div style="margin-top:5px; word-break:break-all; direction:ltr; font-family:monospace; font-size:0.78rem;">${esc(shareUrl)}</div>
        <button type="button" class="jt-pill-btn" style="margin-top:6px; background:#0a5c36; color:#fff;" onclick="navigator.clipboard.writeText('${esc(shareUrl)}'); window.showYtToast && window.showYtToast('🔗 کلپ کا لنک کاپی ہو گیا');">
          <i class="fas fa-copy"></i> کلپ لنک کاپی کریں
        </button>
      `;
    }
    toast('✂️ علمی کلپ محفوظ ہو گیا');
    loadLessonClips(item.id);
    window.renderJtLibraryExtras();
  };

  window.openJtSharedClipById = async function (clipId) {
    const res = await apiJson(`/api/jamiat-tube/clips/${encodeURIComponent(clipId)}`);
    if (!res.ok || !res.data.clip) return;
    const cl = res.data.clip;
    const c = core();
    const all = (c && c.getAllItems) ? c.getAllItems() : [];
    const target = all.find(x => x.id === cl.videoId || (cl.youtubeId && x.youtubeId === cl.youtubeId));
    if (target && window.playYtItem) {
      window.playYtItem(target.id, cl.startSec);
      setTimeout(() => {
        const e = eng();
        if (e) {
          e.state.abLoop = { a: cl.startSec, b: cl.endSec, active: true };
          toast(`✂️ علمی کلپ «${cl.clipTitle}» (${fmtTime(cl.startSec, true)} تا ${fmtTime(cl.endSec, true)}) چلایا جا رہا ہے`);
        }
      }, 900);
    }
  };

  async function loadLessonClips(videoId) {
    const box = document.getElementById('jtVideoClipsList');
    if (!box || !videoId) return;
    const res = await apiJson(`/api/jamiat-tube/clips?video_id=${encodeURIComponent(videoId)}`);
    const list = (res.ok && Array.isArray(res.data.clips)) ? res.data.clips : [];
    if (!list.length) {
      box.innerHTML = 'اس درس سے ابھی کوئی کلپ نہیں تراشا گیا۔ اوپر «✂️ کلپ تراشیں» بٹن استعمال کریں۔';
      return;
    }
    box.innerHTML = list.map(cl => `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 10px; background:var(--yt-surface-2); border-radius:9px; margin-top:6px;">
        <a href="javascript:void(0)" onclick="playClipRangeInActiveLesson(${cl.startSec}, ${cl.endSec})" style="color:var(--yt-emerald); font-weight:700; text-decoration:none;">
          <span class="jt-seg-time">${fmtTime(cl.startSec, false)} - ${fmtTime(cl.endSec, false)}</span> ${esc(cl.clipTitle)}
        </a>
        <span style="font-size:0.75rem; color:var(--yt-text-muted);">${esc(cl.createdByName || '')}</span>
      </div>
    `).join('');
  }

  window.playClipRangeInActiveLesson = function (startSec, endSec) {
    const e = eng();
    if (window.seekFromTranscriptSegment) window.seekFromTranscriptSegment(startSec);
    if (e) {
      e.state.abLoop = { a: startSec, b: endSec, active: true };
    }
  };

  // Timestamped Lecture Istifta Q&A & Fawa'id Wall
  async function loadLessonIstiftaAndFawaid(videoId) {
    if (!videoId) return;
    const [istRes, fwRes] = await Promise.all([
      apiJson(`/api/jamiat-tube/istifta?video_id=${encodeURIComponent(videoId)}`),
      apiJson(`/api/jamiat-tube/fawaid?video_id=${encodeURIComponent(videoId)}`)
    ]);

    const istBox = document.getElementById('jtLessonIstiftaList');
    if (istBox) {
      const qs = (istRes.ok && Array.isArray(istRes.data.items)) ? istRes.data.items : [];
      istBox.innerHTML = qs.length === 0
        ? '<div style="font-size:0.84rem; color:var(--yt-text-muted);">اس درس پر ابھی کوئی سوال درج نہیں ہوا۔</div>'
        : qs.map(q => `
            <div style="padding:10px 12px; background:var(--yt-surface-2); border-radius:10px; margin-bottom:8px; font-size:0.87rem;">
              <div style="display:flex; justify-content:space-between;">
                <strong>${esc(q.askerName)}</strong>
                <a href="javascript:void(0)" onclick="seekFromTranscriptSegment(${q.timestampSec})" class="jt-seg-time">${fmtTime(q.timestampSec, false)}</a>
              </div>
              <div style="margin-top:4px; font-weight:700;">سوال: ${esc(q.questionUr)}</div>
              ${q.status === 'answered' && q.answerUr ? `
                <div style="margin-top:6px; padding:8px 10px; background:rgba(10,92,54,0.08); border-right:3px solid #0a5c36; border-radius:8px;">
                  <div style="font-size:0.78rem; color:var(--yt-emerald); font-weight:700;">✓ جواب از: ${esc(q.answeredByName || 'مجاز عالم')}</div>
                  <div style="margin-top:2px;">${esc(q.answerUr)}</div>
                </div>
              ` : '<div style="margin-top:4px; font-size:0.78rem; color:#92400e;">⏳ تصدیق شدہ عالم کے جواب کا منتظر</div>'}
            </div>
          `).join('');
    }

    const fwBox = document.getElementById('jtLessonFawaidList');
    if (fwBox) {
      const list = (fwRes.ok && Array.isArray(fwRes.data.items)) ? fwRes.data.items : [];
      fwBox.innerHTML = list.length === 0
        ? '<div style="font-size:0.84rem; color:var(--yt-text-muted);">اس درس سے ابھی کوئی منظور شدہ علمی فائدہ دیوارِ فوائد پر شائع نہیں ہوا۔</div>'
        : list.map(f => `
            <div class="jt-faida-card" style="margin-bottom:8px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span class="jt-badge published">${esc(f.tag)}</span>
                <a href="javascript:void(0)" onclick="seekFromTranscriptSegment(${f.timestampSec})" class="jt-seg-time">${fmtTime(f.timestampSec, false)}</a>
              </div>
              <div style="margin:6px 0; font-size:0.9rem; line-height:1.8;">${esc(f.body)}</div>
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.78rem; color:var(--yt-text-sub);">
                <span>✍️ ${esc(f.authorName)}</span>
                <button type="button" class="jt-pill-btn" style="padding:2px 9px;" onclick="likeJtFaidaPost(${f.id})">
                  <i class="fas fa-heart" style="color:#dc2626;"></i> ${urNum(f.likesCount || 0)}
                </button>
              </div>
            </div>
          `).join('');
    }
  }

  window.submitLessonIstiftaQuestion = async function (ev) {
    ev.preventDefault();
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const sec = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
    const asker_name = ((document.getElementById('jtIstiftaAskerInput') || {}).value || '').trim() || 'طالبِ علم';
    const qEl = document.getElementById('jtIstiftaQuestionInput');
    const question_ur = (qEl ? qEl.value : '').trim();

    const res = await apiJson('/api/jamiat-tube/istifta', {
      method: 'POST',
      body: {
        video_id: item.id,
        youtube_id: item.youtubeId || '',
        video_title: item.title || '',
        speaker: item.speaker || '',
        timestamp_sec: sec,
        asker_name,
        question_ur
      }
    });
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'سوال محفوظ نہ ہو سکا'}`);
      return;
    }
    if (qEl) qEl.value = '';
    toast(res.data.message || 'علمی سوال وقت کے حوالے کے ساتھ جمع ہو گیا');
    loadLessonIstiftaAndFawaid(item.id);
  };

  window.submitLessonFaidaPost = async function (ev) {
    ev.preventDefault();
    const c = core();
    const item = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!item) return;
    const sec = Math.floor((c && c.getCurrentTimeSec) ? c.getCurrentTimeSec() : 0);
    const author_name = ((document.getElementById('jtFaidaAuthorInput') || {}).value || '').trim();
    const tag = ((document.getElementById('jtFaidaTagSelect') || {}).value || 'علمی فائدہ');
    const bodyEl = document.getElementById('jtFaidaBodyInput');
    const body = (bodyEl ? bodyEl.value : '').trim();

    const res = await apiJson('/api/jamiat-tube/fawaid', {
      method: 'POST',
      body: {
        video_id: item.id,
        youtube_id: item.youtubeId || '',
        video_title: item.title || '',
        speaker: item.speaker || '',
        timestamp_sec: sec,
        author_name,
        tag,
        body
      }
    });
    if (!res.ok) {
      toast(`⚠️ ${res.data.message || 'فائدہ محفوظ نہ ہو سکا'}`);
      return;
    }
    if (bodyEl) bodyEl.value = '';
    toast(res.data.message || 'علمی فائدہ محفوظ ہو گیا');
    loadLessonIstiftaAndFawaid(item.id);
    window.renderJtCommunityTab();
  };

  window.likeJtFaidaPost = async function (fid) {
    const res = await apiJson(`/api/jamiat-tube/fawaid/${fid}/like`, { method: 'POST', body: {} });
    if (res.ok) {
      const e = eng();
      if (e && e.state.activeVideoId) loadLessonIstiftaAndFawaid(e.state.activeVideoId);
      window.renderJtCommunityTab();
    }
  };

  // Community Hub Tab (Announcements, Polls & Global Fawa'id Wall)
  window.renderJtCommunityTab = async function () {
    const box = document.getElementById('jtCommunityHubContainer');
    if (!box) return;
    const [commRes, fwRes] = await Promise.all([
      apiJson('/api/jamiat-tube/community'),
      apiJson('/api/jamiat-tube/fawaid')
    ]);
    const posts = (commRes.ok && Array.isArray(commRes.data.posts)) ? commRes.data.posts : [];
    const fawaid = (fwRes.ok && Array.isArray(fwRes.data.items)) ? fwRes.data.items : [];
    const badge = document.getElementById('tabBadgeCommunity');
    if (badge) badge.textContent = urNum(posts.length + fawaid.length);

    box.innerHTML = `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(330px, 1fr)); gap:22px;">
        <!-- Column 1: Official Announcements & Live Scholarly Polls -->
        <div>
          <div class="yt-section-head">
            <h2 class="yt-section-title"><i class="fas fa-bullhorn" style="color:var(--yt-emerald);"></i> علمی اعلانات اور رائے شماری</h2>
          </div>
          ${posts.map(p => {
            const pKind = p.postType || p.postKind || 'announcement';
            if (pKind === 'poll' && Array.isArray(p.pollOptions) && p.pollOptions.length) {
              const counts = Array.isArray(p.voteCounts) ? p.voteCounts : [];
              const tot = Number(p.totalVotes || 0);
              return `
                <div style="padding:18px; background:var(--yt-surface); border:1.5px solid rgba(10,92,54,0.28); border-radius:16px; margin-bottom:14px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                    <span class="jt-badge published"><i class="fas fa-poll"></i> علمی رائے شماری</span>
                    <span style="font-size:0.8rem; color:var(--yt-text-muted);">کل آراء: ${urNum(tot)}</span>
                  </div>
                  <h3 style="margin:4px 0 6px 0; font-size:1.1rem;">${esc(p.title)}</h3>
                  <p style="margin:0 0 10px 0; font-size:0.88rem; color:var(--yt-text-sub);">${esc(p.body)}</p>
                  ${p.pollOptions.map((opt, idx) => {
                    const cnt = Number(counts[idx] || 0);
                    const pct = tot > 0 ? Math.round((cnt / tot) * 100) : 0;
                    return `
                      <div class="jt-poll-opt" onclick="voteJtCommunityPoll(${p.id}, ${idx})">
                        <div class="jt-poll-fill" style="width:${pct}%;"></div>
                        <div class="jt-poll-opt-content">
                          <span>${esc(opt)}</span>
                          <strong>${urNum(pct)}٪ (${urNum(cnt)})</strong>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              `;
            }
            return `
              <div style="padding:18px; background:var(--yt-surface); border:1px solid var(--yt-border); border-right:4px solid #0a5c36; border-radius:16px; margin-bottom:14px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                  <span class="jt-badge under_review"><i class="fas fa-bullhorn"></i> سرکاری اعلامیہ</span>
                  <span style="font-size:0.78rem; color:var(--yt-text-muted);">${esc(p.authorName || '')}</span>
                </div>
                <h3 style="margin:4px 0 6px 0; font-size:1.1rem;">${esc(p.title)}</h3>
                <p style="margin:0; font-size:0.9rem; line-height:1.85; color:var(--yt-text-sub);">${esc(p.body)}</p>
              </div>
            `;
          }).join('')}
        </div>

        <!-- Column 2: Global Fawa'id Wall -->
        <div>
          <div class="yt-section-head">
            <h2 class="yt-section-title"><i class="fas fa-gem" style="color:#c9a84c;"></i> دیوارِ فوائد — دروس سے منتخب علمی جواہر</h2>
          </div>
          ${fawaid.length === 0
            ? '<div style="padding:28px; background:var(--yt-surface); border-radius:16px; text-align:center; color:var(--yt-text-muted);">کسی بھی درس کو سنتے ہوئے «سوال و فوائد» ٹیب سے قیمتی علمی فائدہ ارسال کریں!</div>'
            : fawaid.map(f => `
                <div class="jt-faida-card" style="margin-bottom:12px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                    <span class="jt-badge published">${esc(f.tag)}</span>
                    ${f.videoId ? `<a href="javascript:void(0)" onclick="playYtItem('${esc(f.videoId)}', ${Number(f.timestampSec || 0)})" class="jt-seg-time" style="text-decoration:none;">▶ درس سنیں [${fmtTime(f.timestampSec || 0, false)}]</a>` : ''}
                  </div>
                  <div style="margin:8px 0; font-size:0.96rem; line-height:1.9;">${esc(f.body)}</div>
                  <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.8rem; color:var(--yt-text-sub);">
                    <span>✍️ ${esc(f.authorName)} ${f.videoTitle ? '• ' + esc(f.videoTitle) : ''}</span>
                    <button type="button" class="jt-pill-btn" style="padding:3px 10px;" onclick="likeJtFaidaPost(${f.id})">
                      <i class="fas fa-heart" style="color:#dc2626;"></i> ${urNum(f.likesCount || 0)}
                    </button>
                  </div>
                </div>
              `).join('')}
        </div>
      </div>
    `;
  };

  window.voteJtCommunityPoll = async function (postId, optionIndex) {
    const res = await apiJson(`/api/jamiat-tube/community/${postId}/vote`, {
      method: 'POST',
      body: {
        option_index: optionIndex,
        voter_fingerprint: getOrCreateAnonVoterKey()
      }
    });
    if (res.ok) {
      toast(res.data.message || 'آپ کی رائے محفوظ کر لی گئی');
      window.renderJtCommunityTab();
    }
  };

  // Structured Courses & Interactive Server-Graded Certificate Quizzes
  async function loadAndRenderCoursesWithQuizzes() {
    const box = document.getElementById('jtCoursesExamsContainer');
    if (!box) return;
    try {
      const res = await apiJson('/api/jamiat-tube/courses');
      _coursesCache = (res.ok && Array.isArray(res.data.courses)) ? res.data.courses : [];
    } catch (_) {
      _coursesCache = [];
    }
    if (!_coursesCache.length) {
      box.innerHTML = '';
      return;
    }
    const certs = readLocal(V25_STORAGE.QUIZ_CERTS, {});
    box.innerHTML = _coursesCache.map(cr => {
      const cid = cr.courseId || cr.id;
      const earned = certs[cid];
      return `
        <div class="jt-track-card" style="border-color:rgba(201,168,76,0.5);">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <span class="jt-badge approved"><i class="fas fa-certificate"></i> تصدیقی امتحانی کورس • ${esc(cr.level)}</span>
              ${earned ? `<code style="font-size:0.76rem; background:#dcfce7; color:#166534; padding:2px 8px; border-radius:999px; font-weight:800;">${esc(earned.certificateCode)}</code>` : ''}
            </div>
            <h3 style="margin:8px 0 4px 0; font-size:1.15rem;">${esc(cr.title)}</h3>
            <div style="font-size:0.84rem; color:var(--yt-emerald); font-weight:700;">🎙️ ${esc(cr.instructor)}</div>
            ${cr.category ? `<p style="margin:5px 0 0 0; font-size:0.85rem; color:var(--yt-text-sub);">شعبہ: ${esc(cr.category)}</p>` : ''}
          </div>
          <button type="button" class="yt-create-btn" style="justify-content:center; padding:8px 16px; background:linear-gradient(135deg,#0a5c36,#063720);" onclick="openJtCourseQuizModal('${esc(cid)}')">
            <i class="fas fa-clipboard-list"></i> ${earned ? `سند یافتہ (${urNum(earned.scorePercent)}٪) — دوبارہ جائزہ کھولیں` : 'علمی امتحانی کوئز حل کریں اور سند حاصل کریں'}
          </button>
        </div>
      `;
    }).join('');
  }

  window.openJtCourseQuizModal = function (courseId) {
    const cr = _coursesCache.find(x => (x.courseId || x.id) === courseId);
    const modal = document.getElementById('jtQuizModal');
    const body = document.getElementById('jtQuizModalBody');
    const titleEl = document.getElementById('jtQuizModalTitle');
    if (!cr || !modal || !body) return;
    const cid = cr.courseId || cr.id;
    if (titleEl) titleEl.innerHTML = `<i class="fas fa-graduation-cap" style="color:#fde68a;"></i> ${esc(cr.title)}`;

    const e = eng();
    const defaultName = (e && e.state.user && e.state.user.display_name_ur) || '';
    const qs = Array.isArray(cr.quiz) ? cr.quiz : [];

    body.innerHTML = `
      <form onsubmit="submitJtCourseQuizForm(event, '${esc(cid)}')">
        <div class="yt-form-group">
          <label for="jtQuizStudentName">سند کے لیے آپ کا مکمل نام *</label>
          <input type="text" id="jtQuizStudentName" class="yt-input" required value="${esc(defaultName)}" placeholder="طالبِ علم کا مکمل نام..." />
        </div>
        ${qs.map((q, qIdx) => `
          <div style="padding:12px 14px; background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:12px; margin-bottom:10px;">
            <div style="font-weight:700; margin-bottom:8px;">سوال ${urNum(qIdx + 1)}: ${esc(q.q)}</div>
            ${(q.options || []).map((opt, oIdx) => `
              <label style="display:flex; align-items:center; gap:8px; padding:5px 0; cursor:pointer; font-size:0.9rem;">
                <input type="radio" name="jtQuizQ_${qIdx}" value="${oIdx}" required style="accent-color:#0a5c36;" />
                <span>${esc(opt)}</span>
              </label>
            `).join('')}
          </div>
        `).join('')}
        <div id="jtQuizResultArea" style="display:none; margin-bottom:12px;"></div>
        <div style="display:flex; justify-content:flex-end; gap:9px;">
          <button type="button" class="jt-pill-btn" onclick="closeJtCourseQuizModal()">بند کریں</button>
          <button type="submit" id="jtQuizSubmitBtn" class="yt-create-btn" style="padding:8px 22px;">
            <i class="fas fa-check-double"></i> جوابات جمع کریں اور نتیجہ دیکھیں
          </button>
        </div>
      </form>
    `;
    modal.classList.add('open');
  };

  window.closeJtCourseQuizModal = function () {
    const modal = document.getElementById('jtQuizModal');
    if (modal) modal.classList.remove('open');
  };

  window.submitJtCourseQuizForm = async function (ev, courseId) {
    ev.preventDefault();
    const cr = _coursesCache.find(x => (x.courseId || x.id) === courseId);
    if (!cr) return;
    const learner_name = ((document.getElementById('jtQuizStudentName') || {}).value || '').trim();
    const qs = Array.isArray(cr.quiz) ? cr.quiz : [];
    const answers = qs.map((_, qIdx) => {
      const sel = document.querySelector(`input[name="jtQuizQ_${qIdx}"]:checked`);
      return sel ? parseInt(sel.value, 10) : 99;
    });

    const res = await apiJson(`/api/jamiat-tube/courses/${encodeURIComponent(courseId)}/quiz-submit`, {
      method: 'POST',
      body: { learner_name, answers }
    });
    const area = document.getElementById('jtQuizResultArea');
    if (!res.ok) {
      toast(res.data.message || 'امتحانی نتیجہ حاصل کرنے میں خرابی');
      return;
    }

    const tot = Number(res.data.totalQuestions || qs.length || 1);
    const sc = Number(res.data.score || 0);
    const pct = Math.round((sc / tot) * 100);

    if (res.data.passed && res.data.certificateCode) {
      const certs = readLocal(V25_STORAGE.QUIZ_CERTS, {});
      certs[courseId] = {
        certificateCode: res.data.certificateCode,
        scorePercent: pct,
        studentName: learner_name
      };
      writeLocal(V25_STORAGE.QUIZ_CERTS, certs);
      loadAndRenderCoursesWithQuizzes();
    }

    if (area) {
      area.style.display = 'block';
      area.innerHTML = `
        <div style="padding:14px 16px; border-radius:13px; background:${res.data.passed ? '#dcfce7' : '#fef3c7'}; color:${res.data.passed ? '#14532d' : '#78350f'}; border:1.5px solid ${res.data.passed ? '#86efac' : '#fcd34d'};">
          <div style="font-weight:800; font-size:1.02rem;">${esc(res.data.message)}</div>
          <div style="margin-top:4px;">درست جوابات: <strong>${urNum(sc)} / ${urNum(tot)} (${urNum(pct)}٪)</strong></div>
          ${res.data.certificateCode ? `<div style="margin-top:6px;">🎓 <strong>تصدیقی سند کوڈ:</strong> <code style="font-weight:800; background:#fff; padding:2px 10px; border-radius:6px;">${esc(res.data.certificateCode)}</code></div>` : ''}
        </div>
      `;
    }
  };

  // Al-Kunnashah Global Research Notebook, Custom Playlists & Pause Watch History
  window.openKunnashahTab = function () {
    if (window.switchYtTab) window.switchYtTab('library');
    const el = document.getElementById('ytPanel-library');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  function collectAllKunnashahNotes() {
    const e = eng();
    const key = (e && e.JT_STORAGE && e.JT_STORAGE.STUDY_NOTES) || 'jt_timestamp_notes_v1';
    const notesMap = readLocal(key, {});
    const c = core();
    const allItems = (c && c.getAllItems) ? c.getAllItems() : [];
    const byId = new Map(allItems.map(v => [v.id, v]));
    const flat = [];
    Object.keys(notesMap || {}).forEach(vid => {
      const arr = notesMap[vid];
      if (!Array.isArray(arr)) return;
      const item = byId.get(vid);
      arr.forEach(n => {
        flat.push({
          id: n.id,
          videoId: vid,
          videoTitle: (item && item.title) || vid,
          speaker: (item && item.speaker) || 'صوبائی جمعیت اہل حدیث ممبئی',
          sec: Number(n.sec || 0),
          tag: n.tag || 'علمی فائدہ',
          text: n.text || '',
          createdAt: n.createdAt || ''
        });
      });
    });
    return flat;
  }

  window.exportJtKunnashahNotebook = function (fmt) {
    const tagSel = (document.getElementById('jtKunnashahTagFilter') || {}).value || 'all';
    let list = collectAllKunnashahNotes();
    if (tagSel !== 'all') list = list.filter(n => n.tag === tagSel);
    if (!list.length) {
      toast('⚠️ الکُنّاشہ میں ابھی کوئی علمی نوٹ محفوظ نہیں — کسی بھی درس کے دوران نوٹ محفوظ کریں');
      return;
    }

    if (fmt === 'print') {
      const win = window.open('', '_blank');
      if (!win) return;
      const rows = list.map(n => `<div style="margin-bottom:14px; padding-bottom:10px; border-bottom:1px dashed #cbd5e1;"><div><strong style="color:#0a5c36;">[${esc(n.tag)}]</strong> <strong>${esc(n.videoTitle)}</strong> — ${esc(n.speaker)} <code dir="ltr">[${fmtTime(n.sec, false)}]</code></div><div style="margin-top:4px; line-height:1.9;">${esc(n.text)}</div></div>`).join('');
      win.document.write(`<!DOCTYPE html><html lang="ur" dir="rtl"><head><meta charset="utf-8"><title>جامع الکُنّاشہ — جمعیت ٹیوب</title></head><body style="font-family:'Noto Nastaliq Urdu',serif; max-width:800px; margin:28px auto; padding:20px;"><h1 style="color:#0a5c36; border-bottom:2px solid #c9a84c; padding-bottom:10px;">جامع الکُنّاشہ — علمی نوٹس و فوائد (جمعیت ٹیوب)</h1>${rows}<script>setTimeout(()=>window.print(),300);<\/script></body></html>`);
      win.document.close();
      return;
    }

    let content = '';
    let mime = 'text/plain;charset=utf-8';
    let ext = fmt;
    if (fmt === 'json') {
      content = JSON.stringify(list, null, 2);
      mime = 'application/json;charset=utf-8';
    } else if (fmt === 'md') {
      content = `# جامع الکُنّاشہ — جمعیت ٹیوب علمی نوٹس\n\n` +
        list.map(n => `### [${n.tag}] ${n.videoTitle} (${fmtTime(n.sec, false)})\n- **مقرر:** ${n.speaker}\n- **نوٹ:** ${n.text}\n`).join('\n');
      mime = 'text/markdown;charset=utf-8';
    } else {
      ext = 'txt';
      content = `جامع الکُنّاشہ — جمعیت ٹیوب\n\n` +
        list.map(n => `[${n.tag}] ${n.videoTitle} (${fmtTime(n.sec, false)}) — ${n.speaker}\n${n.text}\n`).join('\n---\n');
    }
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `jamiat-tube-kunnashah.${ext}`;
    a.click();
    toast(`📥 الکُنّاشہ (${ext.toUpperCase()}) ڈاؤن لوڈ ہو گئی`);
  };

  window.createCustomUserStudyPlaylist = function (ev) {
    ev.preventDefault();
    const inp = document.getElementById('jtNewUserPlaylistInput');
    const title = (inp ? inp.value : '').trim();
    if (!title) return;
    const pls = readLocal(V25_STORAGE.USER_PLAYLISTS, []);
    const c = core();
    const cur = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    pls.unshift({
      id: `upl_${Date.now()}`,
      title,
      videoIds: cur ? [cur.id] : [],
      createdAt: new Date().toISOString()
    });
    writeLocal(V25_STORAGE.USER_PLAYLISTS, pls);
    if (inp) inp.value = '';
    window.renderJtLibraryExtras();
    toast(`📁 ذاتی مطالعاتی فہرست «${title}» تیار ہو گئی`);
  };

  window.addCurrentVideoToUserPlaylist = function (plId) {
    const c = core();
    const cur = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!cur) {
      toast('پہلے کوئی درس چلائیں تاکہ اسے فہرست میں شامل کیا جا سکے');
      return;
    }
    const pls = readLocal(V25_STORAGE.USER_PLAYLISTS, []);
    const target = pls.find(p => p.id === plId);
    if (!target) return;
    if (!target.videoIds.includes(cur.id)) {
      target.videoIds.push(cur.id);
      writeLocal(V25_STORAGE.USER_PLAYLISTS, pls);
      window.renderJtLibraryExtras();
      toast(`✓ موجودہ درس «${target.title}» میں شامل ہو گیا`);
    } else {
      toast('یہ درس پہلے سے اس فہرست میں موجود ہے');
    }
  };

  window.deleteCustomUserStudyPlaylist = function (plId) {
    const pls = readLocal(V25_STORAGE.USER_PLAYLISTS, []).filter(p => p.id !== plId);
    writeLocal(V25_STORAGE.USER_PLAYLISTS, pls);
    window.renderJtLibraryExtras();
  };

  window.openAddToCustomPlaylistPrompt = function () {
    const c = core();
    const cur = c && c.getCurrentPlayingItem ? c.getCurrentPlayingItem() : null;
    if (!cur) {
      toast('پہلے کوئی درس چلائیں تاکہ اسے ذاتی فہرست میں شامل کیا جا سکے');
      return;
    }
    const pls = readLocal(V25_STORAGE.USER_PLAYLISTS, []);
    if (pls.length > 0) {
      window.addCurrentVideoToUserPlaylist(pls[0].id);
      return;
    }
    const defaultTitle = 'منتخب علمی دروس';
    pls.unshift({
      id: `upl_${Date.now()}`,
      title: defaultTitle,
      videoIds: [cur.id],
      createdAt: new Date().toISOString()
    });
    writeLocal(V25_STORAGE.USER_PLAYLISTS, pls);
    window.renderJtLibraryExtras();
    toast(`📁 ذاتی مطالعاتی فہرست «${defaultTitle}» میں درس محفوظ کر لیا گیا`);
  };

  function syncPauseHistoryUi() {
    window.__jtWatchHistoryPaused = Boolean(readLocal(V25_STORAGE.PAUSE_HISTORY, false));
    const btn = document.getElementById('jtPauseHistoryToggleBtn');
    if (btn) {
      btn.innerHTML = window.__jtWatchHistoryPaused
        ? '<i class="fas fa-play-circle" style="color:var(--yt-emerald);"></i> واچ ہسٹری دوبارہ فعال کریں (اس وقت رکی ہوئی ہے)'
        : '<i class="fas fa-pause-circle"></i> واچ ہسٹری عارضی طور پر روکیں';
    }
  }

  window.toggleJtPauseWatchHistory = function () {
    const next = !Boolean(readLocal(V25_STORAGE.PAUSE_HISTORY, false));
    writeLocal(V25_STORAGE.PAUSE_HISTORY, next);
    syncPauseHistoryUi();
    toast(next ? '⏸️ واچ ہسٹری عارضی طور پر روک دی گئی' : '▶️ واچ ہسٹری ریکارڈنگ دوبارہ فعال ہو گئی');
  };

  window.renderJtLibraryExtras = function () {
    syncPauseHistoryUi();

    // 1. Al-Kunnashah Notes
    const kunBox = document.getElementById('jtKunnashahGlobalList');
    if (kunBox) {
      const tagSel = (document.getElementById('jtKunnashahTagFilter') || {}).value || 'all';
      let notes = collectAllKunnashahNotes();
      if (tagSel !== 'all') notes = notes.filter(n => n.tag === tagSel);
      kunBox.innerHTML = notes.length === 0
        ? '<div style="padding:16px; background:var(--yt-surface-2); border-radius:12px; color:var(--yt-text-muted); font-size:0.88rem;">ابھی کوئی علمی نوٹ موجود نہیں۔ کسی بھی درس کو کھول کر «بک مارکس، کلپس و نوٹس» ٹیب میں نوٹ محفوظ کریں۔</div>'
        : notes.map(n => `
            <div style="padding:10px 14px; background:var(--yt-surface-2); border-right:4px solid #c9a84c; border-radius:11px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <div style="cursor:pointer;" onclick="playYtItem('${esc(n.videoId)}', ${n.sec})">
                <span class="jt-seg-time">${fmtTime(n.sec, false)}</span>
                <strong style="color:var(--yt-emerald); margin:0 6px;">[${esc(n.tag)}]</strong>
                <span>${esc(n.text)}</span>
                <div style="font-size:0.78rem; color:var(--yt-text-sub); margin-top:3px;">📚 ${esc(n.videoTitle)} — ${esc(n.speaker)}</div>
              </div>
            </div>
          `).join('');
    }

    // 2. Custom Study Playlists
    const plBox = document.getElementById('jtUserCustomPlaylistsBox');
    if (plBox) {
      const pls = readLocal(V25_STORAGE.USER_PLAYLISTS, []);
      const c = core();
      const all = (c && c.getAllItems) ? c.getAllItems() : [];
      plBox.innerHTML = pls.length === 0
        ? '<div style="font-size:0.86rem; color:var(--yt-text-muted);">اپنے مطالعے کے لیے ذاتی موضوعاتی فہرست (مثلاً: «رمضان کے منتخب دروس») اوپر سے بنائیں۔</div>'
        : pls.map(p => {
            const firstId = p.videoIds && p.videoIds[0];
            const titles = (p.videoIds || []).map(id => {
              const hit = all.find(x => x.id === id);
              return hit ? hit.title : id;
            });
            return `
              <div style="padding:11px 14px; background:var(--yt-surface-2); border:1px solid var(--yt-border); border-radius:12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <div>
                  <strong>📁 ${esc(p.title)}</strong> <span style="font-size:0.8rem; color:var(--yt-text-sub);">(${urNum((p.videoIds || []).length)} دروس)</span>
                  ${titles.length ? `<div style="font-size:0.78rem; color:var(--yt-text-muted); margin-top:2px;">${esc(titles.slice(0, 3).join(' • '))}</div>` : ''}
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  ${firstId ? `<button type="button" class="jt-pill-btn" onclick="playYtItem('${esc(firstId)}')"><i class="fas fa-play"></i> چلائیں</button>` : ''}
                  <button type="button" class="jt-pill-btn" onclick="addCurrentVideoToUserPlaylist('${esc(p.id)}')"><i class="fas fa-plus"></i> موجودہ درس شامل کریں</button>
                  <button type="button" class="jt-pill-btn" style="color:#dc2626;" onclick="deleteCustomUserStudyPlaylist('${esc(p.id)}')"><i class="fas fa-trash-alt"></i></button>
                </div>
              </div>
            `;
          }).join('');
    }

    // 3. Saved Clips
    const clBox = document.getElementById('jtLibraryClipsList');
    if (clBox) {
      const clips = readLocal(V25_STORAGE.SAVED_CLIPS, []);
      clBox.innerHTML = clips.length === 0
        ? '<div style="padding:16px; background:var(--yt-surface); border-radius:12px; color:var(--yt-text-muted); font-size:0.86rem;">آپ کے تراشیدہ علمی کلپس یہاں محفوظ ہوں گے۔</div>'
        : clips.map(cl => {
            const cid = cl.clipId || cl.id;
            return `
              <div style="padding:10px 14px; background:var(--yt-surface); border:1px solid var(--yt-border); border-radius:11px; margin-bottom:7px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <a href="javascript:void(0)" onclick="openJtSharedClipById('${esc(cid)}')" style="color:var(--yt-emerald); font-weight:700; text-decoration:none;">
                  <span class="jt-seg-time">${fmtTime(cl.startSec, false)} - ${fmtTime(cl.endSec, false)}</span> ✂️ ${esc(cl.clipTitle)}
                </a>
                <span style="font-size:0.78rem; color:var(--yt-text-sub);">${esc(cl.speaker || '')}</span>
              </div>
            `;
          }).join('');
    }
  };

  // Command Palette (`Ctrl+K` / `?`)
  window.openJtCommandPalette = function () {
    const modal = document.getElementById('jtCommandPaletteModal');
    const inp = document.getElementById('jtCmdSearchInput');
    if (modal) modal.classList.add('open');
    window.renderJtCommandPaletteItems(inp ? inp.value : '');
    if (inp) setTimeout(() => inp.focus(), 50);
  };

  window.closeJtCommandPalette = function () {
    const modal = document.getElementById('jtCommandPaletteModal');
    if (modal) modal.classList.remove('open');
  };

  window.renderJtCommandPaletteItems = function (q) {
    const box = document.getElementById('jtCmdResultsList');
    if (!box) return;
    const clean = (q || '').trim();
    const commands = [
      { label: '➕ نئے عالم کی جامع رجسٹریشن / اپلوڈ اسٹوڈیو', hint: 'Onboarding', act: "closeJtCommandPalette(); openStudioUploadModal('video');" },
      { label: '🔐 عالم / میڈیا ایڈمن لاگ اِن', hint: 'Login', act: "closeJtCommandPalette(); openJtAuthModal(null, 'login');" },
      { label: '🎧 صوتی دروس و مجاز آڈیو مرکز کھولیں', hint: 'Audio Hub', act: "closeJtCommandPalette(); switchYtTab('audio');" },
      { label: '💎 دیوارِ فوائد، اعلانات اور رائے شماری', hint: 'Community', act: "closeJtCommandPalette(); switchYtTab('community');" },
      { label: '🪶 جامع الکُنّاشہ (علمی نوٹس و ذخیرہ)', hint: 'Notebook', act: "closeJtCommandPalette(); openKunnashahTab();" },
      { label: '🎓 علمی کورسز، امتحانی کوئز اور اسناد', hint: 'Courses', act: "closeJtCommandPalette(); switchYtTab('tracks');" },
      { label: '📜 قرطاس / تاریک / روشن موڈ تبدیل کریں', hint: 'Theme', act: 'closeJtCommandPalette(); toggleYtTheme();' }
    ];

    const c = core();
    const all = (c && c.getAllItems) ? c.getAllItems() : [];
    const e = eng();
    const matchingCmds = clean
      ? commands.filter(cm => (e && e.matchesDiacriticAware ? e.matchesDiacriticAware(`${cm.label} ${cm.hint}`, clean) : cm.label.includes(clean)))
      : commands;
    const matchingVideos = clean
      ? all.filter(v => (e && e.matchesDiacriticAware ? e.matchesDiacriticAware(`${v.title} ${v.speaker || ''}`, clean) : `${v.title}`.includes(clean))).slice(0, 8)
      : all.filter(v => v.hasTranscript).slice(0, 5);

    box.innerHTML = [
      ...matchingCmds.map(cm => `
        <div class="jt-cmd-item" onclick="${cm.act}">
          <span>${esc(cm.label)}</span>
          <kbd>${esc(cm.hint)}</kbd>
        </div>
      `),
      ...matchingVideos.map(v => `
        <div class="jt-cmd-item" onclick="closeJtCommandPalette(); playYtItem('${esc(v.id)}')">
          <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">🎬 ${esc(v.title)} — <small style="color:var(--yt-text-sub);">${esc(v.speaker || '')}</small></span>
          <kbd>${v.hasTranscript ? '📜 تفریغ' : 'بیان'}</kbd>
        </div>
      `)
    ].join('');
  };

  function initKeyboardShortcuts() {
    document.addEventListener('keydown', function (ev) {
      const tag = ((ev.target && ev.target.tagName) || '').toLowerCase();
      const inEditable = tag === 'input' || tag === 'textarea' || tag === 'select' || (ev.target && ev.target.isContentEditable);

      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        window.openJtCommandPalette();
        return;
      }

      if (ev.key === 'Escape') {
        if (document.body.classList.contains('jt-study-focus-mode')) {
          window.toggleJtStudyFocusMode();
          return;
        }
        ['jtCommandPaletteModal', 'jtClipCutterModal', 'jtAttachAudioModal', 'jtQuizModal', 'jtAuthModal', 'jtNotificationsModal', 'jtScholarVideosModal'].forEach(id => {
          const m = document.getElementById(id);
          if (m && m.classList.contains('open')) m.classList.remove('open');
        });
        return;
      }

      if (inEditable || ev.ctrlKey || ev.metaKey || ev.altKey) return;

      if (ev.key === '?') {
        ev.preventDefault();
        window.openJtCommandPalette();
      } else if (ev.key === '/') {
        const s = document.getElementById('jtGlobalTranscriptSearchInput') || document.getElementById('ytSearchInput');
        if (s) {
          ev.preventDefault();
          s.focus();
        }
      } else if (ev.key.toLowerCase() === 'f') {
        const theater = document.getElementById('ytWatchTheater');
        if (theater && theater.classList.contains('active')) {
          ev.preventDefault();
          window.toggleJtStudyFocusMode();
        }
      } else if (ev.key.toLowerCase() === 'j' && window.seekItubeMain) {
        window.seekItubeMain(-10);
      } else if (ev.key.toLowerCase() === 'l' && window.seekItubeMain) {
        window.seekItubeMain(10);
      }
    });
  }

  // Hook into JamiatTubeEngine lifecycle events
  window.onJamiatTubeExtrasLoaded = function (videoId) {
    loadLessonClips(videoId);
    loadLessonIstiftaAndFawaid(videoId);
  };

  async function hydrateDynamicTranscriptCountsAndIme() {
    const gtsInp = document.getElementById('jtGlobalTranscriptSearchInput');
    if (gtsInp && !gtsInp.dataset.imeBound && !gtsInp.getAttribute('onkeydown')) {
      gtsInp.dataset.imeBound = '1';
      gtsInp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          if (ev.isComposing || ev.keyCode === 229) return;
          window.runGlobalTranscriptSearchNow();
        }
      });
    }
    const manifest = await loadShardedSearchManifest();
    if (!manifest) return;
    const totalCount = Number(manifest.lessonCount || 0);
    const verifiedFull = Number(manifest.verifiedFullCount || 0);
    const timedCount = Number(manifest.timedLessonCount || 0);
    if (totalCount > 0) {
      const labelSpan = document.querySelector('.jt-gts-bar span:not([data-ft-icon])');
      if (labelSpan && /تفریغ شدہ دروس/.test(labelSpan.textContent || '')) {
        labelSpan.textContent = `${urNum(verifiedFull || totalCount)} مصدقہ تفریغ شدہ دروس کے مکمل متن میں تلاش:`;
      }
      document.querySelectorAll('.yt-chip').forEach(btn => {
        const oc = btn.getAttribute('onclick') || '';
        if (oc.includes('__transcribed__')) {
          btn.textContent = `📜 تفریغ شدہ دروس (${urNum(verifiedFull || totalCount)})`;
        }
      });
      if (gtsInp) {
        gtsInp.placeholder = `کسی بھی آیت، حدیث، فقہی مسئلے یا لفظ کو ${urNum(verifiedFull || totalCount)} مصدقہ دروس (${urNum(timedCount)} وقت نشان + کتابی متون) کے مکمل متن میں تلاش کریں...`;
      }
    }
  }

  window.JamiatTubeSearchAPI = {
    fnv1a32Utf8,
    searchShardedTranscriptIndex,
    searchStaticSpokenSegmentsFallback,
    hydrateAuthorizedAudioCatalog,
    loadShardedSearchManifest
  };

  window.onJamiatTubeEngineBooted = function () {
    syncPauseHistoryUi();
    hydrateDynamicTranscriptCountsAndIme();
    hydrateAuthorizedAudioCatalog();
    loadAndRenderCoursesWithQuizzes();
    window.renderJtCommunityTab();
    window.renderJtLibraryExtras();
  };

  initModernFormAccessibility();
  initKeyboardShortcuts();
})();
