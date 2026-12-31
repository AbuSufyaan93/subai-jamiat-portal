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
        var localRef = global.DarulIftaProofreader.refine(text);
        var cardOpen = document.getElementById('politePreviewCard');
        var alreadyVisible = cardOpen && cardOpen.classList.contains('visible');
        renderPolitePreviewCard(localRef, alreadyVisible);

        var polishBtn = document.getElementById('btnPolishQuestionNow');
        if (polishBtn) {
          if (localRef.corrections && localRef.corrections.length > 0) {
            polishBtn.classList.add('needs-polish-cue');
          } else {
            polishBtn.classList.remove('needs-polish-cue');
          }
        }
      }
    }, 480);
  };

  // Explicit 1-Click Polite & Linguistic Refinement Button ("عبارت مہذب و درست کریں")
  global.polishQuestionNow = async function () {
    // If voice studio is still listening when user clicks Polish, stop cleanly first so all words are committed!
    if (studioInstance && studioInstance.isRecording) {
      studioInstance.stop();
    }

    var ta = getQuestionTextarea();
    var text = ta ? ta.value.trim() : '';
    if (!text || text.length < 4) {
      if (typeof global.showError === 'function') {
        global.showError('براہ کرم عبارت مہذب اور درست کرنے سے پہلے سوال لکھیں یا کونے والا صوتی بٹن دبا کر بولیں۔');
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

      var resData = null;
      var useThinkNow = !global.DarulIftaGeminiGateway || global.DarulIftaGeminiGateway.isThinkingEnabled();
      if (useThinkNow) {
        renderThinkingLiveBanner('🧠 تھنکنگ موڈ: فقہی اصطلاحات، قرآنی الفاظ اور اسلوب کا گہرا علمی تجزیہ جاری ہے...', true);
      }

      try {
        var resp = await fetch('/api/fatawa/polish-question', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ text: text, includePoliteFraming: true, useThinking: useThinkNow })
        });
        var parsed = await resp.json();
        if (parsed && parsed.success) resData = parsed;
      } catch (_) {}

      // If server did not run Gemini Thinking (e.g. Express without server key), run Gemini Thinking right from browser!
      if ((!resData || (!resData.thinking_applied && useThinkNow)) && useThinkNow && global.DarulIftaGeminiGateway) {
        try {
          var thRes = await global.DarulIftaGeminiGateway.refineWithThinking(text, {
            deep: true,
            onThought: function (note) { renderThinkingLiveBanner(note, true); }
          });
          if (thRes && thRes.refined_question) {
            var clsLocal = global.DarulIftaCategorizer
              ? await global.DarulIftaCategorizer.classify(thRes.refined_question, '')
              : null;
            resData = Object.assign({}, resData || {}, thRes, clsLocal ? {
              categoryId: clsLocal.categoryId,
              categoryNameUrdu: clsLocal.categoryNameUrdu,
              categoryPath: clsLocal.categoryPath
            } : {});
          }
        } catch (_) {}
      }

      if (!resData && global.DarulIftaProofreader) {
        resData = global.DarulIftaProofreader.refine(text);
      }

      if (resData) {
        if (resData.thought_note) {
          renderThinkingLiveBanner('🧠 تھنکنگ موڈ خلاصہ: ' + resData.thought_note, false);
        } else {
          hideThinkingLiveBanner();
        }

        if (Array.isArray(resData.corrections) && resData.corrections.length > 0) {
          var prevLog = Array.isArray(global.__DARUL_IFTA_CORRECTIONS_LOG__) ? global.__DARUL_IFTA_CORRECTIONS_LOG__ : [];
          var seenKeys = new Set(prevLog.map(function (c) { return (c.original || '') + '=>' + (c.corrected || ''); }));
          resData.corrections.forEach(function (c) {
            var k = (c.original || '') + '=>' + (c.corrected || '');
            if (!seenKeys.has(k)) {
              prevLog.push(c);
              seenKeys.add(k);
            }
          });
          global.__DARUL_IFTA_CORRECTIONS_LOG__ = prevLog;
          resData.corrections = prevLog;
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
        announceStatus('عبارت کی املائی اور فقہی درستی مکمل ہو گئی ہے۔');
      }
    } finally {
      if (btn) {
        btn.removeAttribute('aria-disabled');
        btn.innerHTML = origHtml;
      }
    }
  };

  function renderThinkingLiveBanner(note, isStreaming) {
    var box = document.getElementById('thinkingInsightBanner');
    if (!box) return;
    if (!note) {
      box.style.display = 'none';
      return;
    }
    box.style.display = 'flex';
    box.classList.toggle('is-thinking', Boolean(isStreaming));
    box.innerHTML =
      '<span class="thinking-badge-pill"><i class="fa-solid fa-brain" aria-hidden="true"></i> Gemini تھنکنگ</span>' +
      '<span class="thinking-note-body">' + esc(String(note).replace(/^🧠\s*/, '')) + '</span>' +
      '<button type="button" class="thinking-close-btn" onclick="document.getElementById(\'thinkingInsightBanner\').style.display=\'none\'" aria-label="بند کریں">×</button>';
  }
  global.__renderThinkingLiveBanner = renderThinkingLiveBanner;

  function hideThinkingLiveBanner() {
    var box = document.getElementById('thinkingInsightBanner');
    if (box) box.style.display = 'none';
  }

  function syncThinkingToggleUI() {
    var btn = document.getElementById('btnThinkingModeToggle');
    if (!btn || !global.DarulIftaGeminiGateway) return;
    var active = global.DarulIftaGeminiGateway.isThinkingEnabled();
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.classList.toggle('is-active', active);
    btn.innerHTML = active
      ? '<i class="fa-solid fa-brain" aria-hidden="true"></i> <span>تھنکنگ موڈ: فعال</span>'
      : '<i class="fa-solid fa-brain" aria-hidden="true"></i> <span>تھنکنگ موڈ: بند</span>';
  }

  global.toggleThinkingMode = function () {
    if (!global.DarulIftaGeminiGateway) return;
    var next = !global.DarulIftaGeminiGateway.isThinkingEnabled();
    global.DarulIftaGeminiGateway.setThinkingEnabled(next);
    syncThinkingToggleUI();
    announceStatus(next ? 'تھنکنگ موڈ فعال کر دیا گیا ہے۔' : 'تھنکنگ موڈ بند کر دیا گیا ہے۔');
  };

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
      btn.innerHTML = '<i class="fa-solid fa-bolt" aria-hidden="true"></i> <span>Gemini لائیو فعال</span>';
    } else if (mode === 'neural_live') {
      btn.innerHTML = '<i class="fa-solid fa-bolt" aria-hidden="true"></i> <span>آف لائن اے آئی فعال</span>';
    } else {
      btn.innerHTML = '<i class="fa-solid fa-bolt" aria-hidden="true"></i> <span>Gemini اے آئی موڈ</span>';
    }
  }

  // Hybrid Audio-to-Text Helper (Gemini Transcribe 1 + Thinking -> Server -> Offline Whisper Worker)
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
          '<span class="tx-step-pill ' + (stepIdx >= 2 ? 'active' : '') + '">● Gemini صوتی تحریر</span>' +
          '<span class="tx-step-pill ' + (stepIdx >= 3 ? 'active' : '') + '">● 🧠 تھنکنگ درستی</span>';
      }
    };

    var taBefore = getQuestionTextarea();
    var existingBefore = taBefore ? taBefore.value.trim() : '';
    global.__DARUL_IFTA_UPLOAD_BASE_TEXT__ = existingBefore;

    showProgress('🎙 گوگل Gemini صوتی انجن آپ کی آواز کو اردو تحریر میں بدل رہا ہے...', 1, 10);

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
          if (wOut.thought_note) {
            renderThinkingLiveBanner('🧠 تھنکنگ موڈ خلاصہ: ' + wOut.thought_note, false);
          }
          showProgress('✓ آپ کی آواز کامیابی سے تحریر میں تبدیل ہو گئی!', 3, 100);
          setTimeout(function () { if (statusBox) statusBox.style.display = 'none'; }, 3200);
          return {
            success: true,
            transcript: wOut.text,
            refined_question: finalWords,
            raw_transcript: wOut.text,
            segments: wOut.segments || [],
            duration_seconds: wOut.durationSeconds || 0
          };
        }
      } catch (wErr) {
        console.warn('Gemini/Whisper fallback error:', wErr);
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
            ? '⚡ گوگل Gemini لائیو اردو انجن فعال — اطمینان سے بولتے جائیں، الفاظ فوراً نیچے لکھے جا رہے ہیں'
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
          statusNote.textContent = 'آواز موصول نہیں ہو رہی؟ دائیں جانب «⚡ Gemini اے آئی موڈ» دبائیں تاکہ فوری لکھنا شروع ہو';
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

          // Non-blocking Gemini Thinking Mode pass after live mic stops: pre-synthesizes scholarly title, category & polite preview while keeping user's spoken text intact for editing!
          if (global.DarulIftaGeminiGateway && global.DarulIftaGeminiGateway.isThinkingEnabled() && finalTxt.length >= 8) {
            var snapshotAtStop = finalTxt;
            global.DarulIftaGeminiGateway.refineWithThinking(snapshotAtStop, {
              deep: false
            }).then(function (thOut) {
              if (!thOut) return;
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

        // Attach audio player if an audio blob was captured (.wav from Gemini Live Mic or Offline Whisper Mic!)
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
