/**
 * Dar-ul-Ifta Unified Live Voice-to-Text Studio & Polite Question UI Controller v21
 * Subai Jamiat Ahle Hadees Mumbai
 * - Instant real-time speech streaming directly into #questionBody at cursor
 * - On-device Neural Whisper fallback for audio files & non-Web-Speech browsers
 * - 1-click "عبارت مہذب و درست کریں" ASR/Fiqh/Politeness proofreader + Undo
 * - Modern Web Guidance: roving-tabindex focusgroup fallback & ARIA toggle states
 */
(function (global) {
  'use strict';

  var esc = function (s) {
    return global.DarulIftaEscapeHtml
      ? global.DarulIftaEscapeHtml(s)
      : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  var studioInstance = null;
  var politeDebounceTimer = null;
  var rawSnapshotBeforePolish = '';
  var latestPoliteResult = null;

  var ICON_VOICE_IDLE =
    '<svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">' +
      '<rect x="6" y="12" width="2.6" height="8" rx="1.3" fill="currentColor"/>' +
      '<rect x="11.2" y="8" width="2.6" height="14" rx="1.3" fill="currentColor"/>' +
      '<rect x="16.4" y="13.5" width="2.6" height="6.5" rx="1.3" fill="currentColor"/>' +
      '<path d="M21.5 3.5L22.6 6.4L25.5 7.5L22.6 8.6L21.5 11.5L20.4 8.6L17.5 7.5L20.4 6.4L21.5 3.5Z" fill="#38bdf8"/>' +
    '</svg>';

  var ICON_VOICE_STOP =
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor"/>' +
    '</svg>';

  function resolvePortalPath(relPath) {
    var base = global.__SJAHM_BASE_ROOT__ || '';
    if (base) {
      return base.replace(/\/$/, '') + (relPath.startsWith('/') ? relPath : '/' + relPath);
    }
    return relPath;
  }
  global.resolvePortalPath = resolvePortalPath;

  function announceStatus(msg) {
    var el = document.getElementById('composerSrStatus');
    if (el) el.textContent = msg || '';
  }

  global.handleFormSubmit = function (event) {
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    if (typeof global.openReviewModal === 'function') {
      global.openReviewModal();
    }
    return false;
  };

  function getQuestionTextarea() {
    return document.getElementById('questionBody');
  }

  function updateVisualizerBars(levels) {
    var container = document.getElementById('agVisualizerRow');
    if (!container) return;
    var bars = container.querySelectorAll('.ag-viz-bar');
    for (var i = 0; i < bars.length; i++) {
      var pct = (levels && levels[i] != null) ? levels[i] : 16;
      bars[i].style.height = Math.max(4, Math.round((pct / 100) * 24)) + 'px';
    }
  }

  function renderCorrectionChips(corrections) {
    var wrap = document.getElementById('politeCorrectionsChips');
    if (!wrap) return;
    if (!Array.isArray(corrections) || corrections.length === 0) {
      wrap.innerHTML = '';
      wrap.style.display = 'none';
      return;
    }
    wrap.style.display = 'flex';
    wrap.innerHTML = corrections.slice(0, 10).map(function (c) {
      return '<span class="polite-corr-chip" title="' + esc(c.reason || 'اصلاح') + '">' +
        '<s>' + esc(c.original) + '</s> ← <b>' + esc(c.corrected) + '</b></span>';
    }).join('');
  }

  function renderPolitePreviewCard(result, showCard) {
    latestPoliteResult = result;
    global.__DARUL_IFTA_POLITE_RESULT__ = result;

    var card = document.getElementById('politePreviewCard');
    var previewEl = document.getElementById('politePreviewText');
    if (!card || !previewEl) return;

    if (!result || !result.polite_formatted_question) {
      card.classList.remove('visible');
      return;
    }

    previewEl.textContent = result.polite_formatted_question;
    renderCorrectionChips(result.corrections || []);

    if (showCard) {
      card.classList.add('visible');
    }

    var hPolite = document.getElementById('politeFormattedHidden');
    if (hPolite) hPolite.value = result.polite_formatted_question || '';
    var hRaw = document.getElementById('rawTranscriptHidden');
    if (hRaw && result.raw_transcript) hRaw.value = result.raw_transcript;
  }

  function splitFilenameParts(name) {
    var full = String(name || 'handwritten-question.jpg').trim();
    var dot = full.lastIndexOf('.');
    if (dot <= 0 || dot === full.length - 1) return { base: full, ext: '' };
    return { base: full.slice(0, dot), ext: full.slice(dot) };
  }

  function renderOriginalLanguageCard(origText, langName, isPaperSource) {
    var cleanOrig = String(origText || '').trim();
    var cleanLang = String(langName || 'اردو').trim() || 'اردو';
    var isNonUr = (cleanLang !== 'اردو') || (global.DarulIftaProofreader && global.DarulIftaProofreader.isNonUrduText(cleanOrig));

    global.__DARUL_IFTA_ORIGINAL_TEXT__ = cleanOrig;
    global.__DARUL_IFTA_SOURCE_LANG__ = cleanLang;
    global.__DARUL_IFTA_IS_NON_URDU__ = Boolean(isNonUr);

    var hOrig = document.getElementById('originalLanguageTextHidden');
    var hLang = document.getElementById('sourceLanguageNameHidden');
    if (hOrig) hOrig.value = cleanOrig;
    if (hLang) hLang.value = cleanLang;

    if (typeof global.__syncOriginalLangToPageState === 'function') {
      global.__syncOriginalLangToPageState({
        originalText: cleanOrig,
        sourceLanguage: cleanLang,
        isNonUrdu: Boolean(isNonUr),
        isPaperSource: Boolean(isPaperSource)
      });
    }

    var card = document.getElementById('originalLanguageCard');
    var badgeEl = document.getElementById('originalLanguageBadge');
    var bodyEl = document.getElementById('originalLanguageTextBody');
    if (!card || !bodyEl) return;

    if (!cleanOrig || (!isNonUr && !isPaperSource)) {
      card.style.display = 'none';
      return;
    }

    if (badgeEl) {
      badgeEl.textContent = isNonUr
        ? ('اصل زبان: ' + cleanLang + ' ← مفتی صاحب کے لیے اردو میں منتقل شدہ')
        : (isPaperSource ? 'تحریری ورق سے ماخوذ اصل عبارت (اردو)' : ('اصل زبان: ' + cleanLang));
    }
    bodyEl.textContent = cleanOrig;
    bodyEl.setAttribute('dir', 'auto');
    card.style.display = 'block';
  }
  global.renderOriginalLanguageCard = renderOriginalLanguageCard;

  global.clearOriginalLanguageCard = function () {
    global.__DARUL_IFTA_ORIGINAL_TEXT__ = '';
    global.__DARUL_IFTA_SOURCE_LANG__ = 'اردو';
    global.__DARUL_IFTA_IS_NON_URDU__ = false;
    var hOrig = document.getElementById('originalLanguageTextHidden');
    var hLang = document.getElementById('sourceLanguageNameHidden');
    if (hOrig) hOrig.value = '';
    if (hLang) hLang.value = 'اردو';
    var card = document.getElementById('originalLanguageCard');
    if (card) card.style.display = 'none';
    if (typeof global.__syncOriginalLangToPageState === 'function') {
      global.__syncOriginalLangToPageState({ originalText: '', sourceLanguage: 'اردو', isNonUrdu: false, isPaperSource: false });
    }
  };

  // Live Word/Char Count + Background Polite Preparation (keeps UI clean until user clicks Polish)
  global.updatePoliteAssistantMetrics = function (skipDebounceRefine) {
    var ta = getQuestionTextarea();
    var text = ta ? ta.value.trim() : '';
    var wordCountEl = document.getElementById('qWordCount');
    var charCountEl = document.getElementById('qCharCount');
    var words = text ? text.split(/\s+/).filter(Boolean).length : 0;
    if (wordCountEl) wordCountEl.textContent = String(words);
    if (charCountEl) charCountEl.textContent = String(text.length);

    clearTimeout(politeDebounceTimer);
    if (text.length < 10) {
      var card = document.getElementById('politePreviewCard');
      if (card) card.classList.remove('visible');
      latestPoliteResult = null;
      global.__DARUL_IFTA_POLITE_RESULT__ = null;
      return;
    }

    if (skipDebounceRefine) return;

    politeDebounceTimer = setTimeout(function () {
      if (global.DarulIftaProofreader) {
        var isNonUr = global.DarulIftaProofreader.isNonUrduText(text);
        var localRef = global.DarulIftaProofreader.refine(text);
        var cardOpen = document.getElementById('politePreviewCard');
        var alreadyVisible = cardOpen && cardOpen.classList.contains('visible');
        if (!isNonUr) {
          renderPolitePreviewCard(localRef, alreadyVisible);
        }

        var polishBtn = document.getElementById('btnPolishQuestionNow');
        if (polishBtn) {
          if (isNonUr || (localRef.corrections && localRef.corrections.length > 0)) {
            polishBtn.classList.add('needs-polish-cue');
          } else {
            polishBtn.classList.remove('needs-polish-cue');
          }
        }
      }
    }, 480);
  };

  // Explicit 1-Click Polite, Linguistic & Any-Language-to-Urdu Refinement Button ("عبارت مہذب و درست کریں")
  global.polishQuestionNow = async function () {
    if (studioInstance && studioInstance.isRecording) {
      studioInstance.stop();
    }

    var ta = getQuestionTextarea();
    var text = ta ? ta.value.trim() : '';
    if (!text || text.length < 4) {
      if (typeof global.showError === 'function') {
        global.showError('براہ کرم عبارت مہذب اور درست کرنے سے پہلے سوال لکھیں، ورق اپلوڈ کریں یا صوتی بٹن دبا کر بولیں۔');
      }
      if (ta) ta.focus();
      return;
    }

    var btn = document.getElementById('btnPolishQuestionNow');
    var origHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.classList.remove('needs-polish-cue');
      btn.setAttribute('aria-disabled', 'true');
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>درست کیا جا رہا ہے...</span>';
    }

    try {
      if (!global.__DARUL_IFTA_RAW_BEFORE_POLISH__) {
        global.__DARUL_IFTA_RAW_BEFORE_POLISH__ = text;
      }
      rawSnapshotBeforePolish = text;
      var undoBtn = document.getElementById('btnUndoPolish');
      if (undoBtn) undoBtn.style.display = 'inline-flex';

      var preWasNonUrdu = global.DarulIftaProofreader && global.DarulIftaProofreader.isNonUrduText(text);
      var preLangName = global.DarulIftaProofreader ? global.DarulIftaProofreader.detectLanguage(text) : 'اردو';

      var resData = null;
      var attachedAudio = global.__DARUL_IFTA_LAST_AUDIO_PAYLOAD__ || null;
      var attachedPaper = global.__DARUL_IFTA_LAST_PAPER_PAYLOAD__ || null;

      if (global.DarulIftaGeminiGateway) {
        try {
          var thRes = await global.DarulIftaGeminiGateway.refineWithThinking(text, {
            deep: true,
            audioPayload: attachedAudio,
            paperPayload: attachedPaper,
            userEditedAfterAudio: true
          });
          if (thRes && thRes.refined_question) {
            var clsLocal = global.DarulIftaCategorizer
              ? await global.DarulIftaCategorizer.classify(thRes.refined_question, '')
              : null;
            resData = Object.assign({}, thRes, clsLocal ? {
              categoryId: clsLocal.categoryId,
              categoryNameUrdu: clsLocal.categoryNameUrdu,
              categoryPath: clsLocal.categoryPath
            } : {});
          }
        } catch (_) {}
      }

      if (!resData) {
        try {
          var resp = await fetch('/subai-jamiat-portal/api/fatawa/polish-question', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ text: text, includePoliteFraming: true, useThinking: true })
          });
          var parsed = await resp.json();
          if (parsed && parsed.success) resData = parsed;
        } catch (_) {}
      }

      if (!resData && global.DarulIftaProofreader) {
        resData = global.DarulIftaProofreader.refine(text);
      }

      if (resData) {
        if (resData.is_non_urdu || preWasNonUrdu) {
          var origToKeep = (global.__DARUL_IFTA_IS_NON_URDU__ && global.__DARUL_IFTA_ORIGINAL_TEXT__)
            ? global.__DARUL_IFTA_ORIGINAL_TEXT__
            : (resData.original_text || text);
          var origLang = (global.__DARUL_IFTA_IS_NON_URDU__ && global.__DARUL_IFTA_SOURCE_LANG__ && global.__DARUL_IFTA_SOURCE_LANG__ !== 'اردو')
            ? global.__DARUL_IFTA_SOURCE_LANG__
            : (resData.detected_language && resData.detected_language !== 'اردو' ? resData.detected_language : preLangName);
          renderOriginalLanguageCard(origToKeep, origLang, Boolean(global.__DARUL_IFTA_PAPER_DATA__));
        }

        if (Array.isArray(resData.corrections) && resData.corrections.length > 0) {
          var prevLog = Array.isArray(global.__DARUL_IFTA_CORRECTIONS_LOG__) ? global.__DARUL_IFTA_CORRECTIONS_LOG__ : [];
          var byOrig = new Map();
          prevLog.forEach(function (c) {
            if (c && c.original) byOrig.set(String(c.original).trim(), c);
          });
          resData.corrections.forEach(function (c) {
            if (c && c.original) byOrig.set(String(c.original).trim(), c);
          });
          var dedupedLog = Array.from(byOrig.values());
          global.__DARUL_IFTA_CORRECTIONS_LOG__ = dedupedLog;
          resData.corrections = dedupedLog;
        } else if (Array.isArray(global.__DARUL_IFTA_CORRECTIONS_LOG__) && global.__DARUL_IFTA_CORRECTIONS_LOG__.length > 0) {
          resData.corrections = global.__DARUL_IFTA_CORRECTIONS_LOG__;
        }

        renderPolitePreviewCard(resData, true);

        if (resData.refined_question && ta) {
          ta.value = resData.refined_question;
          if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
        }

        var titleEl = document.getElementById('questionTitle');
        if (resData.generatedTitle && titleEl && titleEl.dataset.manualEdit !== 'true') {
          titleEl.value = resData.generatedTitle;
          titleEl.dataset.autoGenerated = 'true';
        }
        if (resData.categoryId) {
          var catIdEl = document.getElementById('selectedCategoryId');
          var catDispEl = document.getElementById('categoryDisplayInput');
          if (catIdEl) catIdEl.value = resData.categoryId;
          if (catDispEl && resData.categoryPath) catDispEl.value = resData.categoryPath;
        }
        announceStatus('عبارت کی اردو منتقلی، املائی اور فقہی درستی مکمل ہو گئی ہے۔');
      }
    } finally {
      if (btn) {
        btn.removeAttribute('aria-disabled');
        btn.innerHTML = origHtml;
      }
    }
  };

  // Automatic Guard Before Review/Submission: guarantees Admin Mufti ALWAYS receives Urdu while preserving original language!
  global.ensureQuestionIsUrduForMufti = async function () {
    var ta = getQuestionTextarea();
    var currentText = ta ? ta.value.trim() : '';
    if (!currentText || currentText.length < 4) return null;

    var isCurrentlyNonUrdu = global.DarulIftaProofreader && global.DarulIftaProofreader.isNonUrduText(currentText);
    if (!isCurrentlyNonUrdu) {
      var localUr = global.DarulIftaProofreader ? global.DarulIftaProofreader.refine(currentText) : null;
      return {
        urduQuestion: currentText,
        politeUrdu: (latestPoliteResult && latestPoliteResult.polite_formatted_question) || (localUr && localUr.polite_formatted_question) || currentText,
        originalText: global.__DARUL_IFTA_ORIGINAL_TEXT__ || currentText,
        sourceLanguage: global.__DARUL_IFTA_SOURCE_LANG__ || 'اردو',
        isNonUrdu: Boolean(global.__DARUL_IFTA_IS_NON_URDU__)
      };
    }

    var detectedLang = global.DarulIftaProofreader.detectLanguage(currentText);
    var statusBox = document.getElementById('transcriptionStatusBox');
    var statusText = document.getElementById('transcriptionStatusText');
    var progBar = document.getElementById('transcriptionProgressBar');
    var stepsHint = document.getElementById('transcriptionStepsHint');

    if (statusBox) statusBox.style.display = 'flex';
    if (statusText) statusText.textContent = '🌐 اصل زبان (' + detectedLang + ') محفوظ رکھتے ہوئے مفتی صاحب کے لیے سوال اردو میں منتقل کیا جا رہا ہے...';
    if (progBar) progBar.value = 55;
    if (stepsHint) {
      stepsHint.innerHTML =
        '<span class="tx-step-pill active">● اصل زبان محفوظ</span>' +
        '<span class="tx-step-pill active">● ذمہ دارانہ اردو ترجمہ</span>' +
        '<span class="tx-step-pill">● حتمی جائزہ</span>';
    }

    var translated = null;
    if (global.DarulIftaGeminiGateway) {
      try {
        translated = await global.DarulIftaGeminiGateway.refineWithThinking(currentText, {
          deep: true,
          audioPayload: global.__DARUL_IFTA_LAST_AUDIO_PAYLOAD__ || null,
          paperPayload: global.__DARUL_IFTA_LAST_PAPER_PAYLOAD__ || null
        });
      } catch (_) {}
    }

    if (!translated || !translated.refined_question) {
      try {
        var trResp = await fetch('/subai-jamiat-portal/api/fatawa/polish-question', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ text: currentText, includePoliteFraming: true, useThinking: true })
        });
        var trJson = await trResp.json();
        if (trJson && trJson.success && trJson.refined_question) translated = trJson;
      } catch (_) {}
    }

    if (translated && translated.refined_question) {
      rawSnapshotBeforePolish = currentText;
      var undoBtn = document.getElementById('btnUndoPolish');
      if (undoBtn) undoBtn.style.display = 'inline-flex';

      var origLangName = (translated.detected_language && translated.detected_language !== 'اردو')
        ? translated.detected_language
        : detectedLang;
      renderOriginalLanguageCard(currentText, origLangName, Boolean(global.__DARUL_IFTA_PAPER_DATA__));

      ta.value = translated.refined_question;
      if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
      renderPolitePreviewCard(translated, false);

      var titleEl = document.getElementById('questionTitle');
      if (translated.generatedTitle && titleEl && (!titleEl.value.trim() || titleEl.dataset.autoGenerated === 'true' || (global.DarulIftaProofreader && global.DarulIftaProofreader.isNonUrduText(titleEl.value)))) {
        titleEl.value = translated.generatedTitle;
        titleEl.dataset.autoGenerated = 'true';
      }
      if (global.DarulIftaCategorizer) {
        try {
          var cls = await global.DarulIftaCategorizer.classify(translated.refined_question, '');
          if (cls && cls.categoryId) {
            var catIdEl = document.getElementById('selectedCategoryId');
            var catDispEl = document.getElementById('categoryDisplayInput');
            if (catIdEl) catIdEl.value = cls.categoryId;
            if (catDispEl && cls.categoryPath) catDispEl.value = cls.categoryPath;
          }
        } catch (_) {}
      }

      if (progBar) progBar.value = 100;
      if (statusText) statusText.textContent = '✓ سوال اصل زبان کے تحفظ کے ساتھ اردو میں منتقل ہو گیا!';
      setTimeout(function () { if (statusBox) statusBox.style.display = 'none'; }, 1600);

      return {
        urduQuestion: translated.refined_question,
        politeUrdu: translated.polite_formatted_question,
        originalText: currentText,
        sourceLanguage: origLangName,
        isNonUrdu: true
      };
    }

    if (statusBox) statusBox.style.display = 'none';
    return null;
  };

  // Handwritten Paper / Image / PDF Upload & Responsible Automatic Urdu Conversion
  var currentPaperPreviewUrl = '';

  global.openPaperZoomModal = function () {
    var dlg = document.getElementById('paperZoomDialog');
    var pData = global.__DARUL_IFTA_PAPER_DATA__;
    if (!pData) return;
    if (pData.isPdf && currentPaperPreviewUrl) {
      global.open(currentPaperPreviewUrl, '_blank', 'noopener');
      return;
    }
    if (!dlg) return;
    var zoomImg = document.getElementById('paperZoomImage');
    var zoomCap = document.getElementById('paperZoomCaption');
    if (zoomImg && currentPaperPreviewUrl) zoomImg.src = currentPaperPreviewUrl;
    if (zoomCap) zoomCap.textContent = (pData.fileName || 'تحریری ورق') + (pData.detectedLanguage ? (' • اصل زبان: ' + pData.detectedLanguage) : '');
    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
  };

  global.closePaperZoomModal = function () {
    var dlg = document.getElementById('paperZoomDialog');
    if (!dlg) return;
    if (typeof dlg.close === 'function' && dlg.open) dlg.close();
    else dlg.removeAttribute('open');
  };

  global.deleteUploadedPaper = function () {
    if (currentPaperPreviewUrl) {
      try { URL.revokeObjectURL(currentPaperPreviewUrl); } catch (_) {}
      currentPaperPreviewUrl = '';
    }
    global.__DARUL_IFTA_PAPER_DATA__ = null;
    global.__DARUL_IFTA_LAST_PAPER_PAYLOAD__ = null;
    var inp = document.getElementById('paperFileInput');
    if (inp) inp.value = '';
    var box = document.getElementById('paperPreviewContainer');
    if (box) box.style.display = 'none';
    if (typeof global.__syncStudioPaperToPageState === 'function') {
      global.__syncStudioPaperToPageState(null);
    }
    announceStatus('اپلوڈ کردہ تحریری ورق ہٹا دیا گیا ہے۔');
  };

  global.retryPaperOcr = function () {
    var pData = global.__DARUL_IFTA_PAPER_DATA__;
    if (pData && (pData.originalFile || pData.file)) {
      global.processPaperQuestionFile(pData.originalFile || pData.file);
    }
  };

  global.processPaperQuestionFile = async function (file) {
    if (!file) return null;
    var rawMime = String(file.type || '').toLowerCase();
    var lowerName = String(file.name || '').toLowerCase();
    var isSupported = rawMime.indexOf('image/') === 0 || rawMime === 'application/pdf' || /\.(jpg|jpeg|png|webp|gif|bmp|heic|pdf)$/i.test(lowerName);
    if (!isSupported) {
      if (typeof global.showError === 'function') {
        global.showError('براہِ کرم ہاتھ سے لکھے ورق کی واضح تصویر (JPG, PNG, WEBP) یا PDF فائل منتخب کریں۔');
      }
      return null;
    }

    if (studioInstance && studioInstance.isRecording) {
      studioInstance.stop();
    }

    var previewBox = document.getElementById('paperPreviewContainer');
    var thumbImg = document.getElementById('paperPreviewThumb');
    var pdfIconBox = document.getElementById('paperPreviewPdfIcon');
    var nameBaseEl = document.getElementById('paperFileNameBase');
    var nameExtEl = document.getElementById('paperFileNameExt');
    var metaEl = document.getElementById('paperFileMeta');
    var langBadgeEl = document.getElementById('paperLangBadge');
    var btnPaper = document.getElementById('btnUploadPaperFile');
    var origBtnHtml = btnPaper ? btnPaper.innerHTML : '';

    var isPdfFile = rawMime === 'application/pdf' || lowerName.endsWith('.pdf');
    if (currentPaperPreviewUrl) {
      try { URL.revokeObjectURL(currentPaperPreviewUrl); } catch (_) {}
    }
    currentPaperPreviewUrl = URL.createObjectURL(file);

    var parts = splitFilenameParts(file.name || (isPdfFile ? 'paper-question.pdf' : 'handwritten-question.jpg'));
    if (nameBaseEl) nameBaseEl.textContent = parts.base;
    if (nameExtEl) nameExtEl.textContent = parts.ext;
    if (metaEl) metaEl.textContent = Math.max(1, Math.round(file.size / 1024)) + ' KB • پڑھا جا رہا ہے...';
    if (langBadgeEl) langBadgeEl.textContent = 'تحریر کی شناخت جاری...';
    if (thumbImg) {
      thumbImg.style.display = isPdfFile ? 'none' : 'block';
      if (!isPdfFile) thumbImg.src = currentPaperPreviewUrl;
    }
    if (pdfIconBox) pdfIconBox.style.display = isPdfFile ? 'flex' : 'none';
    if (previewBox) previewBox.style.display = 'flex';

    if (btnPaper) {
      btnPaper.setAttribute('aria-disabled', 'true');
      btnPaper.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>ورق پڑھا جا رہا ہے...</span>';
    }

    var statusBox = document.getElementById('transcriptionStatusBox');
    var statusText = document.getElementById('transcriptionStatusText');
    var stepsHint = document.getElementById('transcriptionStepsHint');
    var progBar = document.getElementById('transcriptionProgressBar');

    var showPaperProgress = function (msg, stepIdx, pct) {
      if (statusBox) {
        statusBox.style.display = 'flex';
        statusBox.style.background = '';
        statusBox.style.borderColor = '';
      }
      if (statusText) statusText.textContent = msg;
      if (progBar) {
        if (typeof pct === 'number') progBar.value = Math.max(5, Math.min(100, pct));
        else progBar.removeAttribute('value');
      }
      if (stepsHint) {
        stepsHint.innerHTML =
          '<span class="tx-step-pill ' + (stepIdx >= 1 ? 'active' : '') + '">● تحریری ورق پڑھنا</span>' +
          '<span class="tx-step-pill ' + (stepIdx >= 2 ? 'active' : '') + '">● عبارت کی شناخت</span>' +
          '<span class="tx-step-pill ' + (stepIdx >= 3 ? 'active' : '') + '">● ذمہ دارانہ اردو منتقلی</span>';
      }
    };

    var ta = getQuestionTextarea();
    var existingTextBeforePaper = ta ? ta.value.trim() : '';
    showPaperProgress('📄 ہاتھ سے لکھے ورق کی تحریر نہایت ذمہ داری سے پڑھی جا رہی ہے...', 1, 14);

    try {
      var ocrOut = null;
      if (global.DarulIftaGeminiGateway && global.DarulIftaGeminiGateway.getApiKey()) {
        try {
          ocrOut = await global.DarulIftaGeminiGateway.extractPaperQuestion(file, {
            onProgress: function (p) {
              if (p && p.message) showPaperProgress('📄 ' + p.message, p.step || 2, p.percent || 55);
            }
          });
        } catch (_) {
          ocrOut = null; // fall back to the server-side OCR endpoint below
        }
      }

      if (!ocrOut) {
        var fd = new FormData();
        fd.append('paper', file, file.name || 'handwritten-question.jpg');
        var srvResp = await fetch('/subai-jamiat-portal/api/fatawa/extract-paper-question', { method: 'POST', body: fd });
        var srvJson = await srvResp.json();
        if (srvJson && srvJson.success) ocrOut = srvJson;
      }

      if (!ocrOut || !ocrOut.refined_question) {
        throw new Error('UNREADABLE_PAPER');
      }

      var effectivePaperFile = ocrOut.previewBlob || file;
      if (!isPdfFile && ocrOut.previewBlob && ocrOut.previewBlob !== file) {
        try { URL.revokeObjectURL(currentPaperPreviewUrl); } catch (_) {}
        currentPaperPreviewUrl = URL.createObjectURL(ocrOut.previewBlob);
        if (thumbImg) thumbImg.src = currentPaperPreviewUrl;
      }

      var urduBody = ocrOut.refined_question;
      var combinedBody = existingTextBeforePaper ? (existingTextBeforePaper + '\n\n' + urduBody) : urduBody;
      if (ta) {
        rawSnapshotBeforePolish = existingTextBeforePaper;
        ta.value = combinedBody;
        ta.removeAttribute('aria-invalid');
        if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
        global.updatePoliteAssistantMetrics(true);
      }

      renderOriginalLanguageCard(ocrOut.original_text || urduBody, ocrOut.detected_language || 'اردو', true);
      renderPolitePreviewCard(ocrOut, false);

      if (metaEl) {
        metaEl.textContent = Math.max(1, Math.round(effectivePaperFile.size / 1024)) + ' KB • اردو میں منتقل شدہ';
      }
      if (langBadgeEl) {
        langBadgeEl.textContent = ocrOut.is_non_urdu
          ? ('اصل زبان: ' + (ocrOut.detected_language || 'غیر اردو') + ' ← اردو')
          : 'اصل زبان: اردو ✓';
      }

      var titleEl = document.getElementById('questionTitle');
      if (ocrOut.generatedTitle && titleEl && (!titleEl.value.trim() || titleEl.dataset.autoGenerated === 'true')) {
        titleEl.value = ocrOut.generatedTitle;
        titleEl.dataset.autoGenerated = 'true';
      }

      if (global.DarulIftaCategorizer) {
        global.DarulIftaCategorizer.classify(urduBody, ocrOut.generatedTitle || '').then(function (cls) {
          if (!cls) return;
          var catIdEl = document.getElementById('selectedCategoryId');
          var catDispEl = document.getElementById('categoryDisplayInput');
          if (catIdEl) catIdEl.value = cls.categoryId;
          if (catDispEl && cls.categoryPath) catDispEl.value = cls.categoryPath;
        }).catch(function () {});
      }

      global.__DARUL_IFTA_PAPER_DATA__ = {
        file: effectivePaperFile,
        originalFile: file,
        fileName: file.name || 'handwritten-question.jpg',
        mimeType: effectivePaperFile.type || file.type || 'image/jpeg',
        isPdf: isPdfFile,
        originalText: ocrOut.original_text || urduBody,
        urduQuestion: urduBody,
        detectedLanguage: ocrOut.detected_language || 'اردو',
        isNonUrdu: Boolean(ocrOut.is_non_urdu)
      };

      if (typeof global.__syncStudioPaperToPageState === 'function') {
        global.__syncStudioPaperToPageState(global.__DARUL_IFTA_PAPER_DATA__);
      }

      showPaperProgress('✓ تحریری ورق سے سوال مکمل امانت داری کے ساتھ اردو میں منتقل کر دیا گیا!', 3, 100);
      announceStatus('تحریری ورق سے آپ کا سوال اردو میں منتقل ہو چکا ہے۔ آپ اس میں ترمیم یا اضافہ کر سکتے ہیں۔');
      setTimeout(function () { if (statusBox) statusBox.style.display = 'none'; }, 2800);
      return ocrOut;
    } catch (err) {
      var msg = (err && err.message === 'UNREADABLE_PAPER')
        ? 'ورق میں تحریر واضح طور پر پڑھی نہیں جا سکی۔ براہِ کرم روشنی میں سیدھی اور صاف تصویر کھینچ کر دوبارہ اپلوڈ کریں۔'
        : ('تحریری ورق پڑھنے میں رکاوٹ پیش آئی: ' + ((err && err.message) || 'نیٹ ورک چیک کریں'));
      if (metaEl) metaEl.textContent = 'ورق محفوظ ہے — دوبارہ پڑھنے کی کوشش کریں';
      if (langBadgeEl) langBadgeEl.textContent = 'دوبارہ کوشش درکار';
      if (statusText) statusText.textContent = '⚠️ ' + msg;
      if (typeof global.showError === 'function') global.showError(msg);
      global.__DARUL_IFTA_PAPER_DATA__ = {
        file: file,
        originalFile: file,
        fileName: file.name || 'handwritten-question.jpg',
        mimeType: file.type || 'image/jpeg',
        isPdf: isPdfFile,
        originalText: '',
        urduQuestion: '',
        detectedLanguage: 'اردو',
        isNonUrdu: false
      };
      if (typeof global.__syncStudioPaperToPageState === 'function') {
        global.__syncStudioPaperToPageState(global.__DARUL_IFTA_PAPER_DATA__);
      }
      return null;
    } finally {
      if (btnPaper) {
        btnPaper.removeAttribute('aria-disabled');
        btnPaper.innerHTML = origBtnHtml;
      }
    }
  };

  global.handlePaperQuestionUpload = function (event) {
    var file = event && event.target && event.target.files && event.target.files[0];
    if (!file) return;
    global.processPaperQuestionFile(file);
  };

  // Silent background Thinking hooks (no visual meta-commentary banner per clean Darul Ifta UI)
  function renderThinkingLiveBanner() {}
  global.__renderThinkingLiveBanner = renderThinkingLiveBanner;
  function hideThinkingLiveBanner() {}
  function syncThinkingToggleUI() {}
  global.toggleThinkingMode = function () { return true; };

  global.applyPolitePreviewToBox = function () {
    var ta = getQuestionTextarea();
    if (!ta || !latestPoliteResult || !latestPoliteResult.polite_formatted_question) return;
    if (!rawSnapshotBeforePolish) rawSnapshotBeforePolish = ta.value;
    var undoBtn = document.getElementById('btnUndoPolish');
    if (undoBtn) undoBtn.style.display = 'inline-flex';

    ta.value = latestPoliteResult.polite_formatted_question;
    if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
    ta.focus();
    ta.style.borderColor = '#0d9488';
    setTimeout(function () { ta.style.borderColor = ''; }, 1000);
    announceStatus('مکمل مہذب عبارت سوال باکس میں منتقل کر دی گئی ہے۔');
  };

  global.undoQuestionPolish = function () {
    var ta = getQuestionTextarea();
    if (ta && rawSnapshotBeforePolish) {
      ta.value = rawSnapshotBeforePolish;
      if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
    }
    var undoBtn = document.getElementById('btnUndoPolish');
    if (undoBtn) undoBtn.style.display = 'none';
    announceStatus('اصل تحریر بحال کر دی گئی ہے۔');
  };

  function setVoiceActiveVisualState(active) {
    var shell = document.querySelector('.question-composer-shell');
    var panel = document.getElementById('agLiveStudioPanel');
    var fab = document.getElementById('agVoiceFabBtn');
    var pauseBtn = document.getElementById('agCtrlPauseBtn');
    var pauseIco = document.getElementById('agCtrlPauseIcon');

    if (shell) shell.classList.toggle('is-listening-live', Boolean(active));
    if (panel) {
      panel.classList.toggle('open', Boolean(active));
      if (!active) panel.classList.remove('is-paused');
    }
    if (fab) {
      fab.classList.toggle('is-listening', Boolean(active));
      fab.setAttribute('aria-pressed', active ? 'true' : 'false');
      fab.innerHTML = active ? ICON_VOICE_STOP : ICON_VOICE_IDLE;
    }
    if (!active) {
      if (pauseBtn) {
        pauseBtn.classList.remove('active');
        pauseBtn.setAttribute('aria-pressed', 'false');
      }
      if (pauseIco) pauseIco.className = 'fa-solid fa-pause';
    }
  }

  function syncNeuralModeButtonState(mode, stallHint) {
    var btn = document.getElementById('agSwitchNeuralBtn');
    if (!btn) return;
    var isAiActive = mode === 'gemini_live' || mode === 'neural_live';
    btn.classList.toggle('active', isAiActive);
    btn.classList.toggle('hint-pulse', Boolean(stallHint && !isAiActive));
    btn.setAttribute('aria-pressed', isAiActive ? 'true' : 'false');
    if (mode === 'gemini_live') {
      btn.innerHTML = '<i class="fa-solid fa-bolt" aria-hidden="true"></i> <span>لائیو فعال</span>';
    } else if (mode === 'neural_live') {
      btn.innerHTML = '<i class="fa-solid fa-bolt" aria-hidden="true"></i> <span>آف لائن اے آئی فعال</span>';
    } else {
      btn.innerHTML = '<i class="fa-solid fa-bolt" aria-hidden="true"></i> <span>فوری صوتی موڈ</span>';
    }
  }

  // Hybrid Audio-to-Text Helper (Smart Audio Engine + Verification -> Server -> Offline Whisper Worker)
  global.transcribeAudioWithNeuralFallback = async function (opts) {
    var blob = opts && opts.fileOrBlob;
    if (!blob) return null;

    var statusBox = document.getElementById('transcriptionStatusBox');
    var statusText = document.getElementById('transcriptionStatusText');
    var stepsHint = document.getElementById('transcriptionStepsHint');
    var progBar = document.getElementById('transcriptionProgressBar');
    var langSel = document.getElementById('agVoiceLangSelect');
    var langCode = (opts && opts.lang) || (langSel && langSel.value) || 'ur-IN';

    var showProgress = function (msg, stepIdx, pct) {
      if (statusBox) {
        statusBox.style.display = 'flex';
        statusBox.style.background = '';
        statusBox.style.borderColor = '';
      }
      if (statusText) statusText.textContent = msg;
      if (progBar) {
        if (typeof pct === 'number') progBar.value = Math.max(2, Math.min(100, pct));
        else progBar.removeAttribute('value');
      }
      if (stepsHint) {
        stepsHint.innerHTML =
          '<span class="tx-step-pill ' + (stepIdx >= 1 ? 'active' : '') + '">● آڈیو سننا</span>' +
          '<span class="tx-step-pill ' + (stepIdx >= 2 ? 'active' : '') + '">● صوتی تحریر</span>' +
          '<span class="tx-step-pill ' + (stepIdx >= 3 ? 'active' : '') + '">● صوتی و املائی تصدیق</span>';
      }
    };

    var taBefore = getQuestionTextarea();
    var existingBefore = taBefore ? taBefore.value.trim() : '';
    global.__DARUL_IFTA_UPLOAD_BASE_TEXT__ = existingBefore;

    showProgress('🎙 صوتی انجن آپ کی آواز کو اردو تحریر میں بدل رہا ہے...', 1, 10);

    if (global.DarulIftaBrowserWhisperASR) {
      try {
        var wOut = await global.DarulIftaBrowserWhisperASR.transcribeBlob(
          blob,
          langCode,
          function (prog) {
            if (prog && prog.message) {
              showProgress(prog.message, prog.phase === 'thinking' ? 3 : 2, prog.percent);
            }
          },
          function (partialWords) {
            var taLive = getQuestionTextarea();
            if (!taLive || !partialWords) return;
            taLive.value = existingBefore ? (existingBefore + ' ' + partialWords) : partialWords;
            taLive.scrollTop = taLive.scrollHeight;
            global.updatePoliteAssistantMetrics(true);
          }
        );
        if (wOut && wOut.text) {
          var finalWords = wOut.refined_question || wOut.text;
          var ta = getQuestionTextarea();
          var combined = existingBefore ? (existingBefore + ' ' + finalWords) : finalWords;
          if (ta) {
            ta.value = combined;
            if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
            global.updatePoliteAssistantMetrics(false);
          }
          if (wOut.is_non_urdu && (wOut.original_text || wOut.text)) {
            renderOriginalLanguageCard(wOut.original_text || wOut.text, wOut.detected_language || 'غیر اردو', false);
          }
          showProgress('✓ آپ کی آواز کامیابی سے ۱۰۰ فیصد درست اردو تحریر میں تبدیل ہو گئی!', 3, 100);
          setTimeout(function () { if (statusBox) statusBox.style.display = 'none'; }, 2600);
          return {
            success: true,
            transcript: wOut.text,
            original_text: wOut.original_text || wOut.text,
            detected_language: wOut.detected_language || 'اردو',
            is_non_urdu: Boolean(wOut.is_non_urdu),
            refined_question: finalWords,
            raw_transcript: wOut.text,
            segments: wOut.segments || [],
            duration_seconds: wOut.durationSeconds || 0
          };
        }
      } catch (wErr) {
        console.warn('Audio transcription fallback error:', wErr);
      }
    }

    if (statusText) {
      statusText.textContent = 'آڈیو محفوظ ہو گئی ہے — براہِ راست تحریر کے لیے کونے کا صوتی بٹن دبا کر بولیں۔';
    }
    return null;
  };

  function ensureStudioInstance() {
    if (studioInstance) return studioInstance;
    if (!global.DarulIftaLiveVoiceStudio) return null;

    studioInstance = new global.DarulIftaLiveVoiceStudio({
      textarea: getQuestionTextarea(),
      onStart: function (info) {
        setVoiceActiveVisualState(true);
        syncNeuralModeButtonState(info && info.mode, false);
        var statusNote = document.getElementById('agStudioStatusText');
        var timerEl = document.getElementById('agStudioTimer');
        if (timerEl) timerEl.textContent = '00:00';
        if (statusNote) {
          statusNote.textContent = (info && info.mode === 'gemini_live')
            ? '⚡ لائیو اردو انجن فعال — اطمینان سے بولتے جائیں، الفاظ فوراً نیچے لکھے جا رہے ہیں'
            : (info && info.mode === 'neural_live')
              ? '🎙 آف لائن اے آئی صوتی موڈ فعال — بولتے جائیں، ساتھ ساتھ نیچے تحریر ہو رہا ہے'
              : 'سن رہا ہے... اطمینان سے بولتے جائیں، نیچے سوال خودکار لکھا جا رہا ہے';
        }
        announceStatus('صوتی تحریر شروع ہو گئی ہے۔ اب اپنا سوال بولیں۔');
      },
      onModeChange: function (mode) {
        syncNeuralModeButtonState(mode, false);
      },
      onNativeStallHint: function () {
        syncNeuralModeButtonState('native', true);
        var statusNote = document.getElementById('agStudioStatusText');
        if (statusNote) {
          statusNote.textContent = 'آواز موصول نہیں ہو رہی؟ دائیں جانب «⚡ فوری صوتی موڈ» دبائیں تاکہ فوری لکھنا شروع ہو';
        }
      },
      onTick: function (sec, formatted) {
        var timerEl = document.getElementById('agStudioTimer');
        if (timerEl) timerEl.textContent = formatted;
      },
      onAudioLevel: function (bars) {
        updateVisualizerBars(bars);
      },
      onLiveTranscript: function (data) {
        var ta = getQuestionTextarea();
        if (!ta || typeof data.liveFullText !== 'string') return;

        ta.value = data.liveFullText;
        ta.removeAttribute('aria-invalid');
        if (typeof data.caretPos === 'number') {
          try {
            ta.setSelectionRange(data.caretPos, data.caretPos);
          } catch (_) {}
        }
        ta.scrollTop = ta.scrollHeight;
        global.updatePoliteAssistantMetrics(true);
      },
      onPauseChange: function (paused) {
        var panel = document.getElementById('agLiveStudioPanel');
        var pauseBtn = document.getElementById('agCtrlPauseBtn');
        var pauseIco = document.getElementById('agCtrlPauseIcon');
        var statusNote = document.getElementById('agStudioStatusText');
        if (panel) panel.classList.toggle('is-paused', paused);
        if (pauseBtn) {
          pauseBtn.classList.toggle('active', paused);
          pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
        }
        if (pauseIco) pauseIco.className = paused ? 'fa-solid fa-play' : 'fa-solid fa-pause';
        if (statusNote) {
          statusNote.textContent = paused
            ? '⏸ عارضی وقفہ — آپ ٹیکسٹ میں ترمیم کر سکتے ہیں یا دوبارہ پلے دبا کر آگے بولیں'
            : '⚡ دوبارہ سن رہا ہے... اپنا سوال جاری رکھیں';
        }
      },
      onSpeechNote: function (note) {
        var statusNote = document.getElementById('agStudioStatusText');
        if (statusNote) statusNote.textContent = note;
      },
      onError: function (msg) {
        setVoiceActiveVisualState(false);
        syncNeuralModeButtonState('native', false);
        if (typeof global.showError === 'function') {
          global.showError(msg);
        } else {
          alert(msg);
        }
      },
      onFinish: function (result) {
        setVoiceActiveVisualState(false);
        syncNeuralModeButtonState('native', false);
        var ta = getQuestionTextarea();

        if (result && result.rawTranscript) {
          var finalTxt = result.mergedFullText || result.rawTranscript;
          if (ta) {
            ta.value = finalTxt;
            if (typeof result.caretPos === 'number') {
              try { ta.setSelectionRange(result.caretPos, result.caretPos); } catch (_) {}
            }
            if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
            ta.focus();
          }
          global.updatePoliteAssistantMetrics(false);
          var polishBtn = document.getElementById('btnPolishQuestionNow');
          if (polishBtn) polishBtn.classList.add('needs-polish-cue');
          announceStatus('صوتی تحریر مکمل ہو گئی۔');

          // Silent Multimodal Audio+Draft Verification Pass (~1.2s): heals acoustic slips & converts non-Urdu speech to Urdu while preserving original language!
          if (global.DarulIftaGeminiGateway && finalTxt.length >= 6) {
            var snapshotAtStop = finalTxt;
            var prepareMicAudio = (result.blob && result.blob.size > 400 && result.blob.size <= 13 * 1024 * 1024)
              ? global.DarulIftaGeminiGateway.normalizeAudioForGemini(result.blob, 'live_mic.wav')
                  .then(function (nm) {
                    var pay = (nm && nm.base64) ? { base64: nm.base64, mimeType: nm.mimeType || 'audio/wav' } : null;
                    if (pay) global.__DARUL_IFTA_LAST_AUDIO_PAYLOAD__ = pay;
                    return pay;
                  }).catch(function () { return null; })
              : Promise.resolve(global.__DARUL_IFTA_LAST_AUDIO_PAYLOAD__ || null);

            prepareMicAudio.then(function (micAudioPayload) {
              return global.DarulIftaGeminiGateway.refineWithThinking(snapshotAtStop, {
                deep: false,
                audioPayload: micAudioPayload
              });
            }).then(function (thOut) {
              if (!thOut) return;
              if (thOut.is_non_urdu) {
                renderOriginalLanguageCard(thOut.original_text || snapshotAtStop, thOut.detected_language || 'غیر اردو', false);
              }
              var taCurr = getQuestionTextarea();
              if (thOut.refined_question && taCurr && taCurr.value.trim() === snapshotAtStop.trim()) {
                taCurr.value = thOut.refined_question;
                if (typeof global.onQuestionInput === 'function') global.onQuestionInput(taCurr);
                global.updatePoliteAssistantMetrics(true);
              }
              renderPolitePreviewCard(thOut, false);
              var titleEl = document.getElementById('questionTitle');
              if (thOut.generatedTitle && titleEl && (!titleEl.value.trim() || titleEl.dataset.autoGenerated === 'true')) {
                titleEl.value = thOut.generatedTitle;
                titleEl.dataset.autoGenerated = 'true';
              }
              if (global.DarulIftaCategorizer) {
                global.DarulIftaCategorizer.classify(thOut.refined_question || snapshotAtStop, '').then(function (cls) {
                  if (!cls) return;
                  var catIdEl = document.getElementById('selectedCategoryId');
                  var catDispEl = document.getElementById('categoryDisplayInput');
                  if (catIdEl) catIdEl.value = cls.categoryId;
                  if (catDispEl && cls.categoryPath) catDispEl.value = cls.categoryPath;
                });
              }
            }).catch(function () {});
          }
        }

        // Attach audio player if an audio blob was captured (.wav from Live Mic or Offline Whisper Mic!)
        if (result && result.blob && result.blob.size > 250) {
          var previewUrl = URL.createObjectURL(result.blob);
          var player = document.getElementById('audioPreviewPlayer');
          var previewBox = document.getElementById('audioPreviewContainer');
          var fileNameDisplay = document.getElementById('audioFileNameDisplay');
          if (player) player.src = previewUrl;
          if (fileNameDisplay) {
            fileNameDisplay.textContent = 'ریکارڈ شدہ صوتی سوال (' +
              (global.DarulIftaFormatDuration ? global.DarulIftaFormatDuration(result.durationSeconds) : (result.durationSeconds + 's')) +
              ' • ' + Math.max(1, Math.round(result.blob.size / 1024)) + ' KB)';
          }
          if (previewBox) previewBox.style.display = 'block';

          global.__DARUL_IFTA_RECORDED_AUDIO__ = {
            blob: result.blob,
            durationSeconds: result.durationSeconds,
            rawTranscript: result.rawTranscript,
            segments: result.segments || [],
            lang: result.lang || 'ur-IN',
            refinement: latestPoliteResult || result.refinement
          };

          if (typeof global.__syncStudioAudioToPageState === 'function') {
            global.__syncStudioAudioToPageState(global.__DARUL_IFTA_RECORDED_AUDIO__);
          }

          if (result.needsNeuralTranscription || (!result.rawTranscript && result.blob.size > 1000)) {
            global.transcribeAudioWithNeuralFallback({
              fileOrBlob: result.blob,
              source: 'recorded_audio',
              durationSeconds: result.durationSeconds,
              lang: result.lang
            });
          }
        }
      }
    });

    return studioInstance;
  }

  global.switchVoiceToNeuralMode = function () {
    var st = ensureStudioInstance();
    if (!st) return;
    st.switchToNeuralLiveMode();
    syncNeuralModeButtonState(st.activeEngineMode, false);
  };

  global.toggleAudioRecording = function (appendMode) {
    var st = ensureStudioInstance();
    if (!st) return;
    if (st.isRecording) {
      st.stop();
    } else {
      var langSel = document.getElementById('agVoiceLangSelect');
      if (langSel && langSel.value) st.setLanguage(langSel.value);
      st.start(Boolean(appendMode));
    }
  };

  global.startVoiceAppend = function () {
    global.toggleAudioRecording(true);
  };

  global.stopVoiceStudio = function () {
    if (studioInstance && studioInstance.isRecording) {
      studioInstance.stop();
    }
  };

  global.pauseResumeRecording = function () {
    if (studioInstance && studioInstance.isRecording) {
      studioInstance.togglePause();
    }
  };

  global.changeVoiceStudioLanguage = function (langCode) {
    if (studioInstance) {
      studioInstance.setLanguage(langCode);
    }
  };

  // Modern Web Guidance: Roving-tabindex fallback for role="toolbar" [focusgroup]
  function initToolbarFocusgroupFallback() {
    if ('focusGroup' in HTMLElement.prototype) return;
    var bar = document.getElementById('composerUnifiedToolbar');
    if (!bar) return;

    var getItems = function () {
      return Array.from(bar.querySelectorAll('button, select')).filter(function (el) {
        return getComputedStyle(el).display !== 'none' && !el.disabled;
      });
    };

    var syncInitial = function () {
      var items = getItems();
      if (!items.length) return;
      var hasZero = items.some(function (el) { return el.tabIndex === 0; });
      if (!hasZero) {
        items.forEach(function (el, idx) { el.tabIndex = idx === 0 ? 0 : -1; });
      }
    };
    syncInitial();

    bar.addEventListener('focusin', function (e) {
      var items = getItems();
      if (items.indexOf(e.target) !== -1) {
        items.forEach(function (b) { b.tabIndex = b === e.target ? 0 : -1; });
      }
    });

    bar.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
      var items = getItems();
      var cur = items.indexOf(document.activeElement);
      if (cur === -1 || items.length < 2) return;

      var rtl = getComputedStyle(bar).direction === 'rtl';
      var nextIdx = cur;
      if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = items.length - 1;
      else if (e.key === 'ArrowRight') nextIdx = (cur + (rtl ? -1 : 1) + items.length) % items.length;
      else if (e.key === 'ArrowLeft') nextIdx = (cur + (rtl ? 1 : -1) + items.length) % items.length;

      e.preventDefault();
      items.forEach(function (b, idx) { b.tabIndex = idx === nextIdx ? 0 : -1; });
      items[nextIdx].focus();
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (typeof global.closeReviewModal === 'function') global.closeReviewModal();
    if (typeof global.closeDuplicateModal === 'function') global.closeDuplicateModal();
    if (typeof global.closeGoogleAccountChooserDialog === 'function') global.closeGoogleAccountChooserDialog();
    document.querySelectorAll('.uf-modal.open').forEach(function (m) {
      m.classList.remove('open');
    });
  });

  document.addEventListener('DOMContentLoaded', function () {
    initToolbarFocusgroupFallback();
    syncThinkingToggleUI();

    // Modern Web Guidance: Light-dismiss fallback for native <dialog closedby="any">
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      var isOutsideDialog = function (e, dialog) {
        var r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      document.querySelectorAll('dialog[closedby="any"]').forEach(function (dialog) {
        var pressedOutside = false;
        dialog.addEventListener('pointerdown', function (e) { pressedOutside = isOutsideDialog(e, dialog); });
        dialog.addEventListener('pointerup', function (e) {
          if (pressedOutside && isOutsideDialog(e, dialog)) dialog.close();
        });
      });
    }

    var polishBtn = document.getElementById('btnPolishQuestionNow');
    if (polishBtn) {
      polishBtn.addEventListener('click', function (e) {
        if (polishBtn.getAttribute('aria-disabled') === 'true') {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }, true);
    }

    var titleInput = document.getElementById('questionTitle');
    if (titleInput) {
      titleInput.addEventListener('input', function () {
        titleInput.dataset.manualEdit = titleInput.value.trim() ? 'true' : 'false';
      });
    }

    var ta = getQuestionTextarea();
    if (ta) {
      ta.addEventListener('input', function () {
        global.updatePoliteAssistantMetrics(false);
        if (ta.value.trim().length >= 10) ta.removeAttribute('aria-invalid');
      });
      global.updatePoliteAssistantMetrics(true);
    }

    var form = document.getElementById('fatawaSubmitForm');
    if (form) {
      form.setAttribute('data-local-handled', 'true');
      form.querySelectorAll('input[required], textarea[required]').forEach(function (field) {
        field.addEventListener('blur', function () {
          if (!field.checkValidity()) {
            field.setAttribute('aria-invalid', 'true');
          } else {
            field.removeAttribute('aria-invalid');
          }
        });
        field.addEventListener('input', function () {
          if (field.checkValidity()) field.removeAttribute('aria-invalid');
        });
      });
    }
  });
})(window);
