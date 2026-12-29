/**
 * Dar-ul-Ifta Antigravity Live Voice-to-Text Studio & Polite Question UI Controller
 * Subai Jamiat Ahle Hadees Mumbai
 * Works identically on GitHub Pages static portal AND Express live server.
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

  function resolvePortalPath(relPath) {
    var base = global.__SJAHM_BASE_ROOT__ || '';
    if (base) {
      return base.replace(/\/$/, '') + (relPath.startsWith('/') ? relPath : '/' + relPath);
    }
    return relPath;
  }
  global.resolvePortalPath = resolvePortalPath;

  // Define handleFormSubmit(event) so pressing Enter inside #fatawaSubmitForm works cleanly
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
      var pct = (levels && levels[i] != null) ? levels[i] : 15;
      bars[i].style.height = Math.max(6, Math.round((pct / 100) * 32)) + 'px';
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
    wrap.innerHTML = corrections.slice(0, 8).map(function (c) {
      return '<span class="polite-corr-chip" title="' + esc(c.reason || 'اصلاح') + '">' +
        '<s>' + esc(c.original) + '</s> ← <b>' + esc(c.corrected) + '</b></span>';
    }).join('');
  }

  function renderPolitePreviewCard(result, forceShow) {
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

    if (forceShow || (result.corrections && result.corrections.length > 0) || (result.polite_formatted_question.length >= 20)) {
      card.classList.add('visible');
    }

    // Sync hidden fields if present on form
    var hPolite = document.getElementById('politeFormattedHidden');
    if (hPolite) hPolite.value = result.polite_formatted_question || '';
    var hRaw = document.getElementById('rawTranscriptHidden');
    if (hRaw && result.raw_transcript) hRaw.value = result.raw_transcript;
  }

  // Live Word/Char Count + Gentle Debounced Polite Preview
  global.updatePoliteAssistantMetrics = function () {
    var ta = getQuestionTextarea();
    var text = ta ? ta.value.trim() : '';
    var wordCountEl = document.getElementById('qWordCount');
    var charCountEl = document.getElementById('qCharCount');
    var words = text ? text.split(/\s+/).filter(Boolean).length : 0;
    if (wordCountEl) wordCountEl.textContent = String(words);
    if (charCountEl) charCountEl.textContent = String(text.length);

    clearTimeout(politeDebounceTimer);
    if (text.length < 12) {
      var card = document.getElementById('politePreviewCard');
      if (card) card.classList.remove('visible');
      latestPoliteResult = null;
      global.__DARUL_IFTA_POLITE_RESULT__ = null;
      return;
    }

    politeDebounceTimer = setTimeout(function () {
      if (global.DarulIftaProofreader) {
        var localRef = global.DarulIftaProofreader.refine(text);
        renderPolitePreviewCard(localRef, false);
      }
    }, 550);
  };

  // Explicit 1-Click Polite & Linguistic Refinement Button
  global.polishQuestionNow = async function () {
    var ta = getQuestionTextarea();
    var text = ta ? ta.value.trim() : '';
    if (!text || text.length < 5) {
      if (typeof global.showError === 'function') {
        global.showError('براہ کرم عبارت مہذب اور درست کرنے سے پہلے سوال کے چند الفاظ درج کریں یا بول کر ریکارڈ کریں۔');
      }
      if (ta) ta.focus();
      return;
    }

    var btn = document.getElementById('btnPolishQuestionNow');
    var origHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> عبارت مہذب بنائی جا رہی ہے...';
    }

    try {
      if (!global.__DARUL_IFTA_RAW_BEFORE_POLISH__) {
        global.__DARUL_IFTA_RAW_BEFORE_POLISH__ = text;
      }
      rawSnapshotBeforePolish = text;
      var undoBtn = document.getElementById('btnUndoPolish');
      if (undoBtn) undoBtn.style.display = 'inline-flex';

      var resData = null;
      try {
        var resp = await fetch('/api/fatawa/polish-question', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ text: text, includePoliteFraming: true })
        });
        var parsed = await resp.json();
        if (parsed && parsed.success) resData = parsed;
      } catch (_) {}

      if (!resData && global.DarulIftaProofreader) {
        resData = global.DarulIftaProofreader.refine(text);
      }

      if (resData) {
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
        // Update textarea with refined (cleaned) text immediately while keeping full polite preview visible
        if (resData.refined_question && ta) {
          ta.value = resData.refined_question;
          if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
        }
        // Also sync auto title & category if returned
        var titleEl = document.getElementById('questionTitle');
        if (resData.generatedTitle && titleEl && (!titleEl.value.trim() || titleEl.dataset.autoGenerated === 'true')) {
          titleEl.value = resData.generatedTitle;
          titleEl.dataset.autoGenerated = 'true';
        }
        if (resData.categoryId) {
          var catIdEl = document.getElementById('selectedCategoryId');
          var catDispEl = document.getElementById('categoryDisplayInput');
          if (catIdEl) catIdEl.value = resData.categoryId;
          if (catDispEl && resData.categoryPath) catDispEl.value = resData.categoryPath;
        }
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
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
  };

  global.undoQuestionPolish = function () {
    var ta = getQuestionTextarea();
    if (ta && rawSnapshotBeforePolish) {
      ta.value = rawSnapshotBeforePolish;
      if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
    }
    var undoBtn = document.getElementById('btnUndoPolish');
    if (undoBtn) undoBtn.style.display = 'none';
  };

  function ensureStudioInstance() {
    if (studioInstance) return studioInstance;
    if (!global.DarulIftaLiveVoiceStudio) return null;

    studioInstance = new global.DarulIftaLiveVoiceStudio({
      textarea: getQuestionTextarea(),
      onStart: function (info) {
        var panel = document.getElementById('agLiveStudioPanel');
        var fab = document.getElementById('agVoiceFabBtn');
        var recBtn = document.getElementById('btnToggleRecording');
        var recText = document.getElementById('recBtnText');
        var micIcon = document.getElementById('recMicIcon');
        var statusNote = document.getElementById('agStudioStatusText');
        var streamBox = document.getElementById('agLiveTranscriptStream');
        var timerEl = document.getElementById('agStudioTimer');

        if (panel) {
          panel.classList.add('open');
          panel.classList.remove('is-paused');
        }
        if (fab) fab.classList.add('is-listening');
        if (recBtn) recBtn.classList.add('recording');
        if (recText) recText.textContent = '⏹ ریکارڈنگ مکمل کریں';
        if (micIcon) micIcon.className = 'fa-solid fa-stop';
        if (timerEl) timerEl.textContent = '00:00';
        if (statusNote) {
          statusNote.textContent = info.speechSupported
            ? 'سن رہا ہے... اپنا شرعی سوال اطمینان سے بیان فرمائیں — الفاظ فوراً تحریر ہو رہے ہیں'
            : 'آڈیو ریکارڈ ہو رہی ہے (اس براؤزر میں لائیو اسپیچ دستیاب نہیں، مکمل ہونے پر آڈیو محفوظ ہوگی)';
        }
        if (streamBox) {
          streamBox.innerHTML = '<span class="ag-live-placeholder">🎙 بولنا شروع کریں... ادھر آپ بولیں گے، ادھر سوال تحریر ہوتا جائے گا۔</span>';
        }
      },
      onTick: function (sec, formatted) {
        var timerEl = document.getElementById('agStudioTimer');
        if (timerEl) timerEl.textContent = formatted;
        var legacyTimer = document.getElementById('recordingTimerText');
        if (legacyTimer) legacyTimer.textContent = formatted;
      },
      onAudioLevel: function (bars) {
        updateVisualizerBars(bars);
      },
      onLiveTranscript: function (data) {
        var streamBox = document.getElementById('agLiveTranscriptStream');
        if (streamBox) {
          var finalHtml = esc(data.finalSessionText || '');
          var interimHtml = data.interimText ? (' <span class="ag-live-interim">' + esc(data.interimText) + '</span>') : '';
          streamBox.innerHTML = (finalHtml || interimHtml)
            ? (finalHtml + interimHtml)
            : '<span class="ag-live-placeholder">🎙 سن رہا ہے...</span>';
          streamBox.scrollTop = streamBox.scrollHeight;
        }

        // Instant real-time sync straight into #questionBody ("ادھر بول کر سوال پیش کئے ادھر ٹیکسٹ تیار ہے")
        var ta = getQuestionTextarea();
        if (ta && data.liveFullText) {
          ta.value = data.liveFullText;
          if (typeof global.updatePoliteAssistantMetrics === 'function') {
            global.updatePoliteAssistantMetrics();
          }
        }
      },
      onPauseChange: function (paused) {
        var panel = document.getElementById('agLiveStudioPanel');
        var pauseBtn = document.getElementById('agCtrlPauseBtn');
        var pauseIco = document.getElementById('agCtrlPauseIcon');
        var statusNote = document.getElementById('agStudioStatusText');
        if (panel) panel.classList.toggle('is-paused', paused);
        if (pauseBtn) pauseBtn.classList.toggle('active', paused);
        if (pauseIco) pauseIco.className = paused ? 'fa-solid fa-play' : 'fa-solid fa-microphone-slash';
        if (statusNote) {
          statusNote.textContent = paused
            ? '⏸ ریکارڈنگ عارضی طور پر رکی ہوئی ہے — جاری رکھنے کے لیے مائیک بٹن دبائیں'
            : '🎙 دوبارہ سن رہا ہے... اپنا سوال جاری رکھیں';
        }
      },
      onSpeechNote: function (note) {
        var statusNote = document.getElementById('agStudioStatusText');
        if (statusNote) statusNote.textContent = note;
      },
      onError: function (msg) {
        var panel = document.getElementById('agLiveStudioPanel');
        if (panel) panel.classList.remove('open');
        if (typeof global.showError === 'function') {
          global.showError(msg);
        } else {
          alert(msg);
        }
      },
      onFinish: function (result) {
        var panel = document.getElementById('agLiveStudioPanel');
        var fab = document.getElementById('agVoiceFabBtn');
        var recBtn = document.getElementById('btnToggleRecording');
        var recText = document.getElementById('recBtnText');
        var micIcon = document.getElementById('recMicIcon');
        var appendBtn = document.getElementById('btnAppendVoice');

        if (panel) panel.classList.remove('open', 'is-paused');
        if (fab) fab.classList.remove('is-listening');
        if (recBtn) recBtn.classList.remove('recording');
        if (recText) recText.textContent = 'دوبارہ ریکارڈ کریں';
        if (micIcon) micIcon.className = 'fa-solid fa-microphone';
        if (appendBtn) appendBtn.style.display = 'inline-flex';

        var ta = getQuestionTextarea();
        var refinedObj = result.refinement || null;
        var mergedText = '';
        if (result.rawTranscript) {
          var cleanPart = (refinedObj && refinedObj.refined_question) ? refinedObj.refined_question : result.rawTranscript;
          mergedText = result.baseTextBeforeSession
            ? (result.baseTextBeforeSession + '\n' + cleanPart)
            : cleanPart;
          if (ta) {
            ta.value = mergedText;
            if (typeof global.onQuestionInput === 'function') global.onQuestionInput(ta);
            ta.focus();
          }
          if (global.DarulIftaProofreader) {
            var fullRefined = global.DarulIftaProofreader.refine(mergedText);
            fullRefined.raw_transcript = result.rawTranscript;
            renderPolitePreviewCard(fullRefined, true);
          }
        }

        // Attach audio preview player and sync with page state
        if (result.blob) {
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
            refinement: latestPoliteResult || refinedObj
          };

          // Sync with page's existing `state` via global helper if exposed, and call server transcription if needed
          if (typeof global.__syncStudioAudioToPageState === 'function') {
            global.__syncStudioAudioToPageState(global.__DARUL_IFTA_RECORDED_AUDIO__);
          }

          // Trigger server refinement/transcription (especially helpful if browser had no Web Speech API)
          if (typeof global.triggerImmediateAudioTranscription === 'function') {
            global.triggerImmediateAudioTranscription({
              fileOrBlob: result.blob,
              source: 'recorded_audio',
              durationSeconds: result.durationSeconds,
              clientTranscript: result.rawTranscript || '',
              clientSegments: result.segments || [],
              fileName: 'recorded_voice.webm',
              skipOverwriteIfAlreadyFilled: Boolean(result.rawTranscript)
            });
          }
        }
      }
    });

    return studioInstance;
  }

  // Override / upgrade global voice studio handlers cleanly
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

  // Modern Web Guidance: Escape key closes any open modal + ARIA validation sync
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
    var ta = getQuestionTextarea();
    if (ta) {
      ta.addEventListener('input', function () {
        global.updatePoliteAssistantMetrics();
        if (ta.value.trim().length >= 10) ta.removeAttribute('aria-invalid');
      });
      global.updatePoliteAssistantMetrics();
    }

    // Sync ARIA invalid state cleanly on blur/input for required fields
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
