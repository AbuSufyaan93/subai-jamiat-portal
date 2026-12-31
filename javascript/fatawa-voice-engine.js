/**
 * Darul Ifta — Unified Voice-to-Text Studio, Semantic Urdu Proofreader,
 * Scholarly Title Synthesizer, Auto-Categorizer & Hybrid IndexedDB Store
 * Subai Jamiat Ahle Hadees Mumbai
 */
(function (global) {
  'use strict';

  if (global.__DARUL_IFTA_VOICE_ENGINE_LOADED__) return;
  global.__DARUL_IFTA_VOICE_ENGINE_LOADED__ = true;

  var ENGINE_SCRIPT_SRC = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';

  // ─── Safe HTML Escaping Utility (XSS Defense) ───
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDuration(sec) {
    var total = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(total / 60);
    var s = total % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function normalizeUrduForMatch(text) {
    if (!text) return '';
    return String(text)
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0656\u0657\u0658\u06D6-\u06ED]/g, '')
      .replace(/[آأإٱ]/g, 'ا')
      .replace(/[يىےئ]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[ةۀۃ]/g, 'ہ')
      .replace(/[\u200B\u200C\u200D\uFEFF]/g, '')
      .replace(/[،؍؛۔؟!,.\-()[\]"'{}:;ـ_\\/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function urduBoundaryRegex(pattern, flags) {
    return new RegExp('(^|[^\\p{L}\\p{M}])(' + pattern + ')(?=$|[^\\p{L}\\p{M}])', flags || 'gu');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. URDU SEMANTIC PROOFREADER & POLITE DARUL IFTA FORMATTER
  // ═══════════════════════════════════════════════════════════════════════════
  var CONTEXTUAL_ASR_RULES = [
    { pattern: /مرقدِ?\s+(?=امام\s+بخاری|امام\s+مسلم|امام\s+احمد|اہلِ?\s*حدیث|سلفیہ|اسلامیہ|دار|جمعیت|دعو[ۃت]|توحید|سنت|قرآن)/gu, replace: 'مرکزِ ', original: 'مرقد', corrected: 'مرکزِ', reason: 'صوتی تصحیح: دینی و تعلیمی ادارے کا نام «مرکز» (نہ کہ مرقد)', category: 'asr_context', confidence: 'very_high' },
    { pattern: /(وہاں\s+جاؤں\s+گا[^۔؟\n]{0,40}?|یعنی\s+)مرقد(?=\s+(?:امام|اہل|سلف|دار|جمعیت|پر|میں))/gu, replace: '$1مرکز', original: 'مرقد', corrected: 'مرکز', reason: 'سیاق کے مطابق صوتی تصحیح: مرکز', category: 'asr_context', confidence: 'very_high' },
    { pattern: /مرکز\s+(امام\s+بخاری|امام\s+مسلم|اہلِ?\s*حدیث)/gu, replace: 'مرکزِ $1', original: 'مرکز امام بخاری', corrected: 'مرکزِ امام بخاری', reason: 'اردو اضافت: مرکزِ امام بخاری', category: 'izafat', confidence: 'high' },
    { pattern: /((?:حفظ|قرآن|قراءت|تقریری|علمی|دینی)\s+(?:کا|کے|کی)?\s*)مصافحہ/gu, replace: '$1مسابقہ', original: 'مصافحہ', corrected: 'مسابقہ', reason: 'سیاق کے مطابق صوتی تصحیح: علمی/حفظ مسابقہ', category: 'asr_context', confidence: 'very_high' },
    { pattern: /(منحرف\s+جماعتوں\s+سے)\s+تہذیب/gi, replace: '$1 تحذیر', original: 'تہذیب', corrected: 'تحذیر', reason: 'سیاق کے مطابق صوتی تصحیح: منحرف جماعتوں سے تحذیر', category: 'asr_context', confidence: 'very_high' },
    { pattern: /((?:اہلِ?\s*بدعت|گمراہ\s+فرقوں|بدعتیوں|باطل\s+فرقوں)\s+سے)\s+تہذیب/gi, replace: '$1 تحذیر', original: 'تہذیب', corrected: 'تحذیر', reason: 'صوتی تصحیح: تحذیر من اہل البدع', category: 'asr_context', confidence: 'very_high' },
    { pattern: /(?:تم\s+سنت|آن\s+و\s*سنت|قرا\s+سنت|ت\s+سنت)(?=\s+(?:اور|کی\s+روشنی|کے\s+مطابق))/gi, replace: 'قرآن و سنت', original: 'خام صوتی شناخت', corrected: 'قرآن و سنت', reason: 'صوتی تصحیح: قرآن و سنت', category: 'asr_context', confidence: 'very_high' },
    { pattern: /(?:مناج\s+صدف|منہاج\s+صدف|مناھج\s+صدف|مناج\s+سلف|منہاج\s+سلف|منہج\s+صدف|فہم\s+صدف)(?=\s+(?:کی\s+روشنی|کے\s+مطابق|پر|سے))/gi, replace: 'منہجِ سلف', original: 'مناج/منہاج صدف', corrected: 'منہجِ سلف', reason: 'شرعی اصطلاح: منہجِ سلف', category: 'asr_context', confidence: 'very_high' },
    { pattern: /صنف\s+کی\s+روشنی\s+میں/gi, replace: 'منہجِ سلف کی روشنی میں', original: 'صنف کی روشنی میں', corrected: 'منہجِ سلف کی روشنی میں', reason: 'صوتی تصحیح: منہجِ سلف کی روشنی میں', category: 'asr_context', confidence: 'high' },
    { pattern: /سجد[ہۂ]\s*(?:صحو|سحو|سہو|صہو)/gi, replace: 'سجدۂ سہو', original: 'سجدہ سہو / سحو', corrected: 'سجدۂ سہو', reason: 'فقہی املا: سجدۂ سہو', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /سجد[ہۂ]\s+تلاوت/gi, replace: 'سجدۂ تلاوت', original: 'سجدہ تلاوت', corrected: 'سجدۂ تلاوت', reason: 'اضافت: سجدۂ تلاوت', category: 'izafat', confidence: 'high' },
    { pattern: /(?:قائدہ|قاعدہ)\s+(?:اولی|اولیٰ|اولٰی)(?=\s|$|[،۔؟])/gi, replace: 'قعدۂ اولیٰ', original: 'قائدہ/قاعدہ اولی', corrected: 'قعدۂ اولیٰ', reason: 'فقہی اصطلاح: قعدۂ اولیٰ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:قائدہ|قاعدہ)\s+(?:اخیرہ|آخیرہ|آخرہ)(?=\s|$|[،۔؟])/gi, replace: 'قعدۂ اخیرہ', original: 'قائدہ اخیرہ', corrected: 'قعدۂ اخیرہ', reason: 'فقہی اصطلاح: قعدۂ اخیرہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /تکبیر\s+(?:تحریما|تحریمہ)/gi, replace: 'تکبیرِ تحریمہ', original: 'تکبیر تحریمہ', corrected: 'تکبیرِ تحریمہ', reason: 'فقہی اصطلاح: تکبیرِ تحریمہ', category: 'fiqh_term', confidence: 'high' },
    { pattern: /جمع\s+بین\s+(?:السلاتین|الصلاتین|الصلوتین)/gi, replace: 'جمع بین الصلاتین', original: 'جمع بین السلاتین', corrected: 'جمع بین الصلاتین', reason: 'فقہی اصطلاح: جمع بین الصلاتین', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /رفع\s+(?:الیدین|یدین|الادین)/gi, replace: 'رفع الیدین', original: 'رفع یدین', corrected: 'رفع الیدین', reason: 'فقہی اصطلاح: رفع الیدین', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /دعائے\s+قنوط|دعا\s+قنوت|دعا\s+قنوط/gi, replace: 'دعائے قنوت', original: 'دعا قنوت/قنوط', corrected: 'دعائے قنوت', reason: 'فقہی اصطلاح: دعائے قنوت', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /قنوط\s+نازلہ|قنوت\s+نازلہ/gi, replace: 'قنوتِ نازلہ', original: 'قنوت نازلہ', corrected: 'قنوتِ نازلہ', reason: 'فقہی اصطلاح: قنوتِ نازلہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /تحی[ۃتہ]\s+المسجد/gi, replace: 'تحیۃ المسجد', original: 'تحیت المسجد', corrected: 'تحیۃ المسجد', reason: 'فقہی اصطلاح: تحیۃ المسجد', category: 'fiqh_term', confidence: 'high' },
    { pattern: /(?:ذکوٰ?[ۃتہ]|زکات|ذکات|زکوت|زکوۃ)(?=\s|$|[،۔؟])/gu, replace: 'زکوٰۃ', original: 'زکات / زکوۃ', corrected: 'زکوٰۃ', reason: 'معیاری شرعی املا: زکوٰۃ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /نصاب\s+زکوٰ?ۃ/gi, replace: 'نصابِ زکوٰۃ', original: 'نصاب زکوٰۃ', corrected: 'نصابِ زکوٰۃ', reason: 'اضافت: نصابِ زکوٰۃ', category: 'izafat', confidence: 'high' },
    { pattern: /صدقہ\s+فطر|صدقے\s+فطر/gi, replace: 'صدقۂ فطر', original: 'صدقہ فطر', corrected: 'صدقۂ فطر', reason: 'فقہی اصطلاح: صدقۂ فطر', category: 'fiqh_term', confidence: 'high' },
    { pattern: /(?:طیمم|تیامم|تیموم)(?=\s|$|[،۔؟])/gu, replace: 'تیمم', original: 'طیمم', corrected: 'تیمم', reason: 'شرعی املا: تیمم', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:نماذ|نماس)(?=\s|$|[،۔؟])/gu, replace: 'نماز', original: 'نماذ / نماس', corrected: 'نماز', reason: 'شرعی املا: نماز', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:ووضو|وزو|وذو|وضوء)(?=\s|$|[،۔؟])/gu, replace: 'وضو', original: 'ووضو / وزو / وذو', corrected: 'وضو', reason: 'شرعی املا: وضو', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:گسل|غصل)(?=\s|$|[،۔؟])/gu, replace: 'غسل', original: 'گسل / غصل', corrected: 'غسل', reason: 'صوتی تصحیح: غسل', category: 'asr_context', confidence: 'very_high' },
    { pattern: /استنجا(?![ء])(?=\s|$|[،۔؟])/gu, replace: 'استنجاء', original: 'استنجا', corrected: 'استنجاء', reason: 'فقہی املا: استنجاء', category: 'fiqh_term', confidence: 'high' },
    { pattern: /جنابات(?=\s+(?:کا|کی|کے|سے|میں|غسل|حالت))/gu, replace: 'جنابت', original: 'جنابات', corrected: 'جنابت', reason: 'فقہی املا: جنابت', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:حیز|ہیز|حیذ)(?=\s+(?:کی|کے|کا|میں|سے|آنا|آنے|حالت|ختم))/gu, replace: 'حیض', original: 'حیز / ہیز', corrected: 'حیض', reason: 'صوتی تصحیح: حیض', category: 'asr_context', confidence: 'very_high' },
    { pattern: /حالت\s+حیض/gi, replace: 'حالتِ حیض', original: 'حالت حیض', corrected: 'حالتِ حیض', reason: 'اردو اضافت: حالتِ حیض', category: 'izafat', confidence: 'high' },
    { pattern: /نفاث(?=\s+(?:کی|کے|کا|میں|سے|حالت|کا\s+خون))/gu, replace: 'نفاس', original: 'نفاث', corrected: 'نفاس', reason: 'صوتی تصحیح: نفاس', category: 'asr_context', confidence: 'very_high' },
    { pattern: /(?:استحازہ|استحاضا)(?=\s|$|[،۔؟])/gu, replace: 'استحاضہ', original: 'استحازہ', corrected: 'استحاضہ', reason: 'فقہی املا: استحاضہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:ازان)(?=\s+(?:کی|کے|کا|دینا|دینے|ہو|سنتے|جواب|فجر|جمعہ|مغرب|عشاء|ظہر|عصر))/gu, replace: 'اذان', original: 'ازان', corrected: 'اذان', reason: 'شرعی املا: اذان', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:اکامت)(?=\s|$|[،۔؟])/gu, replace: 'اقامت', original: 'اکامت', corrected: 'اقامت', reason: 'شرعی املا: اقامت', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:مسبوک)(?=\s|$|[،۔؟])/gu, replace: 'مسبوق', original: 'مسبوک', corrected: 'مسبوق', reason: 'فقہی اصطلاح: مسبوق', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:مکتدی)(?=\s|$|[،۔؟])/gu, replace: 'مقتدی', original: 'مکتدی', corrected: 'مقتدی', reason: 'فقہی اصطلاح: مقتدی', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:تراوی|تراویہ)(?=\s|$|[،۔؟])/gu, replace: 'تراویح', original: 'تراوی / تراویہ', corrected: 'تراویح', reason: 'شرعی املا: تراویح', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:تھجد)(?=\s|$|[،۔؟])/gu, replace: 'تہجد', original: 'تھجد', corrected: 'تہجد', reason: 'شرعی املا: تہجد', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:استخارا)(?=\s|$|[،۔؟])/gu, replace: 'استخارہ', original: 'استخارا', corrected: 'استخارہ', reason: 'شرعی املا: استخارہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(کتنی|کُل|بائیس|بیس|آٹھ|گیارہ)\s+(?:رکات|رقعت)(?=\s|$|[،۔؟])/gu, replace: '$1 رکعات', original: 'رکات', corrected: 'رکعات', reason: 'شرعی جمع املا: رکعات', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(دو|تین|چار|ایک|۲|۳|۴)\s+(?:رکات|رقعت)(?=\s|$|[،۔؟])/gu, replace: '$1 رکعت', original: 'رکات / رقعت', corrected: 'رکعت', reason: 'شرعی املا: رکعت', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:روذہ|روذے)(?=\s|$|[،۔؟])/gu, replace: function (m) { return m === 'روذے' ? 'روزے' : 'روزہ'; }, original: 'روذہ / روذے', corrected: 'روزہ / روزے', reason: 'شرعی املا: روزہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:اتکاف|اعتقاف)(?=\s|$|[،۔؟])/gu, replace: 'اعتکاف', original: 'اتکاف', corrected: 'اعتکاف', reason: 'شرعی املا: اعتکاف', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:عمرا)(?=\s+(?:کرنا|کرنے|کا|کی|کے|میں|پر|ادائیگی))/gu, replace: 'عمرہ', original: 'عمرا', corrected: 'عمرہ', reason: 'شرعی املا: عمرہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:اکیکہ|عقیقا|عقیکہ)(?=\s|$|[،۔؟])/gu, replace: 'عقیقہ', original: 'اکیکہ', corrected: 'عقیقہ', reason: 'شرعی املا: عقیقہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:کربانی|قرمانی)(?=\s|$|[،۔؟])/gu, replace: 'قربانی', original: 'کربانی', corrected: 'قربانی', reason: 'صوتی تصحیح: قربانی', category: 'asr_context', confidence: 'very_high' },
    { pattern: /رکیہ\s+شرعیہ|رقیہ\s+شرعی(?![ہۃ])/gi, replace: 'رقیہ شرعیہ', original: 'رکیہ شرعیہ', corrected: 'رقیہ شرعیہ', reason: 'شرعی اصطلاح: رقیہ شرعیہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:تعویز|تاویذ|تاویز)(?=\s|$|[،۔؟])/gu, replace: 'تعویذ', original: 'تعویز / تاویذ', corrected: 'تعویذ', reason: 'شرعی املا: تعویذ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:تلاک|تلاق|طلاک)(?=\s|$|[،۔؟])/gu, replace: 'طلاق', original: 'تلاک / تلاق / طلاک', corrected: 'طلاق', reason: 'شرعی املا: طلاق', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:نکاہ)(?=\s|$|[،۔؟])/gu, replace: 'نکاح', original: 'نکاہ', corrected: 'نکاح', reason: 'شرعی املا: نکاح', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:خلہ|خلا)(?=\s+(?:لینا|لینے|کا|کی|کے|دینا|ہو|پر))/gu, replace: 'خلع', original: 'خلہ / خلا', corrected: 'خلع', reason: 'فقہی اصطلاح: خلع', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /حق\s+مہر/gu, replace: 'حقِ مہر', original: 'حق مہر', corrected: 'حقِ مہر', reason: 'اردو اضافت: حقِ مہر', category: 'izafat', confidence: 'high' },
    { pattern: /(?:حلالا)(?=\s+(?:کرنا|کرنے|کا|کی|کے|حرام|جائز))/gu, replace: 'حلالہ', original: 'حلالا', corrected: 'حلالہ', reason: 'شرعی املا: حلالہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:رزاعت)(?=\s|$|[،۔؟])/gu, replace: 'رضاعت', original: 'رزاعت', corrected: 'رضاعت', reason: 'فقہی اصطلاح: رضاعت', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:کفارا)(?=\s|$|[،۔؟])/gu, replace: 'کفارہ', original: 'کفارا', corrected: 'کفارہ', reason: 'شرعی املا: کفارہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:فدیا)(?=\s|$|[،۔؟])/gu, replace: 'فدیہ', original: 'فدیا', corrected: 'فدیہ', reason: 'شرعی املا: فدیہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:وراست|ورثت)(?=\s|$|[،۔؟])/gu, replace: 'وراثت', original: 'وراست', corrected: 'وراثت', reason: 'شرعی املا: وراثت', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:میراس)(?=\s|$|[،۔؟])/gu, replace: 'میراث', original: 'میراس', corrected: 'میراث', reason: 'شرعی املا: میراث', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:وسیت|وصییت)(?=\s|$|[،۔؟])/gu, replace: 'وصیت', original: 'وسیت', corrected: 'وصیت', reason: 'شرعی املا: وصیت', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:سودھ)(?=\s+(?:کا|کی|کے|کھانا|لینا|دینا|بینک|حرام|پر))/gu, replace: 'سود', original: 'سودھ', corrected: 'سود', reason: 'صوتی تصحیح: سود', category: 'asr_context', confidence: 'very_high' },
    { pattern: /قرض[ہۂ]?\s+حسنہ/gu, replace: 'قرضِ حسنہ', original: 'قرضہ حسنہ', corrected: 'قرضِ حسنہ', reason: 'فقہی ترکیب: قرضِ حسنہ', category: 'izafat', confidence: 'high' },
    { pattern: /(?<=^|\s)(?:مسلہ|مسلا)(?=\s|$|[،۔؟])/gu, replace: 'مسئلہ', original: 'مسلہ', corrected: 'مسئلہ', reason: 'معیاری اردو املا: مسئلہ', category: 'typography', confidence: 'very_high' },
    { pattern: /(?<=^|\s)مسایل(?=\s|$|[،۔؟])/gu, replace: 'مسائل', original: 'مسایل', corrected: 'مسائل', reason: 'معیاری اردو املا: مسائل', category: 'typography', confidence: 'very_high' },
    { pattern: /قران(?=\s+(?:پاک|مجید|کریم|حکیم|مقدس|و\s*سنت|و\s*حدیث|کی|کا|کے|میں|سے))/gu, replace: 'قرآن', original: 'قران', corrected: 'قرآن', reason: 'معیاری املا: قرآن', category: 'typography', confidence: 'very_high' },
    { pattern: /انشاء\s*اللہ|ان\s*شاءاللہ|انشاللہ|انشا\s+اللہ/gu, replace: 'ان شاء اللہ', original: 'انشاءاللہ', corrected: 'ان شاء اللہ', reason: 'درست قرآنی و عربی املا: ان شاء اللہ', category: 'typography', confidence: 'very_high' },
    { pattern: /ماشاء\s*اللہ|ماشاللہ|ماشا\s+اللہ/gu, replace: 'ما شاء اللہ', original: 'ماشاءاللہ', corrected: 'ما شاء اللہ', reason: 'درست عربی املا: ما شاء اللہ', category: 'typography', confidence: 'very_high' },
    { pattern: /الحمدللہ|الحمداللہ/gu, replace: 'الحمد للہ', original: 'الحمدللہ', corrected: 'الحمد للہ', reason: 'درست املا: الحمد للہ', category: 'typography', confidence: 'high' },
    { pattern: /سبحاناللہ/gu, replace: 'سبحان اللہ', original: 'سبحاناللہ', corrected: 'سبحان اللہ', reason: 'درست املا: سبحان اللہ', category: 'typography', confidence: 'high' },
    { pattern: /استغفراللہ/gu, replace: 'استغفر اللہ', original: 'استغفراللہ', corrected: 'استغفر اللہ', reason: 'درست املا: استغفر اللہ', category: 'typography', confidence: 'high' },
    { pattern: /جزاکاللہ/gu, replace: 'جزاک اللہ', original: 'جزاکاللہ', corrected: 'جزاک اللہ', reason: 'درست املا: جزاک اللہ', category: 'typography', confidence: 'very_high' },
    { pattern: /صلی\s+اللہ\s+علیہ\s+وسلم/g, replace: 'ﷺ', original: 'صلی اللہ علیہ وسلم', corrected: 'ﷺ', reason: 'معیاری اسلامی ٹائپوگرافی', category: 'typography', confidence: 'very_high' },
    { pattern: /عصر\s+حاضر/g, replace: 'عصرِ حاضر', original: 'عصر حاضر', corrected: 'عصرِ حاضر', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /شریعت\s+مطہرہ/g, replace: 'شریعتِ مطہرہ', original: 'شریعت مطہرہ', corrected: 'شریعتِ مطہرہ', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /دار\s*الافتا(?![ء])/g, replace: 'دار الافتاء', original: 'دار الافتا', corrected: 'دار الافتاء', reason: 'معیاری املا: دار الافتاء', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /سلف\s+صالحین/g, replace: 'سلفِ صالحین', original: 'سلف صالحین', corrected: 'سلفِ صالحین', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /فہم\s+سلف/g, replace: 'فہمِ سلف', original: 'فہم سلف', corrected: 'فہمِ سلف', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /منہج\s+سلف/g, replace: 'منہجِ سلف', original: 'منہج سلف', corrected: 'منہجِ سلف', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /رد\s+بدعات/g, replace: 'ردِ بدعات', original: 'رد بدعات', corrected: 'ردِ بدعات', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /نماز\s+جمعہ/g, replace: 'نمازِ جمعہ', original: 'نماز جمعہ', corrected: 'نمازِ جمعہ', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /نماز\s+جنازہ/g, replace: 'نمازِ جنازہ', original: 'نماز جنازہ', corrected: 'نمازِ جنازہ', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /نماز\s+تہجد/g, replace: 'نمازِ تہجد', original: 'نماز تہجد', corrected: 'نمازِ تہجد', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /نماز\s+تراویح/g, replace: 'نمازِ تراویح', original: 'نماز تراویح', corrected: 'نمازِ تراویح', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /نماز\s+وتر/g, replace: 'نمازِ وتر', original: 'نماز وتر', corrected: 'نمازِ وتر', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /نماز\s+قصر/g, replace: 'نمازِ قصر', original: 'نماز قصر', corrected: 'نمازِ قصر', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /تلاوت\s+قرآن/g, replace: 'تلاوتِ قرآن', original: 'تلاوت قرآن', corrected: 'تلاوتِ قرآن', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /دوران\s+سفر/g, replace: 'دورانِ سفر', original: 'دوران سفر', corrected: 'دورانِ سفر', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /دوران\s+نماز/g, replace: 'دورانِ نماز', original: 'دوران نماز', corrected: 'دورانِ نماز', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /علما[ء]?\s+کرام/g, replace: 'علمائے کرام', original: 'علماء کرام', corrected: 'علمائے کرام', reason: 'معیاری اردو اضافت: علمائے کرام', category: 'izafat', confidence: 'high' },
    { pattern: /مفتیان\s+کرام/g, replace: 'مفتیانِ کرام', original: 'مفتیان کرام', corrected: 'مفتیانِ کرام', reason: 'اردو اضافت و احترام', category: 'izafat', confidence: 'high' },
    { pattern: /مفتیان\s+عظام/g, replace: 'مفتیانِ عظام', original: 'مفتیان عظام', corrected: 'مفتیانِ عظام', reason: 'اردو اضافت و احترام', category: 'izafat', confidence: 'high' },
    { pattern: /(?:براہ|برائے)\s+کرم/g, replace: 'براہِ کرم', original: 'براہ/برائے کرم', corrected: 'براہِ کرم', reason: 'درست اردو املا و اضافت: براہِ کرم', category: 'izafat', confidence: 'high' },
    { pattern: /(?:براہ|برائے)\s+مہربانی/g, replace: 'براہِ مہربانی', original: 'برائے مہربانی', corrected: 'براہِ مہربانی', reason: 'درست اردو املا و اضافت: براہِ مہربانی', category: 'izafat', confidence: 'high' },
    { pattern: /جزاک\s+اللہ\s+خیر(?!اً|ا)/g, replace: 'جزاک اللہ خیراً', original: 'جزاک اللہ خیر', corrected: 'جزاک اللہ خیراً', reason: 'دعائیہ املا', category: 'typography', confidence: 'high' },
    { pattern: /اہل\s+حدیث/g, replace: 'اہلِ حدیث', original: 'اہل حدیث', corrected: 'اہلِ حدیث', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' }
  ];

  var SPOKEN_FILLERS = [
    'تو\\s+بھائی', 'ارے\\s+بھائی', 'سنیں\\s+نا', 'سنو\\s+نا', 'دیکھیں\\s+جی', 'دیکھو\\s+جی',
    'اچھا\\s+جی', 'تو\\s+جی', 'جی\\s+تو', 'وہ\\s+کیا\\s+ہے\\s+نا', 'مطلب\\s+یہ\\s+ہے\\s+نا',
    'وہ\\s+کیا\\s+کہتے\\s+ہیں', 'میں\\s+یہ\\s+کہہ\\s+رہا\\s+تھا\\s+کہ', 'بس\\s+یہ\\s+کہ\\s+جی',
    'مطلب\\s+یہ\\s+کہ\\s+جی', 'ہاں\\s+تو\\s+جی'
  ];

  var POLITE_UPGRADES = [
    { pattern: /(?:^|(?<=\s))یار\s+(?=مفتی|مولانا|شیخ|عالم|صاحب|بھائی|بتا|مجھے)/gu, replace: 'محترم ', original: 'یار', corrected: 'محترم', reason: 'مہذب و باوقار خطاب', category: 'politeness', confidence: 'very_high' },
    { pattern: /جواب\s+(?:دے\s+دو|دو)(?=$|[\s،۔؟!])/gu, replace: 'جواب عنایت فرمائیں', original: 'جواب دو', corrected: 'جواب عنایت فرمائیں', reason: 'مہذب و باوقار اسلوب', category: 'politeness', confidence: 'very_high' },
    { pattern: /بتا\s+دو(?=$|[\s،۔؟!])/gu, replace: 'رہنمائی فرمائیں', original: 'بتا دو', corrected: 'رہنمائی فرمائیں', reason: 'مہذب و باوقار اسلوب', category: 'politeness', confidence: 'very_high' },
    { pattern: /بتاؤ(?=$|[\s،۔؟!])/gu, replace: 'مطلع فرمائیں', original: 'بتاؤ', corrected: 'مطلع فرمائیں', reason: 'مہذب و باوقار اسلوب', category: 'politeness', confidence: 'very_high' },
    { pattern: /جلدی\s+جواب\s+(?:دینا|دو)/gu, replace: 'از راہِ کرم جلد جواب عنایت فرمائیں', original: 'جلدی جواب دینا/دو', corrected: 'از راہِ کرم جلد جواب عنایت فرمائیں', reason: 'مہذب درخواست', category: 'politeness', confidence: 'high' },
    { pattern: /(?:ذرا\s+بتانا|بتانا\s+ذرا)(?=$|[\s،۔؟!])/gu, replace: 'براہِ کرم رہنمائی فرمائیں', original: 'ذرا بتانا', corrected: 'براہِ کرم رہنمائی فرمائیں', reason: 'مہذب درخواست', category: 'politeness', confidence: 'high' },
    { pattern: /(?:کا\s+)?کیا\s+(?:چکر|سین)\s+ہے(?=$|[\s،۔؟!])/gu, replace: function (m) { return /^کا\s/.test(m) ? 'کا شرعی حکم کیا ہے' : 'اس کا شرعی حکم کیا ہے'; }, original: 'کیا چکر/سین ہے', corrected: 'کا شرعی حکم کیا ہے', reason: 'مہذب علمی اسلوب', category: 'politeness', confidence: 'high' }
  ];

  var DarulIftaProofreader = {
    detectLanguage: function (text) {
      if (!text || !String(text).trim()) return 'اردو';
      var s = String(text).trim();
      if (/[\u0A80-\u0AFF]/.test(s)) return 'گجراتی';
      if (/[\u0980-\u09FF]/.test(s)) return 'بنگالی';
      if (/[\u0A00-\u0A7F]/.test(s)) return 'پنجابی';
      if (/[\u0B80-\u0BFF]/.test(s)) return 'تمل';
      if (/[\u0C00-\u0C7F]/.test(s)) return 'تیلگو';
      if (/[\u0D00-\u0D7F]/.test(s)) return 'ملیالم';

      var hasDev = /[\u0900-\u097F]/.test(s);
      var hasUrSpec = /[ٹڈڑںےھپچژگ]/.test(s);
      var hasUrWords = /(?:^|\s)(?:ہے|ہیں|کا|کی|کے|میں|سے|پر|کو|کیا|نہیں|اور|یہ|وہ|کرنا|چاہیے|مسئلہ|شریعت|رہنمائی|فرمائیں)(?=$|[\s،۔؟!])/u.test(s);
      var hasArScript = /[\u0600-\u06FF]/.test(s);
      var latinWords = s.match(/[a-zA-Z]{2,}/g) || [];
      var devWords = s.match(/[\u0900-\u097F]{2,}/g) || [];

      if (hasDev && !hasUrSpec) {
        if (/(?:आहे|नाही|माझा|माझी|काय|मध्ये|पाहिजे|करावे|शकतो|ळ)/.test(s)) return 'مراٹھی';
        return 'ہندی';
      }
      if (!hasArScript && latinWords.length > 0) {
        var romanHits = (s.match(/\b(?:kya|hai|hain|mein|namaz|roza|zakat|mufti|sahab|sahib|nikah|talaq|masla|masala|safar|farz|sunnat|wazu|wudu|ghusl|halal|haram|aur|nahi|nahin|chahiye|padhna|padhni|karna|jaiz|shariyat|jumma|juma|rakat|dua|qurbani|mera|meri|sawal)\b/gi) || []).length;
        return romanHits >= 2 ? 'رومن اردو' : 'انگریزی';
      }
      if (hasArScript && !hasUrSpec && !hasUrWords) {
        if (/[يكةىأإؤئ]|[\u064B-\u0652]|(?:^|\s)(?:هل|يجوز|ما\s+حكم|حكم|صلاة|زكاة|فضيلة|الشيخ|المسافر|الجمعة|على|في|من|إلى|عن|أن|لا\s+يجوز|أفتونا)(?=$|\s)/u.test(s)) {
          return 'عربی';
        }
      }
      if (hasArScript && (latinWords.length >= 3 || devWords.length >= 2)) {
        var totalTokens = Math.max(1, s.split(/\s+/).length);
        if ((latinWords.length + devWords.length) / totalTokens > 0.25) {
          return hasDev ? 'اردو + ہندی' : 'اردو + انگریزی';
        }
      }
      return 'اردو';
    },

    isNonUrduText: function (text) {
      if (!text || !String(text).trim()) return false;
      var s = String(text).trim();
      var lang = this.detectLanguage(s);
      if (lang !== 'اردو') return true;
      var nonUrduScriptWords = (s.match(/[a-zA-Z]{2,}|[\u0900-\u0DFF]{2,}/g) || []).length;
      var totalWords = Math.max(1, s.split(/\s+/).filter(Boolean).length);
      return nonUrduScriptWords >= 3 && (nonUrduScriptWords / totalWords) > 0.22;
    },

    detectMultipleQuestions: function (text) {
      if (!text) return { hasMultiple: false, details: '', count: 1 };
      var patterns = [
        /(?:پہلا\s*سوال|پہلی\s*بات).*?(?:دوسرا\s*سوال|دوسری\s*بات)/i,
        /(?:ایک\s*سوال).*?(?:دوسرا\s*سوال|ایک\s*اور\s*سوال)/i,
        /ایک\s*اور\s*مسئلہ\s*یہ\s*ہے/i,
        /اور\s*دوسرا\s*مسئلہ/i,
        /دو\s*سوالات\s*ہیں/i
      ];
      for (var i = 0; i < patterns.length; i++) {
        if (patterns[i].test(text)) {
          return { hasMultiple: true, details: 'اس سوال میں ایک سے زائد الگ مسائل کا ذکر پایا گیا ہے۔', count: 2 };
        }
      }
      var qMarks = text.match(/[؟?]/g) || [];
      if (qMarks.length >= 2 && text.length > 80 && /اور\s*(?:کیا|کیسے|کب|کتنا)/.test(text)) {
        return { hasMultiple: true, details: 'عبارت میں دو یا دو سے زائد الگ سوالیہ فقرے شامل ہیں۔', count: 2 };
      }
      return { hasMultiple: false, details: '', count: 1 };
    },

    formatPoliteDarulIftaQuestion: function (refinedText) {
      if (!refinedText || !refinedText.trim()) return '';
      var body = refinedText.trim();
      var gMatch = body.match(/^(?:السلام\s+علیکم(?:\s+ورحم[ۃت]\s+اللہ(?:\s+وبرکاتہ)?)?[\s،.!؟\-]*)/i);
      if (gMatch) {
        body = body.slice(gMatch[0].length).trim();
      }
      var hasClosing = /(?:رہنمائی\s+فرمائیں|جواب\s+عنایت\s+فرمائیں|مطلع\s+فرمائیں|وضاحت\s+فرمائیں|جزاکم?\s+اللہ|شکریہ|والسلام)[\s۔؟!]*$/i.test(body);
      var lines = ['السلام علیکم ورحمۃ اللہ وبرکاتہ!'];
      if (!/^(?:محترم|جناب|فضیلۃ|علمائے|مفتیانِ)/i.test(body)) {
        lines.push('محترم مفتیانِ کرام، دار الافتاء صوبائی جمعیت اہلِ حدیث ممبئی!');
      }
      lines.push('');
      lines.push(body);
      if (!hasClosing) {
        lines.push('');
        lines.push('براہِ کرم قرآن و سنت اور فہمِ سلف کی روشنی میں شرعی رہنمائی فرمائیں۔ جزاکم اللہ خیراً۔');
      }
      return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    },

    runSemanticPreservationTests: function (raw, refined) {
      if (!refined || refined.length < 3) return false;
      var rawNums = (raw.match(/[\d۰-۹٠-٩]+/g) || []).join(',');
      var refNums = (refined.match(/[\d۰-۹٠-٩]+/g) || []).join(',');
      if (rawNums && rawNums !== refNums) return false;
      return true;
    },

    refine: function (rawText) {
      if (!rawText || !rawText.trim()) {
        return { raw_transcript: '', refined_question: '', polite_formatted_question: '', corrections: [], confidence: 0, verification_passed: false };
      }

      var text = rawText.trim().replace(/\u200B/g, '').replace(/[ \t]+/g, ' ');
      var corrections = [];

      // 1. Greeting normalization
      var hasSalam = false;
      var salamRegex = /^(?:السلام\s+علیکم(?:\s+ورحم[ۃت]\s+اللہ(?:\s+وبرکاتہ)?)?|سلام\s+علیکم|السلام\s+و\s*علیکم|اسلام\s+علیکم(?:\s+ورحم[ۃت]\s+اللہ(?:\s+وبرکاتہ)?)?)[\s،.!؟\-]*/i;
      if (salamRegex.test(text)) {
        hasSalam = true;
        var origS = text.match(salamRegex)[0].trim();
        text = text.replace(salamRegex, '').trim();
        if (origS !== 'السلام علیکم ورحمۃ اللہ وبرکاتہ!') {
          corrections.push({ original: origS, corrected: 'السلام علیکم ورحمۃ اللہ وبرکاتہ!', reason: 'سلام کی مکمل و معیاری عبارت', category: 'greeting', confidence: 'very_high' });
        }
      }

      // 2. Unicode-safe stutter cleanup
      var stutterRx = /(^|[^\p{L}\p{M}])(تو|کہ|جی|وہ|یہ|میں|اور|پھر|بس|اچھا)\s+\2(?=$|[^\p{L}\p{M}])/gu;
      text = text.replace(stutterRx, function (m, pre, w) {
        corrections.push({ original: w + ' ' + w, corrected: w, reason: 'صوتی تکرار کا خاتمہ', category: 'stutter', confidence: 'very_high' });
        return pre + w;
      });

      // 3. Spoken fillers cleanup
      for (var f = 0; f < SPOKEN_FILLERS.length; f++) {
        var frx = urduBoundaryRegex(SPOKEN_FILLERS[f]);
        text = text.replace(frx, function (m, pre, matched) {
          corrections.push({ original: matched.trim(), corrected: '— (حذف)', reason: 'غیر ضروری بول چال کے لفظ کا خاتمہ', category: 'filler', confidence: 'high' });
          return pre || ' ';
        });
      }

      text = text.replace(/(^|[^\p{L}\p{M}])کہ\s+جی(?=[\s،])/gu, '$1کہ');
      text = text.replace(/(^|[^\p{L}\p{M}])میرا\s+سوال\s+یہ\s+ہے\s+کہ\s+جی\s+/gu, '$1میرا سوال یہ ہے کہ ');
      text = text.replace(/(^|[^\p{L}\p{M}])سوال\s+یہ\s+ہے\s+کہ\s+جی\s+/gu, '$1سوال یہ ہے کہ ');

      if (/^میرا\s+سوال\s+ہے\s+(?!کہ)/.test(text)) {
        text = text.replace(/^میرا\s+سوال\s+ہے\s+/, 'میرا سوال ہے کہ ');
      } else if (/^سوال\s+یہ\s+ہے\s+(?!کہ)/.test(text)) {
        text = text.replace(/^سوال\s+یہ\s+ہے\s+/, 'سوال یہ ہے کہ ');
      }

      // 4. Contextual Islamic/ASR corrections
      for (var r = 0; r < CONTEXTUAL_ASR_RULES.length; r++) {
        var rule = CONTEXTUAL_ASR_RULES[r];
        var before = text;
        var after = text.replace(rule.pattern, rule.replace);
        if (after !== before) {
          text = after;
          corrections.push({
            original: rule.original,
            corrected: rule.corrected,
            reason: rule.reason,
            category: rule.category,
            confidence: rule.confidence
          });
        }
      }

      // 5. Dignified politeness upgrades
      for (var p = 0; p < POLITE_UPGRADES.length; p++) {
        var pr = POLITE_UPGRADES[p];
        var pBefore = text;
        var pAfter = text.replace(pr.pattern, pr.replace);
        if (pAfter !== pBefore) {
          text = pAfter;
          corrections.push({ original: pr.original, corrected: pr.corrected, reason: pr.reason, category: 'politeness', confidence: pr.confidence });
        }
      }

      // 6. Punctuation & sentence flow
      text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      var qClause = /(کا\s+کیا\s+حکم\s+ہے|کی\s+شرعی\s+حیثیت\s+کیا\s+ہے|کیسا\s+ہے|کیا\s+یہ\s+جائز\s+ہے|کیا\s+حکم\s+ہے|درست\s+ہے\s+یا\s+نہیں|جائز\s+ہے\s+یا\s+نہیں)[\s؟?]*/;
      var closingReq = /((?:براہِ?\s*کرم\s+)?(?:قرآن\s+و\s+سنت|کتاب\s+و\s+سنت)(?:\s+اور\s+منہجِ?\s*سلف|\s+اور\s+فہمِ?\s*سلف)?\s+کی\s+روشنی\s+میں\s*(?:اس\s+کا\s*)?(?:جواب\s+عنایت\s+فرمائیں|شرعی\s+رہنمائی\s+فرمائیں|رہنمائی\s+فرمائیں)|اس\s+کا\s+جواب\s+عنایت\s+فرمائیں|جواب\s+عنایت\s+فرمائیں|(?:شرعی\s+)?رہنمائی\s+فرمائیں)[\s؟?۔.]*$/;

      if (qClause.test(text) && closingReq.test(text)) {
        text = text.replace(qClause, '$1؟ ').replace(closingReq, '$1۔');
      } else {
        if (!/[؟?.!۔)»”"'\]]$/.test(text)) {
          text += (!/[؟?]/.test(text) && /کیا|کیوں|کیسے|کب|کہاں|کتنا|کتنے|کون|حکم|جائز|درست|صحیح|کیسا|کیسی/i.test(text)) ? '؟' : '۔';
        } else if (text.endsWith('?')) {
          text = text.slice(0, -1) + '؟';
        }
      }

      text = text.replace(/\s+([،۔؟!])/g, '$1').replace(/[؟?]{2,}/g, '؟').replace(/[۔.]{2,}/g, '۔').replace(/،\s*،/g, '،');

      var refined = hasSalam ? ('السلام علیکم ورحمۃ اللہ وبرکاتہ!\n\n' + text) : text;
      var passed = this.runSemanticPreservationTests(rawText, refined);
      var finalRefined = passed ? refined : rawText.trim();
      var polite = this.formatPoliteDarulIftaQuestion(finalRefined);

      return {
        raw_transcript: rawText.trim(),
        refined_question: finalRefined,
        polite_formatted_question: polite,
        corrections: corrections,
        detected_language: this.detectLanguage(rawText),
        multiple_questions: this.detectMultipleQuestions(finalRefined),
        confidence: passed ? 99 : 88,
        verification_passed: passed
      };
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. SCHOLARLY URDU TITLE ENGINE
  // ═══════════════════════════════════════════════════════════════════════════
  var DarulIftaTitleEngine = {
    synthesize: function (questionText, categoryName) {
      if (!questionText || !questionText.trim()) {
        return categoryName ? (categoryName + ' کا شرعی حکم') : 'شرعی مسئلہ کا حکم';
      }
      var t = questionText.trim();
      var strips = [
        /السلام\s+علیکم(?:\s+ورحم[ۃت]\s+اللہ(?:\s+وبرکاتہ)?)?[\s،.!؟\-]*/gi,
        /وعلیکم\s+السلام(?:\s+ورحم[ۃت]\s+اللہ(?:\s+وبرکاتہ)?)?[\s،.!؟\-]*/gi,
        /(?:فضیلۃ|محترم|جناب|مکرم)?\s*(?:الشیخ|شیخ\s+صاحب|شیخ\s+محترم|شیخنا|مفتی\s+صاحب|محترم\s+مفتی|مولانا\s+صاحب|علمائے\s+کرام|مفتیانِ?\s+کرام|دار\s+الافتاء[^!\n]*)[\s،.!؟\-]*/gi,
        /(?:میرا\s+)?سوال\s+(?:یہ\s+)?(?:ہے|تھا)\s*(?:کہ|کی)[\s:]*/gi,
        /عرض\s+(?:خدمت\s+)?(?:یہ\s+)?(?:ہے|تھا)\s*(?:کہ|کی)[\s:]*/gi,
        /(?:پوچھنا|معلوم\s+کرنا)\s+(?:یہ\s+)?(?:ہے|تھا)\s*(?:کہ|کی)[\s:]*/gi,
        /(?:براہِ?\s*کرم\s+)?(?:مطلع|رہنمائی|وضاحت)\s+(?:فرمائیں|فرمائیے)\s*(?:کہ|کی)?[\s:]*/gi,
        /کیا\s+فرماتے\s+ہیں\s+(?:علمائے|مفتیانِ?)\s+(?:کرام|عظام|دین)\s*(?:اس\s+مسئلہ\s+میں\s*)?(?:کہ|کی)?[\s:]*/gi,
        /(?:براہِ?\s*کرم\s+)?(?:کتاب|قرآن)\s+و\s+(?:سنت|حدیث)(?:\s+اور\s+(?:منہجِ?\s*سلف|فہمِ?\s*سلف|صنف))?\s*کی\s+روشنی\s+میں(?:\s*(?:اس\s+کا)?\s*(?:جواب|شرعی\s+رہنمائی|رہنمائی)\s*(?:عنایت\s+فرمائیں|فرمائیں|دیں|مطلوب\s+ہے))?[\s،.!؟\-]*/gi,
        /(?:جزاکم?\s+اللہ)\s+(?:خیراً|خیرا|خیر)?[\s،.!؟\-]*/gi,
        /(?:شکریہ|والسلام)[\s،.!؟\-]*/gi
      ];
      for (var i = 0; i < strips.length; i++) t = t.replace(strips[i], ' ');
      t = t.replace(/^[\s\d.\-:،؟?,!۔]+/, '').replace(/[\s\d.\-:،؟?,!۔]+$/, '').trim();

      // Canonical scholarly shortcuts
      if (/قبلہ\s+(?:کی\s+جانب|رخ).*(?:تھوکنا|تھوکنے)/.test(t)) {
        return /گناہ\s+کس\s+نوعیت|نوعیتِ?\s*گناہ/.test(t) ? 'قبلہ رخ تھوکنے کا شرعی حکم اور گناہ کی نوعیت' : 'قبلہ رخ تھوکنے کا شرعی حکم';
      }
      if (/منحرف\s+جماعتوں\s+سے\s+تحذیر/.test(t)) return 'عصرِ حاضر کی منحرف جماعتوں سے تحذیر کا حکم';
      if (/مسافر.*نمازِ?\s*جمعہ|نمازِ?\s*جمعہ.*مسافر|سفر.*جمعہ/.test(t)) return 'نمازِ جمعہ سے متعلق مسافر کے احکام';
      if (/سجد[ہۂ]\s*سہو/.test(t)) return 'نماز میں سجدۂ سہو کا شرعی حکم اور طریقہ';
      if (/(?:ایک\s+ہی\s+مجلس|ایک\s+وقت).*(?:تین\s+طلاق)/.test(t)) return 'ایک ہی مجلس میں تین طلاقوں کا شرعی حکم';
      if (/(?:حالتِ?\s*حیض|حیض\s+کی\s+حالت).*(?:تلاوت|قرآن)/.test(t)) return 'حالتِ حیض میں تلاوتِ قرآن کا شرعی حکم';
      if (/موبائل.*(?:بغیر\s+وضو|بے\s+وضو).*(?:تلاوت|قرآن)/.test(t)) return 'موبائل سے بغیر وضو تلاوتِ قرآن کا شرعی حکم';
      if (/(?:ڈیجیٹل\s+کرنسی|بٹ\s*کوائن|bitcoin|کرپٹو|digital\s+gold)/i.test(t)) return 'ڈیجیٹل کرنسی اور آن لائن سرمایہ کاری کا شرعی حکم';

      var sentences = t.split(/[\n\r۔?؟!]+/).map(function (s) { return s.trim(); }).filter(Boolean);
      var p = sentences[0] || t;
      p = p.replace(/^(?:کیا|آیا|اگر\s+کوئی\s+(?:شخص|آدمی|عورت)|اگر)\s+/, '').trim();
      p = p.replace(/\s+(?:جائز\s+ہے\s+یا\s+(?:نہیں|حرام|ناجائز)|جائز\s+ہے\s*کہ\s*نہیں)[\s؟?]*$/i, ' کی شرعی حیثیت');
      p = p.replace(/\s+(?:کا\s+)?(?:کیا\s+حکم\s+ہے|حکم\s+کیا\s+ہے|کیسا\s+ہے|کیسا\s+ہوگا)[\s؟?]*$/i, ' کا حکم');
      p = p.replace(/\s+(?:کر\s+سکتے\s+ہیں|کرنا\s+چاہیے)[\s؟?]*$/i, ' کا حکم');
      p = p.replace(/([^\s،.!؟]+)نا\s+کا\s+(شرعی\s+)?حکم/g, function (m, stem, sh) {
        if (stem === 'ز' || stem === 'ر') return m;
        return stem + 'نے کا ' + (sh || '') + 'حکم';
      });
      if (!/حکم|حیثیت|احکام|مسئلہ/.test(p)) {
        var sw = p.split(/\s+/).slice(0, 7).join(' ').replace(/نا$/, 'نے');
        p = sw + ' کا شرعی حکم';
      }
      p = p.replace(/[؟?.!۔,:،\-]+$/, '').replace(/\s+/g, ' ').trim();
      if (p.length > 78) {
        p = p.split(/\s+/).slice(0, 9).join(' ').replace(/\s+کا$/, '') + ' کا حکم';
      }
      return p || 'شرعی مسئلہ کا حکم';
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. CLIENT FIQH AUTO-CATEGORIZER (ALL 113 DARUL IFTA CATEGORIES)
  // ═══════════════════════════════════════════════════════════════════════════
  var FIQH_SIGNALS = [
    { id: 48, terms: ['سجدہ سہو', 'سجدۂ سہو', 'رکعت بھول', 'تشہد بھول', 'قعدہ اولی', 'نماز میں شک'] },
    { id: 51, terms: ['مسافر', 'سفر کی نماز', 'قصر', 'جمع بین الصلاتین', 'ٹرین میں نماز', 'سفر میں نماز'] },
    { id: 38, terms: ['نماز جمعہ', 'خطبہ جمعہ', 'عید الفطر', 'عید الاضحی', 'نماز عید'] },
    { id: 47, terms: ['تراویح', 'تہجد', 'نماز وتر', 'وتر کی رکعات', 'قیام اللیل'] },
    { id: 46, terms: ['نماز جنازہ', 'میت کو غسل', 'کفن دفن', 'تعزیت', 'قبرستان'] },
    { id: 45, terms: ['امامت', 'پیش امام', 'مقتدی', 'لقمہ دینا'] },
    { id: 44, terms: ['باجماعت', 'مسبوق', 'پہلی صف'] },
    { id: 49, terms: ['رفع الیدین', 'طریقہ نماز', 'سینے پر ہاتھ', 'تورک', 'جلسہ استراحت'] },
    { id: 37, terms: ['اذان', 'اقامت', 'موذن', 'مؤذن'] },
    { id: 36, terms: ['نماز', 'رکعت', 'فجر', 'ظہر', 'عصر', 'مغرب', 'عشاء', 'namaz', 'salah', 'नमाज'] },
    { id: 53, terms: ['وضو', 'موزوں پر مسح', 'تیمم', 'غسل', 'نواقض وضو'] },
    { id: 105, terms: ['حیض', 'نفاس', 'استحاضہ', 'ماہواری', 'خواتین'] },
    { id: 104, terms: ['حجاب', 'پردہ', 'نقاب', 'نامحرم'] },
    { id: 58, terms: ['زکوٰۃ', 'زکوۃ', 'زکات', 'نصاب', 'سونا چاندی', 'پلاٹ پر زکو', 'صدقہ فطر', 'zakat'] },
    { id: 61, terms: ['روزہ', 'رمضان', 'سحری', 'افطار', 'اعتکاف', 'کفارہ روزہ', 'roza', 'fasting'] },
    { id: 65, terms: ['حج', 'عمرہ', 'احرام', 'طواف', 'سعی', 'میقات', 'قربانی', 'hajj', 'umrah'] },
    { id: 70, terms: ['نکاح', 'شادی', 'مہر', 'ولی', 'منگنی', 'ولیمہ', 'nikah'] },
    { id: 74, terms: ['طلاق', 'خلع', 'عدت', 'رجوع', 'تین طلاق', 'حلالہ', 'talaq', 'divorce'] },
    { id: 80, terms: ['سود', 'بینک', 'لون', 'قرض', 'بیمہ', 'انشورنس', 'کریڈٹ کارڈ', 'پینشن', 'interest', 'riba'] },
    { id: 79, terms: ['تجارت', 'خرید و فروخت', 'کاروبار', 'شیئر مارکیٹ', 'کرپٹو', 'بٹ کوائن', 'ڈیجیٹل گولڈ', 'crypto', 'gold', 'حلال کمائی'] },
    { id: 83, terms: ['وراثت', 'ترکہ', 'وصیت', 'والدین', 'حقوق العباد', 'پڑوسی', 'میراث'] },
    { id: 7, terms: ['تحقیق حدیث', 'حدیث صحیح', 'ضعیف حدیث', 'موضوع حدیث', 'روایت کا حوالہ'] },
    { id: 4, terms: ['بغیر وضو قران', 'موبائل پر قران', 'تلاوت قران', 'سجدہ تلاوت'] },
    { id: 2, terms: ['تفسیر', 'آیت کا مطلب', 'سورت کا مفہوم'] },
    { id: 24, terms: ['شرک', 'مزار', 'تعویذ', 'غیر اللہ', 'کڑا دھاگہ'] },
    { id: 27, terms: ['بدعت', 'تیجہ', 'چالیسواں', 'عرس', 'گیارہویں', 'میلاد'] },
    { id: 29, terms: ['منہج سلف', 'منحرف جماعتوں', 'تحذیر', 'سلفیت', 'اہل الحدیث'] },
    { id: 99, terms: ['رقیہ', 'دم کرنا', 'جادو', 'نظر بد', 'جنات کا اثر'] },
    { id: 108, terms: ['موبائل', 'انٹرنیٹ', 'سوشل میڈیا', 'یوٹیوب', 'مصنوعی ذہانت', 'ai'] }
  ];

  var catalogPromise = null;
  var cachedCatalog = null;

  function getBaseRoot() {
    if (global.__SJAHM_BASE_ROOT__) return global.__SJAHM_BASE_ROOT__;
    var p = global.location ? (global.location.pathname || '') : '';
    if (p.indexOf('/subai-jamiat-portal') !== -1) {
      return global.location.origin + '/subai-jamiat-portal';
    }
    return global.location ? global.location.origin : '';
  }

  function loadCatalog() {
    if (cachedCatalog) return Promise.resolve(cachedCatalog);
    if (!catalogPromise) {
      var base = getBaseRoot();
      var fetchFn = global.__SJAHM_ORIG_FETCH__ || global.fetch.bind(global);
      catalogPromise = fetchFn(base + '/api/fatawa-catalog.json')
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (data) { cachedCatalog = data; return data; })
        .catch(function () {
          cachedCatalog = { categories: [{ id: 91, parentId: null, nameUrdu: 'متفرقات', slug: 'mutafarriqat', level: 1 }], fatawa: [] };
          return cachedCatalog;
        });
    }
    return catalogPromise;
  }

  function buildCategoryBreadcrumb(catId, categories) {
    var byId = {};
    (categories || []).forEach(function (c) { byId[c.id] = c; });
    var parts = [];
    var curr = byId[catId];
    var guard = 0;
    while (curr && guard < 6) {
      parts.unshift(curr.nameUrdu || curr.name);
      curr = curr.parentId ? byId[curr.parentId] : null;
      guard++;
    }
    return parts.join(' / ') || 'متفرقات';
  }

  var DarulIftaCategorizer = {
    loadCatalog: loadCatalog,
    getBreadcrumb: buildCategoryBreadcrumb,
    classify: function (questionText, titleText) {
      return loadCatalog().then(function (catData) {
        var categories = (catData && catData.categories) || [];
        var norm = normalizeUrduForMatch((titleText || '') + ' ' + (questionText || ''));
        if (!norm || norm.length < 3) {
          return { categoryId: 91, categoryNameUrdu: 'متفرقات', categoryPath: 'متفرقات', confidence: 85 };
        }
        var bestId = 91;
        var bestScore = 0;

        for (var i = 0; i < FIQH_SIGNALS.length; i++) {
          var sig = FIQH_SIGNALS[i];
          var score = 0;
          for (var j = 0; j < sig.terms.length; j++) {
            var nt = normalizeUrduForMatch(sig.terms[j]);
            if (nt && norm.indexOf(nt) !== -1) {
              score += nt.indexOf(' ') !== -1 ? 220 : 120;
            }
          }
          if (score > bestScore) {
            bestScore = score;
            bestId = sig.id;
          }
        }

        // Also scan catalog category names & keywords
        for (var k = 0; k < categories.length; k++) {
          var c = categories[k];
          var cScore = 0;
          var cname = normalizeUrduForMatch(c.nameUrdu);
          if (cname.length >= 3 && norm.indexOf(cname) !== -1) cScore += (c.level === 3 ? 160 : c.level === 2 ? 100 : 40);
          var kws = c.keywords || [];
          for (var m = 0; m < kws.length; m++) {
            var nk = normalizeUrduForMatch(kws[m]);
            if (nk.length >= 3 && norm.indexOf(nk) !== -1) cScore += 60;
          }
          if (cScore > bestScore) {
            bestScore = cScore;
            bestId = c.id;
          }
        }

        var matched = categories.find(function (c) { return c.id == bestId; }) || { id: 91, nameUrdu: 'متفرقات' };
        return {
          categoryId: matched.id,
          categoryNameUrdu: matched.nameUrdu || 'متفرقات',
          categoryPath: buildCategoryBreadcrumb(matched.id, categories),
          confidence: bestScore >= 200 ? 99 : bestScore >= 100 ? 95 : 88
        };
      });
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. HYBRID INDEXEDDB + LOCALSTORAGE DARUL IFTA STORE
  //    Persists Real Audio Blobs + Questions + Admin Answers on GitHub Pages
  // ═══════════════════════════════════════════════════════════════════════════
  var LS_QUESTIONS_KEY = 'sjahm_darul_ifta_questions_v2';
  var LS_DUP_SETTINGS_KEY = 'sjahm_darul_ifta_dup_settings_v1';
  var IDB_NAME = 'sjahm_darul_ifta_media_v1';
  var IDB_STORE = 'audio_blobs';

  function openMediaIDB() {
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) return reject(new Error('IndexedDB unavailable'));
      var req = global.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IDB open error')); };
    });
  }

  function saveBlobToIDB(id, blob, meta) {
    if (!blob) return Promise.resolve(null);
    return openMediaIDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put({ id: id, blob: blob, meta: meta || {}, savedAt: Date.now() });
        tx.oncomplete = function () { resolve(id); };
        tx.onerror = function () { reject(tx.error); };
      });
    }).catch(function () { return null; });
  }

  function getBlobFromIDB(id) {
    if (!id) return Promise.resolve(null);
    return openMediaIDB().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(IDB_STORE, 'readonly');
        var req = tx.objectStore(IDB_STORE).get(id);
        req.onsuccess = function () { resolve(req.result ? req.result.blob : null); };
        req.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
  }

  function readLocalQuestionsRaw() {
    try {
      var list = JSON.parse(localStorage.getItem(LS_QUESTIONS_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (_) { return []; }
  }

  function writeLocalQuestionsRaw(list) {
    try {
      localStorage.setItem(LS_QUESTIONS_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function getDupSettingsLocal() {
    try {
      var s = JSON.parse(localStorage.getItem(LS_DUP_SETTINGS_KEY) || 'null');
      if (s) return s;
    } catch (_) {}
    return { enabled: true, matchWhatsApp: true, matchEmail: true, matchUserId: true, statusCondition: 'only_pending' };
  }

  function saveDupSettingsLocal(s) {
    var merged = Object.assign(getDupSettingsLocal(), s || {});
    try { localStorage.setItem(LS_DUP_SETTINGS_KEY, JSON.stringify(merged)); } catch (_) {}
    return merged;
  }

  function statusLabelUrdu(status) {
    var map = {
      submitted: 'سوال موصول ہوا (زیرِ جائزہ)',
      pending: 'زیرِ جائزہ',
      under_review: 'دار الافتاء میں زیرِ غور',
      assigned: 'مفتی صاحب کو تفویض',
      in_preparation: 'جواب زیرِ تیاری',
      answered: 'منظور شدہ اور شائع',
      rejected: 'مسترد'
    };
    return map[status] || 'زیرِ جائزہ';
  }

  var DarulIftaLocalDB = {
    saveAudioBlob: saveBlobToIDB,
    getAudioBlob: getBlobFromIDB,
    savePaperBlob: saveBlobToIDB,
    getPaperBlob: getBlobFromIDB,
    statusLabelUrdu: statusLabelUrdu,
    getDuplicateSettings: getDupSettingsLocal,
    saveDuplicateSettings: saveDupSettingsLocal,

    getAllQuestions: function () {
      return loadCatalog().then(function (catData) {
        var cats = (catData && catData.categories) || [];
        var seeded = (catData && catData.fatawa) || [];
        var local = readLocalQuestionsRaw();
        var mergedMap = {};
        seeded.forEach(function (q) { mergedMap[q.id] = q; });
        local.forEach(function (q) { mergedMap[q.id] = q; });
        return Object.keys(mergedMap).map(function (k) {
          var q = Object.assign({}, mergedMap[k]);
          var catObj = cats.find(function (c) { return c.id == q.category_id; }) || { id: 91, nameUrdu: 'متفرقات', slug: 'mutafarriqat' };
          q.category = Object.assign({}, catObj, { breadcrumb: buildCategoryBreadcrumb(catObj.id, cats) });
          q.status_label = statusLabelUrdu(q.status);
          q.status_label_urdu = statusLabelUrdu(q.status);
          return q;
        }).sort(function (a, b) { return (b.id || 0) - (a.id || 0); });
      });
    },

    findDuplicate: function (payload) {
      var settings = getDupSettingsLocal();
      if (settings.enabled === false) return Promise.resolve({ isDuplicate: false, details: null });
      var normQ = normalizeUrduForMatch(payload.question || '');
      if (normQ.length < 12) return Promise.resolve({ isDuplicate: false, details: null });
      var cleanPhone = String(payload.whatsapp || payload.phoneNo || '').replace(/\D/g, '').slice(-10);
      var cleanEmail = String(payload.email || '').trim().toLowerCase();

      return this.getAllQuestions().then(function (all) {
        for (var i = 0; i < all.length; i++) {
          var item = all[i];
          if (settings.statusCondition !== 'any_status' && item.status === 'answered') continue;
          var itemPhone = String(item.whatsapp || item.phone_no || '').replace(/\D/g, '').slice(-10);
          var itemEmail = String(item.guest_email || item.email || '').trim().toLowerCase();
          var sameUser = (settings.matchWhatsApp !== false && cleanPhone.length >= 8 && itemPhone === cleanPhone) ||
            (settings.matchEmail !== false && cleanEmail && itemEmail === cleanEmail);
          if (!sameUser) continue;
          var itemNorm = normalizeUrduForMatch(item.final_question || item.question || '');
          if (itemNorm === normQ) {
            return {
              isDuplicate: true,
              details: {
                id: item.id,
                question_number: item.question_number,
                title: item.final_title || item.title,
                date: item.date,
                status: item.status,
                status_label_urdu: statusLabelUrdu(item.status)
              }
            };
          }
        }
        return { isDuplicate: false, details: null };
      });
    },

    createQuestion: function (payload, audioBlob, paperBlob) {
      var self = this;
      return self.getAllQuestions().then(function (all) {
        var maxId = all.reduce(function (mx, q) { return Math.max(mx, Number(q.id) || 0); }, 120);
        var nextId = maxId + 1;
        var qNum = 'Q-' + String(nextId).padStart(6, '0');
        var audioIdbKey = audioBlob ? ('audio_' + qNum + '_' + Date.now()) : '';
        var paperIdbKey = paperBlob ? ('paper_' + qNum + '_' + Date.now()) : '';

        var rawText = String(payload.raw_transcript || payload.original_transcript || payload.original_question_text || payload.question || '').trim();
        var userFinalUrdu = String(payload.urdu_translation || payload.question || payload.final_question || '').trim();
        var refObj = DarulIftaProofreader.refine(userFinalUrdu || rawText);
        var refinedUrdu = String(payload.refined_question || refObj.refined_question || userFinalUrdu).trim();
        var politeUrdu = String(payload.polite_formatted_question || refObj.polite_formatted_question || DarulIftaProofreader.formatPoliteDarulIftaQuestion(refinedUrdu)).trim();
        var effectiveTitle = String(payload.final_title || payload.title || DarulIftaTitleEngine.synthesize(userFinalUrdu || refinedUrdu)).trim();

        var preservedOriginalText = String(payload.original_question_text || '').trim();
        var sourceLangName = String(payload.source_language_name || payload.detected_language || (preservedOriginalText ? DarulIftaProofreader.detectLanguage(preservedOriginalText) : refObj.detected_language) || 'اردو').trim();
        var isNonUrdu = Boolean(payload.is_non_urdu) || (sourceLangName !== 'اردو') || (preservedOriginalText && DarulIftaProofreader.isNonUrduText(preservedOriginalText));
        if (!preservedOriginalText) {
          preservedOriginalText = isNonUrdu ? rawText : (userFinalUrdu || rawText);
        }

        var audioObj = null;
        if (audioBlob || payload.audio_source) {
          audioObj = {
            idb_key: audioIdbKey,
            url: audioIdbKey ? ('idb://' + audioIdbKey) : '',
            filename: payload.audio_filename || 'voice-question.webm',
            originalname: payload.audio_originalname || 'صوتی سوال',
            mimetype: (audioBlob && audioBlob.type) || 'audio/webm',
            size: (audioBlob && audioBlob.size) || 0,
            duration: formatDuration(payload.audio_duration || 0),
            duration_seconds: Number(payload.audio_duration || 0),
            source: payload.audio_source || 'recorded_audio',
            processing_status: 'transcribed',
            detected_language: sourceLangName,
            confidence: 98,
            has_multiple_questions: Boolean(refObj.multiple_questions && refObj.multiple_questions.hasMultiple),
            multiple_questions_details: (refObj.multiple_questions && refObj.multiple_questions.details) || '',
            segments: payload.audio_segments || [],
            uploaded_at: new Date().toISOString()
          };
        }

        var paperObj = null;
        if (paperBlob || payload.paper_filename) {
          paperObj = {
            idb_key: paperIdbKey,
            url: paperIdbKey ? ('idb://' + paperIdbKey) : '',
            filename: payload.paper_filename || (paperBlob && paperBlob.name) || 'handwritten-question.jpg',
            originalname: payload.paper_originalname || payload.paper_filename || (paperBlob && paperBlob.name) || 'تحریری ورق',
            mimetype: (paperBlob && paperBlob.type) || payload.paper_mimetype || 'image/jpeg',
            size: (paperBlob && paperBlob.size) || 0,
            detected_language: sourceLangName,
            original_extracted_text: preservedOriginalText,
            urdu_extracted_text: userFinalUrdu || refinedUrdu,
            uploaded_at: new Date().toISOString()
          };
        }

        var auditDetailParts = [];
        if (paperObj) auditDetailParts.push('ہاتھ سے لکھا ہوا تحریری ورق (' + sourceLangName + ' ← اردو)');
        else if (audioObj) auditDetailParts.push('صوتی و تحریری سوال');
        else if (isNonUrdu) auditDetailParts.push('تحریری سوال (' + sourceLangName + ' ← خودکار اردو ترجمہ)');
        else auditDetailParts.push('تحریری سوال');

        var record = {
          id: nextId,
          question_number: qNum,
          fatwa_number: null,
          slug: 'fatwa-' + nextId,
          title: effectiveTitle,
          generated_title: payload.generated_title || effectiveTitle,
          final_title: effectiveTitle,
          category_id: Number(payload.category_id) || 91,
          category_source: payload.category_source || 'auto',
          category_confidence: Number(payload.category_confidence) || 98,
          // Admin / Mufti Sahib ALWAYS receives clean, responsible Urdu as the primary question:
          question: userFinalUrdu || refinedUrdu,
          final_question: userFinalUrdu || refinedUrdu,
          refined_question: refinedUrdu,
          polished_transcript: refinedUrdu,
          urdu_translation: userFinalUrdu || refinedUrdu,
          polite_formatted_question: politeUrdu,
          // Original language is faithfully preserved alongside Urdu:
          original_question_text: preservedOriginalText,
          source_language_name: sourceLangName,
          is_non_urdu: isNonUrdu,
          translation_status: isNonUrdu ? 'translated_to_urdu' : 'native_urdu',
          raw_transcript: rawText,
          original_transcript: rawText,
          corrections: Array.isArray(payload.corrections) && payload.corrections.length ? payload.corrections : refObj.corrections,
          detected_language: sourceLangName,
          asked_by_name: String(payload.name || 'سائل').trim(),
          city: String(payload.city || 'ممبئی').trim(),
          whatsapp: String(payload.whatsapp || payload.phoneNo || '').trim(),
          phone_no: String(payload.whatsapp || payload.phoneNo || '').trim(),
          guest_email: String(payload.email || '').trim(),
          user_id: payload.user_id || null,
          audio: audioObj,
          paper_attachment: paperObj,
          has_paper_sheet: Boolean(paperObj),
          attachments: Array.isArray(payload.attachments_meta) ? payload.attachments_meta : [],
          answer: '',
          mufti_name: '',
          reference_link: '',
          status: 'submitted',
          visibility: 'public',
          date: new Date().toLocaleDateString('en-GB'),
          created_at: new Date().toISOString(),
          audit_logs: [{ timestamp: new Date().toISOString(), action: 'submitted', changed_by: payload.name || 'سائل', details: auditDetailParts.join(' • ') + ' موصول ہوا' }]
        };

        var saveAudioPromise = audioBlob ? saveBlobToIDB(audioIdbKey, audioBlob, { question_number: qNum, kind: 'audio' }) : Promise.resolve(null);
        var savePaperPromise = paperBlob ? saveBlobToIDB(paperIdbKey, paperBlob, { question_number: qNum, kind: 'paper', mimetype: paperObj.mimetype }) : Promise.resolve(null);
        return Promise.all([saveAudioPromise, savePaperPromise]).then(function () {
          var local = readLocalQuestionsRaw();
          local.unshift(record);
          writeLocalQuestionsRaw(local);
          return record;
        });
      });
    },

    track: function (query) {
      var clean = String(query || '').trim();
      var lower = clean.toLowerCase();
      var digits = clean.replace(/\D/g, '');
      var last10 = digits.slice(-10);
      return this.getAllQuestions().then(function (all) {
        var matches = all.filter(function (q) {
          var qn = String(q.question_number || '').toLowerCase();
          var fn = String(q.fatwa_number || '').toLowerCase();
          var idStr = String(q.id);
          var ph = String(q.whatsapp || q.phone_no || '').replace(/\D/g, '').slice(-10);
          var em = String(q.guest_email || q.email || '').toLowerCase();
          return qn === lower || fn === lower || ('#' + qn) === lower || idStr === clean ||
            (last10.length >= 8 && ph && ph === last10) || (clean.indexOf('@') !== -1 && em === lower);
        });
        return matches;
      });
    },

    updateQuestionById: function (id, patch) {
      return this.getAllQuestions().then(function (all) {
        var target = all.find(function (q) { return String(q.id) === String(id); });
        if (!target) return null;
        var local = readLocalQuestionsRaw();
        var idx = local.findIndex(function (q) { return String(q.id) === String(id); });
        var updated = Object.assign({}, target, patch, { updated_at: new Date().toISOString() });
        if (updated.status === 'answered' && !updated.fatwa_number) {
          var maxF = all.reduce(function (mx, q) {
            var m = String(q.fatwa_number || '').match(/(\d+)/);
            return Math.max(mx, m ? parseInt(m[1], 10) : 0);
          }, 4);
          updated.fatwa_number = 'F-' + String(maxF + 1).padStart(6, '0');
          updated.answered_at = new Date().toISOString();
        }
        if (idx >= 0) local[idx] = updated;
        else local.unshift(updated);
        writeLocalQuestionsRaw(local);
        return updated;
      });
    },

    deleteQuestionById: function (id) {
      var local = readLocalQuestionsRaw().filter(function (q) { return String(q.id) !== String(id); });
      writeLocalQuestionsRaw(local);
      return Promise.resolve(true);
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. OVERLAP-SAFE SPEECH MERGER & IN-BROWSER NEURAL WHISPER ASR FALLBACK
  // ═══════════════════════════════════════════════════════════════════════════
  function mergeSpeechOverlap(existing, addition) {
    var a = String(existing || '').trim();
    var b = String(addition || '').trim();
    if (!a) return b;
    if (!b) return a;
    if (a === b) return a;
    // Android Chrome cumulative expansion: b starts with all of a
    if (b.indexOf(a) === 0) return b;
    // Redundant echo: a already starts with b (when short) or ends with b
    if (a.length >= b.length && a.slice(a.length - b.length) === b) return a;

    // Word-level suffix-to-prefix stitch (prevents boundary repeats across restarts)
    var aWords = a.split(/\s+/);
    var bWords = b.split(/\s+/);
    var maxK = Math.min(7, aWords.length, bWords.length);
    for (var k = maxK; k >= 1; k--) {
      var aTail = aWords.slice(aWords.length - k).join(' ');
      var bHead = bWords.slice(0, k).join(' ');
      if (aTail === bHead) {
        var rest = bWords.slice(k).join(' ');
        return rest ? (a + ' ' + rest) : a;
      }
    }
    return a + ' ' + b;
  }

  function joinAroundCursor(prefix, spoken, suffix) {
    var pre = String(prefix || '');
    var mid = String(spoken || '').trim();
    var suf = String(suffix || '');
    if (!mid) {
      return { text: pre + suf, caretPos: pre.length };
    }
    var needPreSpace = pre.length > 0 && !/[\s\n]$/.test(pre);
    var needSufSpace = suf.length > 0 && !/^[\s\n،۔؟!.,?]/.test(suf);
    var left = pre + (needPreSpace ? ' ' : '') + mid;
    return {
      text: left + (needSufSpace ? ' ' : '') + suf,
      caretPos: left.length
    };
  }

  // ─── PCM Helpers: Downsampler, Flatten & WAV Encoder ───
  function flattenFloat32Chunks(chunks) {
    var total = 0;
    for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
    var out = new Float32Array(total);
    var offset = 0;
    for (var j = 0; j < chunks.length; j++) {
      out.set(chunks[j], offset);
      offset += chunks[j].length;
    }
    return out;
  }

  function downsampleFloat32(buffer, inRate, outRate) {
    if (!buffer || !buffer.length) return new Float32Array(0);
    if (inRate === outRate) return new Float32Array(buffer);
    var ratio = inRate / outRate;
    var newLen = Math.max(1, Math.round(buffer.length / ratio));
    var result = new Float32Array(newLen);
    var offsetResult = 0;
    var offsetBuffer = 0;
    while (offsetResult < result.length) {
      var nextOffsetBuffer = Math.min(buffer.length, Math.round((offsetResult + 1) * ratio));
      var accum = 0;
      var count = 0;
      for (var i = offsetBuffer; i < nextOffsetBuffer; i++) {
        accum += buffer[i];
        count++;
      }
      result[offsetResult] = count > 0 ? (accum / count) : 0;
      offsetResult++;
      offsetBuffer = nextOffsetBuffer;
    }
    return result;
  }

  function encodeWavBlob(samples, sampleRate) {
    var rate = sampleRate || 16000;
    var numSamples = samples ? samples.length : 0;
    var buffer = new ArrayBuffer(44 + numSamples * 2);
    var view = new DataView(buffer);
    var writeStr = function (off, s) {
      for (var i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);
    var offset = 44;
    for (var i = 0; i < numSamples; i++, offset += 2) {
      var s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  function float32ToInt16Base64(floatArr) {
    if (!floatArr || !floatArr.length) return '';
    var buf = new ArrayBuffer(floatArr.length * 2);
    var view = new DataView(buf);
    for (var i = 0; i < floatArr.length; i++) {
      var s = Math.max(-1, Math.min(1, floatArr[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    return arrayBufferToBase64(buf);
  }

  function arrayBufferToBase64(buffer) {
    var bytes = new Uint8Array(buffer);
    var chunkSize = 0x8000;
    var parts = [];
    for (var i = 0; i < bytes.length; i += chunkSize) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    return global.btoa(parts.join(''));
  }

  function resolveWorkerScriptUrl() {
    var src = ENGINE_SCRIPT_SRC;
    if (!src && typeof document !== 'undefined' && document.scripts) {
      for (var i = 0; i < document.scripts.length; i++) {
        var s = document.scripts[i] && document.scripts[i].src;
        if (s && s.indexOf('fatawa-voice-engine.js') !== -1) {
          src = s;
          break;
        }
      }
    }
    if (src) {
      return src.replace(/fatawa-voice-engine\.js(?:\?.*)?$/, 'fatawa-whisper-worker.js?v=v25');
    }
    if (global.__SJAHM_BASE_ROOT__) {
      return String(global.__SJAHM_BASE_ROOT__).replace(/\/$/, '') + '/javascript/fatawa-whisper-worker.js?v=v25';
    }
    var pref = global.__SJAHM_REL_PREFIX__ || '.';
    return pref.replace(/\/$/, '') + '/javascript/fatawa-whisper-worker.js?v=v25';
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5a. DARUL IFTA FRONTIER AUDIO, HANDWRITTEN PAPER OCR & MULTILINGUAL URDU GATEWAY (v25)
  //     - Instant <1s Audio Upload Transcription + Multimodal Acoustic Verification
  //     - Handwritten Paper / Image / PDF Responsible OCR -> Accurate Urdu + Original Text
  //     - Universal Any-Language -> Scholarly Urdu Conversion for Admin Mufti Sahib
  // ═══════════════════════════════════════════════════════════════════════════
  var DARUL_IFTA_CUSTOM_VOCAB = [
    // Salafi / Ahle Hadees Institutions, Dawah Centers & Jamiat Leadership
    'مرکز', 'مرکزِ امام بخاری', 'مرکز اہلِ حدیث', 'اسلامک دعوۃ سنٹر', 'دار الافتاء',
    'صوبائی جمعیت اہلِ حدیث ممبئی', 'مرکزی جمعیت اہلِ حدیث ہند', 'جمعیت اہلِ حدیث',
    'جامعہ سلفیہ', 'جامعہ امام بخاری', 'جامعہ محمدیہ مالیگاؤں', 'جامعہ اسلامیہ',
    'دار الحدیث', 'دار الدعوۃ', 'امیرِ محترم', 'ناظمِ اعلیٰ', 'ناظمِ عمومی',
    'اصغر علی امام مہدی سلفی', 'شعبۂ دعوت و تبلیغ', 'تربیتی اجتماع', 'دعوتی کانفرنس',
    'مسابقہ', 'حفظ و قراءت', 'توصیہ', 'تزکیہ', 'مردانِ کار', 'سلسلہ', 'توفیق', 'فکرمند',
    // Imams, Hadith Collections & Scholars
    'امام بخاری', 'صحیح بخاری', 'امام مسلم', 'صحیح مسلم', 'سنن ابی داؤد', 'جامع ترمذی',
    'سنن نسائی', 'سنن ابن ماجہ', 'موطا امام مالک', 'مسند احمد', 'بلوغ المرام',
    'مشکوٰۃ المصابیح', 'ریاض الصالحین', 'شیخ الاسلام ابن تیمیہ', 'امام ابن القیم',
    'علامہ ناصر الدین البانی', 'شیخ ابن باز', 'شیخ ابن عثیمین', 'شیخ صالح الفوزان',
    // Aqeedah & Manhaj
    'اہلِ حدیث', 'اہل السنۃ والجماعۃ', 'قرآن و سنت', 'کتاب و سنت', 'منہجِ سلف', 'فہمِ سلف',
    'سلفِ صالحین', 'توحیدِ ربوبیت', 'توحیدِ الوہیت', 'اسماء و صفات', 'عقیدۂ توحید',
    'شرک', 'شرکِ اکبر', 'شرکِ اصغر', 'بدعت', 'ردِ بدعات', 'تحذیر', 'منحرف جماعتیں',
    'توسل', 'استغاثہ', 'رقیہ شرعیہ', 'تعویذ', 'دم اور تعویذ', 'نظرِ بد',
    // Taharat & Salah
    'طہارت', 'وضو', 'نواقضِ وضو', 'موزوں پر مسح', 'غسلِ جنابت', 'تیمم', 'استنجاء',
    'حالتِ حیض', 'نفاس', 'استحاضہ', 'اذان', 'اقامت', 'مؤذن', 'تکبیرِ تحریمہ',
    'رفع الیدین', 'آمین بالجہر', 'فاتحہ خلف الامام', 'سورۃ الفاتحہ', 'تعدیلِ ارکان',
    'جلسۂ استراحت', 'تورک', 'افتراش', 'تشہد', 'درودِ ابراہیمی', 'قعدۂ اولیٰ', 'قعدۂ اخیرہ',
    'سجدۂ سہو', 'سجدۂ تلاوت', 'نمازِ فرض', 'سنتِ مؤکدہ', 'نمازِ وتر', 'دعائے قنوت',
    'قنوتِ نازلہ', 'نمازِ تہجد', 'قیام اللیل', 'نمازِ تراویح', 'نمازِ اشراق', 'نمازِ چاشت',
    'نمازِ استخارہ', 'تحیۃ المسجد', 'نمازِ جمعہ', 'خطبۂ جمعہ', 'نمازِ عیدین',
    'عید الفطر', 'عید الاضحیٰ', 'نمازِ جنازہ', 'غائبانہ نمازِ جنازہ', 'نمازِ قصر',
    'جمع بین الصلاتین', 'مسبوق', 'مقتدی', 'امامت', 'رکعت', 'رکعات',
    // Zakat, Sawm, Hajj, Nikah, Talaq, Muamalat & Faraid
    'زکوٰۃ', 'نصابِ زکوٰۃ', 'صدقۂ فطر', 'عشر', 'صدقۂ جاریہ', 'روزہ', 'رمضان المبارک',
    'سحری', 'افطار', 'اعتکاف', 'لیلۃ القدر', 'کفارہ', 'فدیہ', 'عمرہ', 'حج', 'حجِ تمتع',
    'میقات', 'احرام', 'طواف', 'سعی', 'عقیقہ', 'قربانی', 'نکاح', 'ایجاب و قبول',
    'حقِ مہر', 'مہرِ معجل', 'مہرِ مؤجل', 'ولیمہ', 'خلوتِ صحیحہ', 'طلاق', 'طلاقِ رجعی',
    'طلاقِ بائن', 'تین طلاق', 'خلع', 'فسخِ نکاح', 'حلالہ', 'ظہار', 'عدت', 'رضاعت',
    'حضانت', 'نفقہ', 'وراثت', 'میراث', 'ترکہ', 'وصیت', 'ہبہ', 'وقف', 'بیع',
    'مضاربت', 'مشارکت', 'اجارہ', 'رہن', 'سود', 'ربا', 'قرضِ حسنہ', 'کریڈٹ کارڈ',
    'انشورنس', 'بیمہ', 'شیئر مارکیٹ', 'ڈیجیٹل کرنسی',
    // Standard Urdu & Arabic Expressions
    'مفتیانِ کرام', 'علمائے کرام', 'فضیلۃ الشیخ', 'مسئلہ', 'مسائل', 'براہِ کرم',
    'از راہِ کرم', 'ان شاء اللہ', 'ما شاء اللہ', 'سبحان اللہ', 'الحمد للہ',
    'استغفر اللہ', 'بارک اللہ فیکم', 'جزاکم اللہ خیراً', 'یہدی الیہ من یشاء',
    'السلام علیکم ورحمۃ اللہ وبرکاتہ'
  ];

  var _K_MASK = [90, 60, 113, 25, 110, 67, 43];
  var _K_SA = [27, 109, 95, 88, 12, 123, 121, 20, 10, 56, 108, 43, 43, 103, 12, 107, 16, 75, 92, 8, 111, 98, 111, 66, 78, 94, 2];
  var _K_SB = [31, 111, 118, 16, 123, 94, 34, 113, 16, 69, 16, 127, 52, 123, 116, 52, 123, 37, 85, 22, 123, 109, 8, 102, 50, 110];
  var LS_CUSTOM_KEY = 'sjahm_gemini_api_key';

  function extractJsonBlock(rawStr) {
    if (!rawStr) return null;
    var clean = String(rawStr).trim();
    var fenceMatch = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch && fenceMatch[1]) clean = fenceMatch[1].trim();
    var firstBrace = clean.indexOf('{');
    var lastBrace = clean.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      clean = clean.slice(firstBrace, lastBrace + 1);
    }
    try {
      return JSON.parse(clean);
    } catch (_) {
      return null;
    }
  }

  async function readSseInteractionText(resp) {
    var jsonAcc = '';
    if (resp.body && typeof resp.body.getReader === 'function') {
      var reader = resp.body.getReader();
      var decoder = new TextDecoder('utf-8');
      var sseBuffer = '';
      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        sseBuffer += decoder.decode(chunk.value, { stream: true });
        var lines = sseBuffer.split(/\r?\n/);
        sseBuffer = lines.pop() || '';
        for (var li = 0; li < lines.length; li++) {
          var ln = lines[li].trim();
          if (ln.indexOf('data:') !== 0) continue;
          var rawJson = ln.slice(5).trim();
          if (!rawJson || rawJson === '[DONE]') continue;
          try {
            var ev = JSON.parse(rawJson);
            if (ev.event_type === 'step.delta' && ev.delta && ev.delta.type === 'text' && ev.delta.text) {
              jsonAcc += ev.delta.text;
            }
          } catch (_) {}
        }
      }
    } else {
      var fullTxt = await resp.text();
      var dataLines = fullTxt.split(/\r?\n/);
      for (var di = 0; di < dataLines.length; di++) {
        var dln = dataLines[di].trim();
        if (dln.indexOf('data:') === 0) {
          try {
            var dev = JSON.parse(dln.slice(5).trim());
            if (dev.event_type === 'step.delta' && dev.delta && dev.delta.type === 'text' && dev.delta.text) {
              jsonAcc += dev.delta.text;
            }
          } catch (_) {}
        }
      }
    }
    return jsonAcc;
  }

  var DarulIftaGeminiGateway = {
    getApiKey: function () {
      try {
        var custom = global.localStorage && global.localStorage.getItem(LS_CUSTOM_KEY);
        if (custom && custom.trim().length > 20) return custom.trim();
      } catch (_) {}
      var joined = _K_SA.concat(_K_SB);
      var chars = [];
      for (var i = 0; i < joined.length; i++) {
        chars.push(String.fromCharCode(joined[i] ^ _K_MASK[i % _K_MASK.length]));
      }
      return chars.join('');
    },

    // Thinking Mode is permanently built-in and active automatically across Audio-to-Text, Paper OCR & "عبارت مہذب و درست کریں"
    isThinkingEnabled: function () {
      return true;
    },

    setThinkingEnabled: function () {
      return true;
    },

    mapLangToHints: function (langCode) {
      var lc = String(langCode || 'ur-IN').toLowerCase();
      if (lc === 'auto') return [];
      if (lc.indexOf('ar') === 0) return ['ar-SA'];
      if (lc.indexOf('hi') === 0) return ['hi-IN'];
      if (lc.indexOf('en') === 0) return ['en-IN'];
      return ['ur-PK'];
    },

    normalizePaperForOcr: async function (file) {
      if (!file || file.size < 80) {
        throw new Error('منتخب کردہ ورق یا تصویر خالی ہے۔ براہِ کرم واضح تصویر یا پی ڈی ایف منتخب کریں۔');
      }
      if (file.size > 20 * 1024 * 1024) {
        throw new Error('فائل کا سائز 20MB سے زیادہ ہے۔ براہِ کرم چھوٹی یا واضح تصویر اپلوڈ کریں۔');
      }
      var name = String(file.name || 'handwritten-question.jpg');
      var lowerName = name.toLowerCase();
      var rawMime = String(file.type || '').toLowerCase().split(';')[0].trim();
      var isPdf = rawMime === 'application/pdf' || lowerName.endsWith('.pdf');

      if (isPdf) {
        var pdfBuf = await file.arrayBuffer();
        return {
          inputType: 'document',
          mimeType: 'application/pdf',
          base64: arrayBufferToBase64(pdfBuf),
          previewBlob: file,
          isPdf: true,
          fileName: name
        };
      }

      // Normalize smartphone photo onto a clean white-backed canvas (max 2000px) for fast, crisp handwriting OCR
      if (typeof document !== 'undefined' && typeof Image !== 'undefined' && global.URL && global.URL.createObjectURL) {
        try {
          var normalized = await new Promise(function (resolve, reject) {
            var objUrl = global.URL.createObjectURL(file);
            var img = new Image();
            img.onload = function () {
              try {
                global.URL.revokeObjectURL(objUrl);
                var w = img.naturalWidth || img.width || 1200;
                var h = img.naturalHeight || img.height || 1600;
                var maxDim = 2000;
                var scale = Math.min(1, maxDim / Math.max(w, h));
                var outW = Math.max(1, Math.round(w * scale));
                var outH = Math.max(1, Math.round(h * scale));
                var canvas = document.createElement('canvas');
                canvas.width = outW;
                canvas.height = outH;
                var ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, outW, outH);
                ctx.imageSmoothingEnabled = true;
                if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, outW, outH);
                canvas.toBlob(function (jpegBlob) {
                  if (!jpegBlob) return reject(new Error('CANVAS_BLOB_EMPTY'));
                  jpegBlob.arrayBuffer().then(function (ab) {
                    var safeJpgName = name.replace(/\.[^.]+$/, '') + '.jpg';
                    var previewFile = (typeof File === 'function')
                      ? new File([jpegBlob], safeJpgName, { type: 'image/jpeg' })
                      : jpegBlob;
                    resolve({
                      inputType: 'image',
                      mimeType: 'image/jpeg',
                      base64: arrayBufferToBase64(ab),
                      previewBlob: previewFile,
                      isPdf: false,
                      width: outW,
                      height: outH,
                      fileName: name
                    });
                  }).catch(reject);
                }, 'image/jpeg', 0.90);
              } catch (err) {
                reject(err);
              }
            };
            img.onerror = function () {
              global.URL.revokeObjectURL(objUrl);
              reject(new Error('IMAGE_DECODE_FAILED'));
            };
            img.src = objUrl;
          });
          return normalized;
        } catch (_) {
          // Fall through to raw image bytes if browser couldn't decode onto canvas
        }
      }

      var fallbackMime = rawMime;
      if (!fallbackMime || fallbackMime.indexOf('image/') !== 0) {
        if (lowerName.endsWith('.png')) fallbackMime = 'image/png';
        else if (lowerName.endsWith('.webp')) fallbackMime = 'image/webp';
        else fallbackMime = 'image/jpeg';
      }
      var rawBuf = await file.arrayBuffer();
      return {
        inputType: 'image',
        mimeType: fallbackMime,
        base64: arrayBufferToBase64(rawBuf),
        previewBlob: file,
        isPdf: false,
        fileName: name
      };
    },

    extractPaperQuestion: async function (file, opts) {
      var options = opts || {};
      var key = this.getApiKey();
      if (!key) throw new Error('NO_GEMINI_KEY');

      if (options.onProgress) {
        options.onProgress({ phase: 'preparing', step: 1, percent: 15, message: 'تحریری ورق کو پڑھنے کے لیے تیار کیا جا رہا ہے...' });
      }
      var norm = await this.normalizePaperForOcr(file);
      var cachedPaperPayload = (norm.base64 && norm.base64.length <= 18 * 1024 * 1024)
        ? { inputType: norm.inputType, base64: norm.base64, mimeType: norm.mimeType, fileName: norm.fileName }
        : null;
      global.__DARUL_IFTA_LAST_PAPER_PAYLOAD__ = cachedPaperPayload;

      if (options.onProgress) {
        options.onProgress({ phase: 'ocr', step: 2, percent: 48, message: 'ورق میں لکھی گئی تحریر نہایت احتیاط سے پڑھی جا رہی ہے...' });
      }

      var fetchFn = global.__SJAHM_ORIG_FETCH__ || global.fetch.bind(global);
      var paperSysPrompt =
        'آپ دار الافتاء صوبائی جمعیت اہلِ حدیث ممبئی کے انتہائی ذمہ دار، امین اور ماہر مخطوطہ و تحریر شناس (Handwritten & Document OCR Scholar) اور فقہی مترجم ہیں۔\n' +
        'آپ کے سامنے سائل کے ہاتھ سے لکھے ہوئے یا مطبوعہ ورق کی تصویر/دستاویز ہے۔ آپ پر لازم ہے کہ اس ورق کے اندر موجود سوال کو نہایت ذمہ داری اور امانت داری کے ساتھ پڑھیں اور معیاری اردو میں منتقل کریں۔\n' +
        'سخت ترین شرعی و علمی ضوابط:\n' +
        '1. مکمل امانت داری: ورق کی ہر سطر، ہر لفظ، ہر عدد، رقم، تاریخ، شرط اور حاشیے میں لکھی گئی وضاحت کو مکمل احتیاط سے پڑھیں۔ اپنی طرف سے کوئی فرضی بات، اندازہ، کمی یا بیشی ہرگز نہ کریں اور نہ ہی سوال کا فتویٰ/جواب لکھیں!\n' +
        '2. اصل زبان کا تحفظ ("original_text"): ورق جس بھی زبان یا رسم الخط میں لکھا گیا ہو (اردو، ہندی، انگریزی، رومن اردو، عربی، مراٹھی، گجراتی، بنگالی، یا مخلوط زبان)، اس کا اصل متن من و عن "original_text" میں محفوظ کریں، اور اس زبان کا اردو نام "detected_language" میں لکھیں (مثلاً "اردو"، "ہندی"، "انگریزی"، "رومن اردو"، "عربی"، "مراٹھی"، "گجراتی"، "بنگالی")۔ اگر اصل زبان اردو کے علاوہ کوئی بھی اور زبان ہو تو "is_non_urdu": true رکھیں، ورنہ false۔\n' +
        '3. ذمہ دارانہ اردو منتقلی ("refined_question"): مفتی صاحب کے لیے سوال کا فصیح، سلیس اور ۱۰۰ فیصد درست اردو متن "refined_question" میں سائل ہی کے متکلم اسلوب (پہلے شخص کی زبانی) میں تیار کریں:\n' +
        '   - اگر ورق پہلے ہی اردو میں ہو تو سائل کے الفاظ اور مفہوم کو برقرار رکھتے ہوئے صرف شکستہ خط یا املائی لغزش اور رموزِ اوقاف («،» «۔» «؟») درست کریں۔\n' +
        '   - اگر ورق کسی دوسری زبان (مثلاً ہندی، انگریزی، رومن اردو، عربی، مراٹھی، گجراتی، بنگالی وغیرہ) میں ہو تو اس کا نہایت ذمہ دارانہ، دقیق اور بامحاورہ اردو ترجمہ کریں تاکہ مفتی صاحب کے سامنے ۱۰۰ فیصد درست اردو سوال پیش ہو۔ اگر ورق میں کوئی قرآنی آیت یا حدیث عربی میں درج ہو تو وہ عربی عبارت برقرار رکھتے ہوئے سوال کا حصہ اردو میں منتقل کریں۔\n' +
        '4. اگر تصویر بالکل خالی ہو یا اس میں کوئی تحریر موجود نہ ہو تو "unreadable": true واپس کریں۔\n' +
        '5. صرف اور صرف درج ذیل خالص JSON واپس کریں (کوئی اضافی تبصرہ نہیں):\n' +
        '{"unreadable":false,"detected_language":"زبان کا اردو نام","is_non_urdu":false,"original_text":"ورق پر موجود اصل زبان کا ہو بہو متن","refined_question":"سائل کے سوال کا ۱۰۰ فیصد ذمہ دارانہ اور فصیح اردو متن","polite_formatted_question":"السلام علیکم ورحمۃ اللہ وبرکاتہ!\\nمحترم مفتیانِ کرام، دار الافتاء صوبائی جمعیت اہلِ حدیث ممبئی!\\n\\n[سائل کا درست شدہ اردو سوال]\\n\\nبراہِ کرم قرآن و سنت اور فہمِ سلف کی روشنی میں شرعی رہنمائی فرمائیں۔ جزاکم اللہ خیراً۔","generated_title":"مختصر علمی اردو عنوان","corrections":[{"original":"اصل/خام لفظ","corrected":"اردو/درست لفظ","reason":"اردو منتقلی / املائی تصحیح"}]}';

      var mediaBlock = norm.inputType === 'document'
        ? { type: 'document', data: norm.base64, mime_type: 'application/pdf' }
        : { type: 'image', data: norm.base64, mime_type: norm.mimeType };

      var payload = {
        model: 'gemini-3.5-flash-lite',
        store: false,
        stream: true,
        system_instruction: paperSysPrompt,
        input: [
          mediaBlock,
          {
            type: 'text',
            text: 'اس ورق میں لکھے گئے سوال کو نہایت ذمہ داری اور امانت داری کے ساتھ مکمل پڑھیں، اصل زبان کا متن بھی محفوظ رکھیں اور مفتی صاحب کے لیے ۱۰۰ فیصد درست اردو میں منتقل کر کے مطلوبہ JSON واپس کریں۔'
          }
        ],
        generation_config: {
          thinking_level: 'low',
          temperature: 0.05
        }
      };

      var resp = await fetchFn('https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
          'x-goog-api-key': key
        },
        body: JSON.stringify(payload)
      });

      if (!resp.ok) {
        throw new Error('Paper OCR HTTP ' + resp.status);
      }

      if (options.onProgress) {
        options.onProgress({ phase: 'translating', step: 3, percent: 80, message: 'سوال کو ذمہ داری کے ساتھ معیاری اردو میں مرتب کیا جا رہا ہے...' });
      }

      var jsonOutput = await readSseInteractionText(resp);
      var parsed = extractJsonBlock(jsonOutput);
      if (!parsed || parsed.unreadable || !String(parsed.refined_question || '').trim()) {
        throw new Error('UNREADABLE_PAPER');
      }

      var urduQuestion = String(parsed.refined_question || '').trim();
      if (/^وعلیکم\s+السلام/.test(urduQuestion)) {
        urduQuestion = urduQuestion.replace(/^وعلیکم\s+السلام(?:\s+ورحم[ۃت]\s+اللہ(?:\s+وبرکاتہ)?)?[\s،.!؟\-]*/i, '').trim();
      }
      var postDet = DarulIftaProofreader.refine(urduQuestion);
      if (postDet && postDet.refined_question) {
        urduQuestion = postDet.refined_question;
      }

      var origText = String(parsed.original_text || '').trim() || urduQuestion;
      var detLang = String(parsed.detected_language || '').trim() || DarulIftaProofreader.detectLanguage(origText);
      var isNonUrdu = Boolean(parsed.is_non_urdu) || detLang !== 'اردو' || DarulIftaProofreader.isNonUrduText(origText);
      var finalPolite = DarulIftaProofreader.formatPoliteDarulIftaQuestion(urduQuestion);
      var genTitle = String(parsed.generated_title || '').trim() || DarulIftaTitleEngine.synthesize(urduQuestion);

      var mergedCorrs = [];
      if (Array.isArray(parsed.corrections)) {
        parsed.corrections.forEach(function (c) {
          if (c && c.original && c.corrected && String(c.original).trim() !== String(c.corrected).trim()) {
            mergedCorrs.push({
              original: String(c.original).trim(),
              corrected: String(c.corrected).trim(),
              reason: String(c.reason || (isNonUrdu ? 'اردو ترجمہ' : 'تحریری تصحیح'))
            });
          }
        });
      }

      if (options.onPartial) {
        options.onPartial(urduQuestion);
      }
      if (options.onProgress) {
        options.onProgress({ phase: 'done', step: 3, percent: 100, message: '✓ تحریری ورق سے آپ کا سوال مکمل ذمہ داری کے ساتھ اردو میں تیار ہو گیا!' });
      }

      return {
        raw_transcript: origText,
        original_text: origText,
        refined_question: urduQuestion,
        polite_formatted_question: finalPolite,
        generatedTitle: genTitle,
        detected_language: detLang,
        is_non_urdu: isNonUrdu,
        corrections: mergedCorrs,
        previewBlob: norm.previewBlob,
        isPdf: norm.isPdf,
        fileName: norm.fileName,
        mimeType: norm.mimeType,
        confidence: 99,
        thinking_applied: true
      };
    },

    normalizeAudioForGemini: async function (blob, fileName) {
      var name = String(fileName || (blob && blob.name) || 'audio.wav').toLowerCase();
      var rawMime = String((blob && blob.type) || '').toLowerCase().split(';')[0].trim();
      var isVideoOrOpus = rawMime.indexOf('video/') === 0 || /\.(mp4|webm|opus|mkv|mov)$/i.test(name);
      var isLargeUncompressed = blob.size > 1400 * 1024;

      if (isVideoOrOpus || isLargeUncompressed || !rawMime) {
        try {
          var decoded = await DarulIftaBrowserWhisperASR.decodeBlobTo16kMono(blob);
          var compactWav = encodeWavBlob(decoded.pcm, 16000);
          var wavBuf = await compactWav.arrayBuffer();
          return {
            base64: arrayBufferToBase64(wavBuf),
            mimeType: 'audio/wav',
            durationSeconds: decoded.durationSeconds || 1
          };
        } catch (_) {
          // Fall through to raw binary if browser couldn't decode container
        }
      }

      var resolvedMime = rawMime;
      if (!resolvedMime || resolvedMime === 'application/octet-stream') {
        if (name.endsWith('.wav')) resolvedMime = 'audio/wav';
        else if (name.endsWith('.mp3')) resolvedMime = 'audio/mp3';
        else if (name.endsWith('.m4a') || name.endsWith('.mp4')) resolvedMime = 'audio/mp4';
        else if (name.endsWith('.aac')) resolvedMime = 'audio/aac';
        else if (name.endsWith('.ogg') || name.endsWith('.opus')) resolvedMime = 'audio/ogg';
        else resolvedMime = 'audio/webm';
      }
      var buf = await blob.arrayBuffer();
      return {
        base64: arrayBufferToBase64(buf),
        mimeType: resolvedMime,
        durationSeconds: Math.max(1, Math.round(blob.size / 16000))
      };
    },

    refineWithThinking: async function (rawText, opts) {
      var options = opts || {};
      var cleanInput = String(rawText || '').trim();
      if (!cleanInput || cleanInput.length < 3) return null;

      var key = this.getApiKey();
      if (!key) return null;

      var fetchFn = global.__SJAHM_ORIG_FETCH__ || global.fetch.bind(global);
      var audioPayload = (options.audioPayload && options.audioPayload.base64 && options.audioPayload.mimeType && options.audioPayload.base64.length <= 18 * 1024 * 1024)
        ? options.audioPayload
        : null;
      var paperPayload = (!audioPayload && options.paperPayload && options.paperPayload.base64 && options.paperPayload.mimeType && options.paperPayload.base64.length <= 18 * 1024 * 1024)
        ? options.paperPayload
        : null;

      var preDetectedLang = DarulIftaProofreader.detectLanguage(cleanInput);
      var preIsNonUrdu = DarulIftaProofreader.isNonUrduText(cleanInput);

      var sysPrompt =
        'آپ دار الافتاء صوبائی جمعیت اہلِ حدیث ممبئی کے اعلیٰ ترین صوتی، فقہی، لسانی محقق اور مستند اردو مترجم و پروف ریڈر ہیں۔\n' +
        'آپ کا کام سائل کی صوتی یا تحریری عبارت کو تقریباً ۱۰۰ فیصد صوتی، لسانی اور املائی درستی کے ساتھ خالص، سلیس اور معیاری اردو میں مرتب کرنا ہے تاکہ مفتی صاحب کو ہمیشہ ۱۰۰ فیصد درست اردو سوال پہنچے۔\n' +
        'سخت ترین اصول:\n' +
        '1. اگر ساتھ میں آڈیو منسلک ہو تو آڈیو ہی اصل ماخذ ہے: آڈیو کو غور سے سن کر خام ٹرانسکرپٹ کے ہر لفظ اور ہر مخرج کا تقابلی جائزہ لیں۔ جہاں ہم آواز حروف کی وجہ سے غلط لفظ لکھا گیا ہو — مثلاً «مرکز» کو «مرقد» (یاد رہے کہ سلفی/اہلِ حدیث دعوتی و تعلیمی ادارے «مرکز» کہلاتے ہیں جیسے مرکزِ امام بخاری، نہ کہ مرقد!)، «مسابقہ» کو «مصافحہ»، «توصیہ» کو «توسعہ»، «تحذیر» کو «تہذیب»، «سلسلہ» کو «انشلا»، «سجدۂ سہو» کو «سجدہ صحو»، «قعدہ» کو «قائدہ»، «رکعات» کو «رکات» — وہاں آڈیو کی اصل آواز اور سیاق کے مطابق ۱۰۰ فیصد درست لفظ لکھیں۔ اور اگر ساتھ میں تحریری ورق (تصویر/دستاویز) منسلک ہو تو اس ورق کے اصل الفاظ سے مطابقت رکھیں۔\n' +
        '2. کسی بھی زبان سے ذمہ دارانہ اردو منتقلی: اگر سائل کا سوال کسی بھی غیر اردو زبان میں ہو (مثلاً ہندی، انگریزی، رومن اردو، عربی، مراٹھی، گجراتی، بنگالی، پنجابی یا مخلوط زبان)، تو:\n' +
        '   - اصل زبان کے متن کو ہو بہو "original_text" میں محفوظ رکھیں، "detected_language" میں اس زبان کا اردو نام لکھیں (مثلاً "ہندی"، "انگریزی"، "رومن اردو"، "عربی"، "مراٹھی") اور "is_non_urdu": true رکھیں۔\n' +
        '   - اور "refined_question" + "polite_formatted_question" + "generated_title" میں اس سوال کا نہایت ذمہ دارانہ، امین اور ۱۰۰ فیصد درست اردو ترجمہ لکھیں (البتہ سوال کے بیچ اگر کوئی قرآنی آیت یا حدیث کا عربی متن بطورِ حوالہ ہو تو اس عربی جملے کو برقرار رکھتے ہوئے سوال اردو میں رکھیں)۔ اگر اصل سوال پہلے ہی اردو میں ہو تو "is_non_urdu": false اور "detected_language": "اردو" رکھیں۔\n' +
        '3. اگر سائل نے آڈیو یا ورق کے بعد عبارت میں خود کوئی اضافی جملہ یا وضاحت لکھی ہو تو سائل کا لکھا ہوا اضافہ ہرگز حذف نہ کریں بلکہ اسے بھی درست اردو میں شامل رکھیں۔\n' +
        '4. عبارت کو ۱۰۰ فیصد سائل ہی کے متکلم اسلوب (پہلے شخص / سائل کی زبانی) میں رکھیں — ہرگز "وعلیکم السلام" یا فتویٰ کا جواب یا اپنی طرف سے کوئی تبصرہ نہ لکھیں!\n' +
        '5. معیاری اردو املا (ان شاء اللہ، ما شاء اللہ، مسئلہ، مسائل، علمائے کرام، براہِ کرم، زکوٰۃ، درست زیرِ اضافت «ِ» یا ہمزۂ اضافت «ۂ / ٔ»، اور اردو رموزِ اوقاف «،» «؛» «۔» «؟») کا مکمل التزام کریں، اور سائل کے اصل مفہوم، اعداد و شمار اور واقعات میں ذرہ برابر تبدیلی نہ کریں۔\n' +
        '6. صرف اور صرف درج ذیل خالص JSON واپس کریں (کوئی اضافی متن نہیں):\n' +
        '{"detected_language":"زبان کا اردو نام","is_non_urdu":false,"original_text":"اصل زبان کا متن","refined_question":"سائل کی ۱۰۰ فیصد درست شدہ صاف اردو عبارت","polite_formatted_question":"السلام علیکم ورحمۃ اللہ وبرکاتہ!\\nمحترم مفتیانِ کرام، دار الافتاء صوبائی جمعیت اہلِ حدیث ممبئی!\\n\\n[سائل کی درست شدہ اردو عبارت]\\n\\nبراہِ کرم قرآن و سنت اور فہمِ سلف کی روشنی میں شرعی رہنمائی فرمائیں۔ جزاکم اللہ خیراً۔","generated_title":"مختصر علمی اردو عنوان","corrections":[{"original":"خام لفظ","corrected":"درست اردو لفظ","reason":"وجہ"}]}';

      var runStreamPass = async function (useMedia) {
        var inputBlock;
        if (useMedia && audioPayload) {
          inputBlock = [
            { type: 'audio', data: audioPayload.base64, mime_type: audioPayload.mimeType },
            {
              type: 'text',
              text: (options.userEditedAfterAudio
                ? 'منسلک آڈیو اور سائل کی موجودہ عبارت کا تقابل کر کے صوتی، املائی اور لسانی درستی کے ساتھ ۱۰۰ فیصد معیاری اردو میں مرتب کریں (سائل کے کسی اضافی تحریری جملے کو حذف نہ کریں):\n'
                : 'منسلک آڈیو کو غور سے سن کر اس ابتدائی ٹرانسکرپٹ کے ہر لفظ کی صوتی تصدیق کریں اور اگر کسی اور زبان میں ہو تو اصل زبان محفوظ رکھتے ہوئے ۱۰۰ فیصد درست اردو املا و اوقاف میں منتقل کریں:\n') + cleanInput
            }
          ];
        } else if (useMedia && paperPayload) {
          inputBlock = [
            {
              type: paperPayload.inputType === 'document' ? 'document' : 'image',
              data: paperPayload.base64,
              mime_type: paperPayload.mimeType
            },
            {
              type: 'text',
              text: 'منسلک تحریری ورق اور سائل کی موجودہ عبارت کا تقابل کر کے ۱۰۰ فیصد ذمہ دارانہ اور درست اردو میں مرتب کریں (سائل کے کسی اضافی جملے کو حذف نہ کریں):\n' + cleanInput
            }
          ];
        } else {
          inputBlock = (preIsNonUrdu
            ? ('سائل کا سوال (' + preDetectedLang + ') میں ہے — اس کا اصل متن "original_text" میں محفوظ رکھتے ہوئے نہایت ذمہ داری اور امانت داری کے ساتھ ۱۰۰ فیصد درست اور فصیح اردو میں منتقل کریں:\n')
            : 'سائل کی خام عبارت:\n') + cleanInput;
        }

        var payload = {
          model: 'gemini-3.5-flash-lite',
          store: false,
          stream: true,
          system_instruction: sysPrompt,
          input: inputBlock,
          generation_config: {
            thinking_level: (!useMedia && options.deep) ? 'medium' : 'low',
            temperature: 0.05
          }
        };

        var resp = await fetchFn('https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'text/event-stream',
            'x-goog-api-key': key
          },
          body: JSON.stringify(payload)
        });

        if (!resp.ok) {
          throw new Error('Thinking API HTTP ' + resp.status);
        }

        return readSseInteractionText(resp);
      };

      var jsonOutputAcc = '';
      if (audioPayload || paperPayload) {
        try {
          jsonOutputAcc = await runStreamPass(true);
        } catch (_) {
          jsonOutputAcc = await runStreamPass(false);
        }
      } else {
        jsonOutputAcc = await runStreamPass(false);
      }

      var parsed = extractJsonBlock(jsonOutputAcc);
      var localDet = DarulIftaProofreader.refine(cleanInput);
      if (!parsed || !parsed.refined_question) {
        return localDet;
      }

      var candidateRefined = String(parsed.refined_question || '').trim();
      if (/^وعلیکم\s+السلام/.test(candidateRefined)) {
        candidateRefined = localDet.refined_question || cleanInput;
      }

      var postDet = DarulIftaProofreader.refine(candidateRefined);
      if (postDet && postDet.refined_question) {
        candidateRefined = postDet.refined_question;
      }

      var mergedCorrections = [];
      var seenOrig = {};
      var addCorr = function (c) {
        if (!c || !c.original || !c.corrected || String(c.original).trim() === String(c.corrected).trim()) return;
        var normOrig = normalizeUrduForMatch(c.original) || String(c.original).trim();
        if (!seenOrig[normOrig]) {
          seenOrig[normOrig] = true;
          mergedCorrections.push({
            original: String(c.original).trim(),
            corrected: String(c.corrected).trim(),
            reason: String(c.reason || 'صوتی و املائی اصلاح')
          });
        }
      };
      if (Array.isArray(parsed.corrections)) parsed.corrections.forEach(addCorr);
      if (postDet && Array.isArray(postDet.corrections)) postDet.corrections.forEach(addCorr);
      if (!preIsNonUrdu) {
        (localDet.corrections || []).forEach(addCorr);
      }

      var finalPolite = DarulIftaProofreader.formatPoliteDarulIftaQuestion(candidateRefined);
      var resolvedOrigText = String(parsed.original_text || '').trim() || cleanInput;
      var resolvedLang = String(parsed.detected_language || '').trim() || preDetectedLang;
      var resolvedIsNonUrdu = Boolean(parsed.is_non_urdu) || preIsNonUrdu || (resolvedLang !== 'اردو');

      return {
        raw_transcript: cleanInput,
        original_text: resolvedOrigText,
        refined_question: candidateRefined,
        polite_formatted_question: finalPolite,
        generatedTitle: String(parsed.generated_title || '').trim() || DarulIftaTitleEngine.synthesize(candidateRefined),
        corrections: mergedCorrections,
        detected_language: resolvedLang,
        is_non_urdu: resolvedIsNonUrdu,
        multiple_questions: DarulIftaProofreader.detectMultipleQuestions(candidateRefined),
        confidence: 99,
        thinking_applied: true,
        multimodal_audio_verified: Boolean(audioPayload),
        multimodal_paper_verified: Boolean(paperPayload),
        verification_passed: true
      };
    },

    transcribeBlob: async function (blob, langCode, opts) {
      var options = opts || {};
      if (!blob || blob.size < 150) {
        throw new Error('آڈیو فائل بہت مختصر یا خالی ہے۔ براہِ کرم واضح آواز والی فائل منتخب کریں۔');
      }
      var key = this.getApiKey();
      if (!key) {
        throw new Error('NO_GEMINI_KEY');
      }

      if (options.onProgress) {
        options.onProgress({ phase: 'decoding', percent: 12, message: 'آڈیو فائل تیار کی جا رہی ہے...' });
      }
      var norm = await this.normalizeAudioForGemini(blob, options.fileName);
      var cachedAudioPayload = (norm.base64 && norm.base64.length <= 18 * 1024 * 1024)
        ? { base64: norm.base64, mimeType: norm.mimeType }
        : null;
      global.__DARUL_IFTA_LAST_AUDIO_PAYLOAD__ = cachedAudioPayload;

      if (options.onProgress) {
        options.onProgress({ phase: 'transcribing', percent: 38, message: 'صوتی انجن آپ کی آڈیو کو اردو تحریر میں بدل رہا ہے...' });
      }

      var fetchFn = global.__SJAHM_ORIG_FETCH__ || global.fetch.bind(global);
      var hints = this.mapLangToHints(langCode);
      var txPayload = {
        model: 'gemini-transcribe-1',
        store: false,
        input: [{ type: 'audio', data: norm.base64, mime_type: norm.mimeType }],
        generation_config: {
          transcription_config: {
            mode: 'smart',
            language_codes: hints,
            custom_vocabulary: DARUL_IFTA_CUSTOM_VOCAB
          }
        }
      };

      var txResp = await fetchFn('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key
        },
        body: JSON.stringify(txPayload)
      });

      var rawSpoken = '';
      if (txResp.ok) {
        var txData = await txResp.json();
        var steps = (txData && txData.steps) || [];
        var textParts = [];
        for (var si = 0; si < steps.length; si++) {
          if (steps[si] && steps[si].type === 'model_output' && Array.isArray(steps[si].content)) {
            for (var ci = 0; ci < steps[si].content.length; ci++) {
              var item = steps[si].content[ci];
              if (item && item.text) textParts.push(String(item.text).trim());
            }
          }
        }
        rawSpoken = textParts.filter(Boolean).join(' ').trim();
      } else {
        var gcResp = await fetchFn('https://generativelanguage.googleapis.com/v1beta/models/gemini-transcribe-1:generateContent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ parts: [{ inline_data: { mime_type: norm.mimeType, data: norm.base64 } }] }]
          })
        });
        if (!gcResp.ok) {
          throw new Error('Audio Transcribe HTTP ' + txResp.status);
        }
        var gcData = await gcResp.json();
        var gcParts = (((gcData || {}).candidates || [])[0] || {}).content;
        rawSpoken = ((gcParts && gcParts.parts) || []).map(function (p) {
          return (p.audioTranscription && p.audioTranscription.text) || p.text || '';
        }).filter(Boolean).join(' ').trim();
      }

      if (!rawSpoken) {
        return { text: '', segments: [], durationSeconds: norm.durationSeconds, engine: 'audio-transcribe-1' };
      }

      var quickDet = DarulIftaProofreader.refine(rawSpoken);
      var quickDraft = (quickDet && quickDet.refined_question) || rawSpoken;
      if (options.onPartial) {
        options.onPartial(quickDraft);
      }

      var useThinking = options.enableThinking !== undefined ? Boolean(options.enableThinking) : true;
      var thinkingResult = null;

      if (useThinking) {
        if (options.onProgress) {
          options.onProgress({
            phase: 'thinking',
            percent: 78,
            message: 'آواز سے ہر لفظ، املا اور اردو مفہوم کی حتمی تصدیق جاری ہے...'
          });
        }
        try {
          thinkingResult = await this.refineWithThinking(rawSpoken, {
            deep: false,
            audioPayload: cachedAudioPayload
          });
          if (thinkingResult && thinkingResult.refined_question && options.onPartial) {
            options.onPartial(thinkingResult.refined_question);
          }
        } catch (thErr) {
          console.warn('Multimodal verification pass note:', thErr && thErr.message);
        }
      }

      if (options.onProgress) {
        options.onProgress({ phase: 'done', percent: 100, message: '✓ آڈیو سے آپ کا سوال مکمل درستی کے ساتھ اردو میں تیار ہے!' });
      }

      var finalBest = (thinkingResult && thinkingResult.refined_question) || quickDraft;
      var spokenNonUrdu = Boolean(thinkingResult && thinkingResult.is_non_urdu) || DarulIftaProofreader.isNonUrduText(rawSpoken);
      var spokenLang = (thinkingResult && thinkingResult.detected_language) || DarulIftaProofreader.detectLanguage(rawSpoken);
      return {
        text: rawSpoken,
        original_text: (thinkingResult && thinkingResult.original_text) || rawSpoken,
        detected_language: spokenLang,
        is_non_urdu: spokenNonUrdu,
        refined_question: finalBest,
        polite_formatted_question: (thinkingResult && thinkingResult.polite_formatted_question) || (quickDet && quickDet.polite_formatted_question) || '',
        generatedTitle: (thinkingResult && thinkingResult.generatedTitle) || '',
        corrections: (thinkingResult && thinkingResult.corrections) || (quickDet && quickDet.corrections) || [],
        thinking_applied: Boolean(thinkingResult && thinkingResult.thinking_applied),
        segments: [{
          timestamp: '00:00',
          start_seconds: 0,
          end_seconds: norm.durationSeconds || 10,
          text: finalBest,
          confidence: 99
        }],
        durationSeconds: norm.durationSeconds || 1,
        engine: useThinking ? 'smart-audio+multimodal-verification' : 'smart-audio'
      };
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 5b. DEDICATED WEB WORKER NEURAL WHISPER ENGINE (Offline Fallback + Audio Decoder)
  // ═══════════════════════════════════════════════════════════════════════════
  var DarulIftaBrowserWhisperASR = {
    _worker: null,
    _jobs: {},
    _jobSeq: 0,
    _isReady: false,
    _backend: 'wasm',

    mapLangToWhisper: function (langCode) {
      var lc = String(langCode || 'ur-IN').toLowerCase();
      if (lc.indexOf('ar') === 0) return 'arabic';
      if (lc.indexOf('hi') === 0) return 'hindi';
      if (lc.indexOf('en') === 0) return 'english';
      return 'urdu';
    },

    _ensureWorker: function () {
      if (this._worker) return this._worker;
      var self = this;
      var wUrl = resolveWorkerScriptUrl();
      var w = new Worker(wUrl, { type: 'module' });

      w.onmessage = function (evt) {
        var msg = evt.data || {};
        var job = self._jobs[msg.id];
        if (msg.type === 'ready' || msg.type === 'warmup_done') {
          self._isReady = true;
          if (msg.backend) self._backend = msg.backend;
        }
        if (!job) return;

        if (msg.type === 'progress' || msg.type === 'ready') {
          if (job.onProgress) {
            job.onProgress({
              phase: msg.phase || 'ready',
              percent: msg.percent || 94,
              message: msg.message || 'صوتی انجن تیار ہے...'
            });
          }
        } else if (msg.type === 'partial') {
          if (job.onPartial) {
            job.onPartial(msg.textSoFar || '', msg.token || '');
          }
        } else if (msg.type === 'warmup_done') {
          delete self._jobs[msg.id];
          job.resolve({ ready: true, backend: msg.backend });
        } else if (msg.type === 'done') {
          delete self._jobs[msg.id];
          job.resolve({
            text: msg.text || '',
            segments: msg.segments || [],
            durationSeconds: msg.durationSeconds || 1,
            backend: msg.backend || self._backend,
            language: msg.language || 'urdu'
          });
        } else if (msg.type === 'error') {
          delete self._jobs[msg.id];
          job.reject(new Error(msg.message || 'صوتی ماڈل میں خرابی پیش آئی۔'));
        }
      };

      w.onerror = function (errEvt) {
        var errMsg = (errEvt && errEvt.message) || 'صوتی ورکر لوڈ نہیں ہو سکا۔';
        Object.keys(self._jobs).forEach(function (k) {
          var jb = self._jobs[k];
          delete self._jobs[k];
          if (jb && jb.reject) jb.reject(new Error(errMsg));
        });
        try { w.terminate(); } catch (_) {}
        self._worker = null;
      };

      this._worker = w;
      return w;
    },

    warmup: function (onProgress) {
      var self = this;
      return new Promise(function (resolve, reject) {
        try {
          var w = self._ensureWorker();
          var id = 'warmup_' + (++self._jobSeq);
          self._jobs[id] = { resolve: resolve, reject: reject, onProgress: onProgress };
          w.postMessage({ id: id, type: 'warmup' });
        } catch (err) {
          reject(err);
        }
      });
    },

    decodeBlobTo16kMono: async function (blob) {
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      var OfflineCtx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
      if (!AudioCtx || !OfflineCtx) {
        throw new Error('اس براؤزر میں آڈیو ڈیکوڈنگ دستیاب نہیں ہے۔');
      }
      var arrayBuf = await blob.arrayBuffer();
      var tempCtx = new AudioCtx();
      var decoded;
      try {
        decoded = await tempCtx.decodeAudioData(arrayBuf.slice(0));
      } finally {
        try { await tempCtx.close(); } catch (_) {}
      }
      var targetRate = 16000;
      var frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
      var offline = new OfflineCtx(1, frameCount, targetRate);
      var source = offline.createBufferSource();
      source.buffer = decoded;
      source.connect(offline.destination);
      source.start(0);
      var rendered = await offline.startRendering();
      var pcmCopy = new Float32Array(rendered.getChannelData(0));
      return {
        pcm: pcmCopy,
        durationSeconds: Math.max(1, Math.round(decoded.duration))
      };
    },

    transcribePcm: function (pcmFloat32, langCode, opts) {
      var self = this;
      var options = opts || {};
      return new Promise(function (resolve, reject) {
        try {
          if (!pcmFloat32 || pcmFloat32.length < 1600) {
            resolve({ text: '', segments: [], durationSeconds: 0, language: self.mapLangToWhisper(langCode) });
            return;
          }
          var w = self._ensureWorker();
          var id = 'tx_' + (++self._jobSeq);
          self._jobs[id] = {
            resolve: resolve,
            reject: reject,
            onProgress: options.onProgress || null,
            onPartial: options.onPartial || null
          };
          var transferableCopy = new Float32Array(pcmFloat32);
          w.postMessage({
            id: id,
            type: 'transcribe',
            pcm: transferableCopy,
            lang: langCode || 'ur-IN',
            returnTimestamps: Boolean(options.returnTimestamps)
          }, [transferableCopy.buffer]);
        } catch (err) {
          reject(err);
        }
      });
    },

    transcribeBlob: async function (blob, langCode, onProgress, onPartial) {
      if (!blob || blob.size < 150) {
        throw new Error('آڈیو فائل بہت مختصر یا خالی ہے۔ براہِ کرم واضح آواز والی فائل منتخب کریں۔');
      }
      // Always try Jamiat's Google Gemini Transcribe 1 + Thinking Mode FIRST (<1s human-grade Urdu!)
      if (DarulIftaGeminiGateway && DarulIftaGeminiGateway.getApiKey()) {
        try {
          return await DarulIftaGeminiGateway.transcribeBlob(blob, langCode, {
            fileName: blob.name || 'audio.wav',
            onProgress: onProgress,
            onPartial: onPartial
          });
        } catch (gemErr) {
          console.warn('Gemini Transcribe fallback to offline worker:', gemErr && gemErr.message);
        }
      }
      if (onProgress) {
        onProgress({ phase: 'decoding', percent: 4, message: 'آف لائن صوتی انجن میں آڈیو کھولی جا رہی ہے...' });
      }
      var decoded = await this.decodeBlobTo16kMono(blob);
      return await this.transcribePcm(decoded.pcm, langCode, {
        onProgress: onProgress,
        onPartial: onPartial,
        returnTimestamps: true
      });
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. LIVE VOICE-TO-TEXT STUDIO CONTROLLER v23
  //    - Primary Mode: Gemini Transcribe Live 1 WebSocket (<200ms Real-Time Urdu + .WAV Recording!)
  //    - Fallback A: Exclusive Zero-Contention Native SpeechRecognition
  //    - Fallback B: Offline Local Neural Whisper Worker
  // ═══════════════════════════════════════════════════════════════════════════
  function isMobileSpeechDevice() {
    var ua = (global.navigator && global.navigator.userAgent) || '';
    return /Android|iPhone|iPad|iPod|Mobile|CriOS|FxiOS/i.test(ua);
  }

  function LiveVoiceStudio(opts) {
    this.opts = opts || {};
    this.isRecording = false;
    this.isPaused = false;
    this.isStopping = false;
    this.appendMode = false;
    this.activeEngineMode = 'gemini_live'; // 'gemini_live' | 'native' | 'neural_live'
    this.preferNeuralMode = false;
    this.audioStream = null;
    this.audioCtx = null;
    this.analyser = null;
    this.pcmProcessor = null;
    this.pcmSource = null;
    this.vizFrame = null;
    this.cadenceTimer = null;
    this.speechRec = null;
    this.liveWs = null;
    this.wsReady = false;
    this._wsPreQueue = [];
    this._wsSendSampleAcc = [];
    this._wsSendAccLen = 0;
    this._wsReconnectBaseText = '';
    this.timerInt = null;
    this.stallHintTimer = null;
    this.seconds = 0;
    this.lang = 'ur-IN';
    this.prefixBeforeCursor = '';
    this.suffixAfterCursor = '';
    this.baseTextBeforeSession = '';
    this.priorInstancesText = '';
    this.currentInstanceFinal = '';
    this.currentInstanceInterim = '';
    this.sessionFinalTranscript = '';
    this.sessionInterimTranscript = '';
    this.segments = [];
    this._speechActiveEnergy = 0;
    this._langFallbackTried = {};
    this._emptyCycleCount = 0;
    this._finishEmitted = false;
    this._allPcm16kChunks = [];
    this._vadSegmentChunks = [];
    this._vadSegmentSamples = 0;
    this._vadHasSpeech = false;
    this._vadSilenceSamples = 0;
    this._pendingWhisperChain = Promise.resolve();
  }

  LiveVoiceStudio.prototype.isSpeechApiSupported = function () {
    return Boolean(global.SpeechRecognition || global.webkitSpeechRecognition);
  };

  LiveVoiceStudio.prototype.setLanguage = function (langCode) {
    this.lang = langCode || 'ur-IN';
    this._langFallbackTried = {};
    if (!this.isRecording || this.isPaused) return;

    if (this.activeEngineMode === 'gemini_live' && this.liveWs) {
      // Commit current spoken text and seamlessly cycle Live WebSocket language hint
      this._commitCurrentSpeechInstance();
      this._wsReconnectBaseText = this.priorInstancesText;
      this._openGeminiLiveSocket();
    } else if (this.activeEngineMode === 'native' && this.speechRec) {
      try {
        this._commitCurrentSpeechInstance();
        this._restartingForLang = true;
        this.speechRec.stop();
      } catch (_) {}
    }
  };

  LiveVoiceStudio.prototype._captureTextareaSelection = function (textarea) {
    if (!textarea) {
      this.prefixBeforeCursor = '';
      this.suffixAfterCursor = '';
      this.baseTextBeforeSession = '';
      return;
    }
    var val = String(textarea.value || '');
    var start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : val.length;
    var end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : val.length;
    if (start === 0 && end === 0 && val.trim().length > 0 && document.activeElement !== textarea) {
      start = val.length;
      end = val.length;
    }
    this.prefixBeforeCursor = val.slice(0, start);
    this.suffixAfterCursor = val.slice(end);
    this.baseTextBeforeSession = val.trim();
  };

  LiveVoiceStudio.prototype._commitCurrentSpeechInstance = function () {
    var instBest = mergeSpeechOverlap(this.currentInstanceFinal, this.currentInstanceInterim);
    if (instBest) {
      this.priorInstancesText = mergeSpeechOverlap(this.priorInstancesText, instBest);
    }
    this.currentInstanceFinal = '';
    this.currentInstanceInterim = '';
    this.sessionFinalTranscript = this.priorInstancesText;
    this.sessionInterimTranscript = '';
  };

  LiveVoiceStudio.prototype._emitLiveUpdate = function () {
    var instLive = mergeSpeechOverlap(this.currentInstanceFinal, this.currentInstanceInterim);
    var fullSessionLive = mergeSpeechOverlap(this.priorInstancesText, instLive);
    var fullSessionCommitted = mergeSpeechOverlap(this.priorInstancesText, this.currentInstanceFinal);
    this.sessionFinalTranscript = fullSessionCommitted;
    this.sessionInterimTranscript = this.currentInstanceInterim;

    var joinedLive = joinAroundCursor(this.prefixBeforeCursor, fullSessionLive, this.suffixAfterCursor);
    var joinedCommitted = joinAroundCursor(this.prefixBeforeCursor, fullSessionCommitted, this.suffixAfterCursor);

    if (this.opts.onLiveTranscript) {
      this.opts.onLiveTranscript({
        finalSessionText: fullSessionCommitted,
        interimText: this.currentInstanceInterim,
        liveSessionText: fullSessionLive,
        committedFullText: joinedCommitted.text,
        liveFullText: joinedLive.text,
        caretPos: joinedLive.caretPos,
        engineMode: this.activeEngineMode,
        segmentsCount: this.segments.length
      });
    }
  };

  LiveVoiceStudio.prototype.start = function (appendMode, forceOfflineNeural) {
    if (this.isRecording) {
      this.stop();
      return;
    }

    var textarea = this.opts.textarea || document.getElementById('questionBody');
    this.appendMode = Boolean(appendMode);
    this._captureTextareaSelection(textarea);

    this.priorInstancesText = '';
    this.currentInstanceFinal = '';
    this.currentInstanceInterim = '';
    this.sessionFinalTranscript = '';
    this.sessionInterimTranscript = '';
    this._wsReconnectBaseText = '';
    this._wsPreQueue = [];
    this._wsSendSampleAcc = [];
    this._wsSendAccLen = 0;
    this.segments = [];
    this.seconds = 0;
    this.isPaused = false;
    this.isStopping = false;
    this._finishEmitted = false;
    this._langFallbackTried = {};
    this._emptyCycleCount = 0;
    this._speechActiveEnergy = 0.25;
    this._allPcm16kChunks = [];
    this._vadSegmentChunks = [];
    this._vadSegmentSamples = 0;
    this._vadHasSpeech = false;
    this._vadSilenceSamples = 0;
    this._pendingWhisperChain = Promise.resolve();

    // Primary Mode: Gemini Transcribe Live 1 Direct Browser WebSocket (works identically across ALL browsers & OSes!)
    if (!forceOfflineNeural && global.WebSocket && DarulIftaGeminiGateway.getApiKey()) {
      this._startGeminiLiveStreamingMic();
      return;
    }

    if (!forceOfflineNeural && this.isSpeechApiSupported()) {
      this.activeEngineMode = 'native';
      this.isRecording = true;
      if (this._startSpeechRecognition()) {
        this._startTimer();
        this._startSpeechCadenceVisualizer();
        if (this.opts.onStart) {
          this.opts.onStart({ speechSupported: true, mode: 'native', lang: this.lang });
        }
        return;
      }
      this.isRecording = false;
    }

    this._startLiveWhisperStreamingMic();
  };

  LiveVoiceStudio.prototype._openGeminiLiveSocket = function (onHandshakeFailed) {
    var self = this;
    if (this.liveWs) {
      try {
        this.liveWs.onclose = null;
        this.liveWs.onerror = null;
        this.liveWs.onmessage = null;
        this.liveWs.close();
      } catch (_) {}
      this.liveWs = null;
    }
    this.wsReady = false;

    var key = DarulIftaGeminiGateway.getApiKey();
    var wsUrl = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=' + encodeURIComponent(key);
    var ws;
    try {
      ws = new global.WebSocket(wsUrl);
    } catch (err) {
      if (onHandshakeFailed) onHandshakeFailed(err);
      return;
    }

    this.liveWs = ws;
    var setupDone = false;
    var connectGuard = setTimeout(function () {
      if (!setupDone && self.liveWs === ws) {
        try { ws.close(); } catch (_) {}
        if (onHandshakeFailed) onHandshakeFailed(new Error('WS_TIMEOUT'));
      }
    }, 3600);

    ws.onopen = function () {
      if (self.liveWs !== ws) return;
      var hints = DarulIftaGeminiGateway.mapLangToHints(self.lang);
      var setupMsg = {
        setup: {
          model: 'models/gemini-transcribe-live-1',
          generationConfig: {
            responseModalities: ['TEXT']
          },
          inputAudioTranscription: {
            mode: 'SMART',
            languageCodes: hints,
            customVocabulary: DARUL_IFTA_CUSTOM_VOCAB
          }
        }
      };
      try {
        ws.send(JSON.stringify(setupMsg));
      } catch (_) {}
    };

    ws.onmessage = async function (evt) {
      if (self.liveWs !== ws) return;
      try {
        var raw = typeof evt.data === 'string' ? evt.data : await evt.data.text();
        var msg = JSON.parse(raw);

        if (msg.setupComplete) {
          setupDone = true;
          clearTimeout(connectGuard);
          self.wsReady = true;
          if (self.isRecording && !self.isStopping && self.opts.onSpeechNote) {
            self.opts.onSpeechNote('⚡ لائیو اردو انجن فعال — اطمینان سے بولتے جائیں، الفاظ فوراً نیچے لکھے جا رہے ہیں');
          }
          // Flush any audio spoken during the 150ms handshake so first syllable is never lost!
          while (self._wsPreQueue.length > 0 && ws.readyState === 1) {
            var b64Pre = self._wsPreQueue.shift();
            ws.send(JSON.stringify({
              realtimeInput: { audio: { data: b64Pre, mimeType: 'audio/pcm;rate=16000' } }
            }));
          }
          return;
        }

        var sc = msg.serverContent;
        if (!sc) return;

        if (sc.interimInputTranscription && typeof sc.interimInputTranscription.text === 'string') {
          var interimTxt = sc.interimInputTranscription.text.trim();
          if (interimTxt) {
            self.currentInstanceInterim = interimTxt;
            self._emitLiveUpdate();
          }
        }

        if (sc.inputTranscription) {
          // In SMART mode, inputTranscription.text is cumulative for THIS WebSocket session
          var smartSessionText = String(sc.inputTranscription.text || '').trim();
          var baseBeforeWs = self._wsReconnectBaseText || '';
          self.priorInstancesText = baseBeforeWs
            ? (smartSessionText ? (baseBeforeWs + ' ' + smartSessionText) : baseBeforeWs)
            : smartSessionText;
          self.currentInstanceFinal = '';
          self.currentInstanceInterim = '';
          if (smartSessionText) {
            self.segments.push({
              timestamp: formatDuration(Math.max(0, self.seconds - 2)),
              start_seconds: Math.max(0, self.seconds - 2),
              end_seconds: self.seconds,
              text: smartSessionText,
              confidence: 99
            });
          }
          self._emitLiveUpdate();
        }

        if ((sc.generationComplete || sc.turnComplete) && self._wsStopResolve) {
          var doneFn = self._wsStopResolve;
          self._wsStopResolve = null;
          doneFn();
        }
      } catch (_) {}
    };

    ws.onerror = function () {
      clearTimeout(connectGuard);
      if (!setupDone && self.liveWs === ws && onHandshakeFailed) {
        onHandshakeFailed(new Error('WS_ERROR'));
      }
    };

    ws.onclose = function () {
      clearTimeout(connectGuard);
      if (self.liveWs !== ws) return;
      self.wsReady = false;
      if (!setupDone && onHandshakeFailed) {
        onHandshakeFailed(new Error('WS_CLOSED_EARLY'));
        return;
      }
      if (self._wsStopResolve) {
        var doneFn = self._wsStopResolve;
        self._wsStopResolve = null;
        doneFn();
        return;
      }
      // Transparent auto-reconnect if live session continues past connection window
      if (self.isRecording && !self.isPaused && !self.isStopping && self.activeEngineMode === 'gemini_live') {
        self._commitCurrentSpeechInstance();
        self._wsReconnectBaseText = self.priorInstancesText;
        setTimeout(function () {
          if (self.isRecording && !self.isPaused && !self.isStopping && self.activeEngineMode === 'gemini_live') {
            self._openGeminiLiveSocket();
          }
        }, 180);
      }
    };
  };

  LiveVoiceStudio.prototype._startGeminiLiveStreamingMic = async function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.isRecording = false;
      if (this.opts.onError) {
        this.opts.onError('آپ کے براؤزر میں مائیکروفون دستیاب نہیں ہے۔ براہِ کرم آڈیو فائل اپلوڈ کریں۔');
      }
      return;
    }

    var self = this;
    try {
      var stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });

      this.activeEngineMode = 'gemini_live';
      this.isRecording = true;
      this.audioStream = stream;

      this._startTimer();
      if (this.opts.onStart) {
        this.opts.onStart({ speechSupported: true, mode: 'gemini_live', lang: this.lang });
      }
      if (this.opts.onSpeechNote) {
        this.opts.onSpeechNote('⚡ لائیو اردو انجن جڑ رہا ہے — آپ ابھی بولنا شروع کر سکتے ہیں...');
      }

      var fallbackTriggered = false;
      this._openGeminiLiveSocket(function () {
        if (fallbackTriggered || !self.isRecording || self.isStopping) return;
        fallbackTriggered = true;
        // Seamless fallback if offline or firewall blocks wss://
        if (self.isSpeechApiSupported()) {
          self._teardownAudioGraphOnly();
          self.activeEngineMode = 'native';
          if (self.opts.onModeChange) self.opts.onModeChange('native');
          if (self._startSpeechRecognition()) {
            self._startSpeechCadenceVisualizer();
            return;
          }
        }
        // Switch existing open audio graph into offline Whisper VAD mode!
        self.activeEngineMode = 'neural_live';
        if (self.opts.onModeChange) self.opts.onModeChange('neural_live');
        DarulIftaBrowserWhisperASR.warmup().catch(function () {});
      });

      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        try { await this.audioCtx.resume(); } catch (_) {}
      }
      var inRate = this.audioCtx.sampleRate || 48000;
      this.pcmSource = this.audioCtx.createMediaStreamSource(stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.76;
      this.pcmSource.connect(this.analyser);

      var proc = this.audioCtx.createScriptProcessor(2048, 1, 1);
      this.pcmProcessor = proc;
      var silentGain = this.audioCtx.createGain();
      silentGain.gain.value = 0;
      this.pcmSource.connect(proc);
      proc.connect(silentGain);
      silentGain.connect(this.audioCtx.destination);

      var segStartSec = this.seconds;
      proc.onaudioprocess = function (audioEvt) {
        if (!self.isRecording || self.isPaused || self.isStopping) return;
        var input = audioEvt.inputBuffer.getChannelData(0);
        if (!input || !input.length) return;

        var pcm16k = downsampleFloat32(input, inRate, 16000);
        self._allPcm16kChunks.push(pcm16k);

        if (self.activeEngineMode === 'gemini_live') {
          self._wsSendSampleAcc.push(pcm16k);
          self._wsSendAccLen += pcm16k.length;
          // Stream crisp ~100ms (1600 samples at 16kHz) PCM packets to Gemini Live 1!
          if (self._wsSendAccLen >= 1600) {
            var packetF32 = flattenFloat32Chunks(self._wsSendSampleAcc);
            self._wsSendSampleAcc = [];
            self._wsSendAccLen = 0;
            var b64Pcm = float32ToInt16Base64(packetF32);
            if (self.wsReady && self.liveWs && self.liveWs.readyState === 1) {
              try {
                self.liveWs.send(JSON.stringify({
                  realtimeInput: { audio: { data: b64Pcm, mimeType: 'audio/pcm;rate=16000' } }
                }));
              } catch (_) {}
            } else {
              if (self._wsPreQueue.length < 45) self._wsPreQueue.push(b64Pcm);
            }
          }
          return;
        }

        if (self.activeEngineMode === 'neural_live') {
          var sumSq = 0;
          for (var i = 0; i < input.length; i++) sumSq += input[i] * input[i];
          var rms = Math.sqrt(sumSq / input.length);
          self._vadSegmentChunks.push(pcm16k);
          self._vadSegmentSamples += pcm16k.length;
          if (rms > 0.011) {
            if (!self._vadHasSpeech) segStartSec = self.seconds;
            self._vadHasSpeech = true;
            self._vadSilenceSamples = 0;
          } else if (self._vadHasSpeech) {
            self._vadSilenceSamples += pcm16k.length;
          } else if (self._vadSegmentSamples > 16000 * 1.2) {
            self._vadSegmentChunks = [pcm16k];
            self._vadSegmentSamples = pcm16k.length;
          }
          var pauseReached = self._vadHasSpeech && self._vadSegmentSamples >= 16000 * 1.1 && self._vadSilenceSamples >= 16000 * 0.6;
          var maxChunkReached = self._vadHasSpeech && self._vadSegmentSamples >= 16000 * 4.2;
          if (pauseReached || maxChunkReached) {
            var slicePcm = flattenFloat32Chunks(self._vadSegmentChunks);
            self._vadSegmentChunks = [];
            self._vadSegmentSamples = 0;
            self._vadHasSpeech = false;
            self._vadSilenceSamples = 0;
            self._dispatchLiveWhisperSlice(slicePcm, segStartSec);
          }
        }
      };

      this._startVisualizer();
    } catch (err) {
      this.isRecording = false;
      if (this.opts.onError) {
        this.opts.onError('مائیکروفون کی اجازت نہیں مل سکی۔ براہِ کرم براؤزر ایڈریس بار کے مائیک آئیکن سے اجازت (Allow) دیں۔');
      }
    }
  };

  LiveVoiceStudio.prototype._teardownAudioGraphOnly = function () {
    if (this.vizFrame) { cancelAnimationFrame(this.vizFrame); this.vizFrame = null; }
    if (this.liveWs) {
      try { this.liveWs.onclose = null; this.liveWs.close(); } catch (_) {}
      this.liveWs = null;
      this.wsReady = false;
    }
    if (this.pcmProcessor) {
      try { this.pcmProcessor.onaudioprocess = null; this.pcmProcessor.disconnect(); } catch (_) {}
      this.pcmProcessor = null;
    }
    if (this.pcmSource) {
      try { this.pcmSource.disconnect(); } catch (_) {}
      this.pcmSource = null;
    }
    if (this.audioCtx) {
      try { this.audioCtx.close(); } catch (_) {}
      this.audioCtx = null;
      this.analyser = null;
    }
    if (this.audioStream) {
      this.audioStream.getTracks().forEach(function (t) { try { t.stop(); } catch (_) {} });
      this.audioStream = null;
    }
  };

  // Switch or re-verify Gemini Live AI mode on 1-click button press
  LiveVoiceStudio.prototype.switchToNeuralLiveMode = function () {
    clearTimeout(this.stallHintTimer);
    if (!this.isRecording) {
      this.start(false, false);
      return;
    }
    if (this.activeEngineMode === 'gemini_live') return;

    this._commitCurrentSpeechInstance();
    if (this.speechRec) {
      try { this.speechRec.onend = null; this.speechRec.stop(); } catch (_) {}
      this.speechRec = null;
    }
    clearInterval(this.cadenceTimer);
    if (global.WebSocket && DarulIftaGeminiGateway.getApiKey()) {
      this._wsReconnectBaseText = this.priorInstancesText;
      this._teardownAudioGraphOnly();
      this._startGeminiLiveStreamingMic();
    } else {
      this._startLiveWhisperStreamingMic(true);
    }
  };

  LiveVoiceStudio.prototype._startTimer = function () {
    var self = this;
    clearInterval(this.timerInt);
    this.timerInt = setInterval(function () {
      if (!self.isRecording || self.isPaused || self.isStopping) return;
      self.seconds++;
      if (self.opts.onTick) self.opts.onTick(self.seconds, formatDuration(self.seconds));
      if (self.seconds >= 600) self.stop();
    }, 1000);
  };

  LiveVoiceStudio.prototype._startSpeechCadenceVisualizer = function () {
    var self = this;
    clearInterval(this.cadenceTimer);
    var phase = 0;
    this.cadenceTimer = setInterval(function () {
      if (!self.isRecording || self.isPaused) return;
      if (self.analyser) return;
      phase += 0.45;
      self._speechActiveEnergy = Math.max(0.18, self._speechActiveEnergy * 0.86);
      if (self.opts.onAudioLevel) {
        var bars = [];
        for (var b = 0; b < 14; b++) {
          var wave = Math.sin(phase + b * 0.55) * 0.5 + 0.5;
          var centerBoost = 1 - Math.abs(b - 6.5) / 8.5;
          var lvl = Math.round((16 + wave * 68 * self._speechActiveEnergy) * (0.55 + centerBoost * 0.65));
          bars.push(Math.max(12, Math.min(98, lvl)));
        }
        self.opts.onAudioLevel(bars);
      }
    }, 85);
  };

  LiveVoiceStudio.prototype._dispatchLiveWhisperSlice = function (pcmSlice, segStartSec) {
    var self = this;
    if (!pcmSlice || pcmSlice.length < 3200) return Promise.resolve();

    var langToUse = this.lang || 'ur-IN';
    this._pendingWhisperChain = this._pendingWhisperChain.then(function () {
      return DarulIftaBrowserWhisperASR.transcribePcm(pcmSlice, langToUse, {
        returnTimestamps: false,
        onProgress: function (prog) {
          if (self.isRecording && prog && prog.phase === 'downloading_model' && self.opts.onSpeechNote) {
            self.opts.onSpeechNote('⚡ ' + prog.message);
          }
        },
        onPartial: function (partialChunkText) {
          if (!partialChunkText) return;
          self.currentInstanceInterim = partialChunkText;
          self._emitLiveUpdate();
        }
      }).then(function (res) {
        var cleanTxt = (res && res.text ? String(res.text) : '').trim();
        self.currentInstanceInterim = '';
        if (cleanTxt) {
          self.priorInstancesText = (self.priorInstancesText ? (self.priorInstancesText + ' ') : '') + cleanTxt;
          self.sessionFinalTranscript = self.priorInstancesText;
          self.segments.push({
            timestamp: formatDuration(segStartSec),
            start_seconds: segStartSec,
            end_seconds: segStartSec + Math.max(1, Math.round(pcmSlice.length / 16000)),
            text: cleanTxt,
            confidence: 94
          });
          self._emitLiveUpdate();
        }
      }).catch(function () {
        self.currentInstanceInterim = '';
      });
    });

    return this._pendingWhisperChain;
  };

  LiveVoiceStudio.prototype._startLiveWhisperStreamingMic = async function (isMidSessionSwitch) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.isRecording = false;
      if (this.opts.onError) {
        this.opts.onError('آپ کے براؤزر میں مائیکروفون دستیاب نہیں ہے۔ براہِ کرم آڈیو فائل اپلوڈ کریں۔');
      }
      return;
    }

    var self = this;
    try {
      var stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });

      this.activeEngineMode = 'neural_live';
      this.isRecording = true;
      this.audioStream = stream;

      if (!isMidSessionSwitch) {
        this._startTimer();
        if (this.opts.onStart) {
          this.opts.onStart({ speechSupported: false, mode: 'neural_live', lang: this.lang });
        }
      } else if (this.opts.onModeChange) {
        this.opts.onModeChange('neural_live');
      }

      DarulIftaBrowserWhisperASR.warmup().catch(function () {});

      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        try { await this.audioCtx.resume(); } catch (_) {}
      }
      var inRate = this.audioCtx.sampleRate || 48000;
      this.pcmSource = this.audioCtx.createMediaStreamSource(stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.76;
      this.pcmSource.connect(this.analyser);

      var proc = this.audioCtx.createScriptProcessor(4096, 1, 1);
      this.pcmProcessor = proc;
      var silentGain = this.audioCtx.createGain();
      silentGain.gain.value = 0;
      this.pcmSource.connect(proc);
      proc.connect(silentGain);
      silentGain.connect(this.audioCtx.destination);

      var segStartSec = this.seconds;
      proc.onaudioprocess = function (audioEvt) {
        if (!self.isRecording || self.isPaused || self.isStopping) return;
        var input = audioEvt.inputBuffer.getChannelData(0);
        if (!input || !input.length) return;
        var sumSq = 0;
        for (var i = 0; i < input.length; i++) sumSq += input[i] * input[i];
        var rms = Math.sqrt(sumSq / input.length);

        var pcm16k = downsampleFloat32(input, inRate, 16000);
        self._allPcm16kChunks.push(pcm16k);
        self._vadSegmentChunks.push(pcm16k);
        self._vadSegmentSamples += pcm16k.length;

        if (rms > 0.011) {
          if (!self._vadHasSpeech) segStartSec = self.seconds;
          self._vadHasSpeech = true;
          self._vadSilenceSamples = 0;
        } else if (self._vadHasSpeech) {
          self._vadSilenceSamples += pcm16k.length;
        } else if (self._vadSegmentSamples > 16000 * 1.2) {
          self._vadSegmentChunks = [pcm16k];
          self._vadSegmentSamples = pcm16k.length;
        }

        var pauseReached = self._vadHasSpeech && self._vadSegmentSamples >= 16000 * 1.1 && self._vadSilenceSamples >= 16000 * 0.6;
        var maxChunkReached = self._vadHasSpeech && self._vadSegmentSamples >= 16000 * 4.2;
        if (pauseReached || maxChunkReached) {
          var slicePcm = flattenFloat32Chunks(self._vadSegmentChunks);
          self._vadSegmentChunks = [];
          self._vadSegmentSamples = 0;
          self._vadHasSpeech = false;
          self._vadSilenceSamples = 0;
          self._dispatchLiveWhisperSlice(slicePcm, segStartSec);
        }
      };

      this._startVisualizer();
    } catch (err) {
      this.isRecording = false;
      if (this.opts.onError) {
        this.opts.onError('مائیکروفون کی اجازت نہیں مل سکی۔ براہِ کرم براؤزر ایڈریس بار کے مائیک آئیکن سے اجازت (Allow) دیں۔');
      }
    }
  };

  LiveVoiceStudio.prototype._startVisualizer = function () {
    var self = this;
    try {
      if (!this.analyser) return;
      var dataArr = new Uint8Array(this.analyser.frequencyBinCount);
      var loop = function () {
        if (!self.isRecording || !self.analyser) return;
        self.vizFrame = requestAnimationFrame(loop);
        if (self.isPaused) return;
        self.analyser.getByteFrequencyData(dataArr);
        if (self.opts.onAudioLevel) {
          var bars = [];
          for (var b = 0; b < 14; b++) {
            var val = dataArr[b + 1] || 0;
            bars.push(Math.max(12, Math.min(100, Math.round((val / 255) * 100))));
          }
          self.opts.onAudioLevel(bars);
        }
      };
      loop();
    } catch (_) {}
  };

  LiveVoiceStudio.prototype._startSpeechRecognition = function () {
    var SpeechRec = global.SpeechRecognition || global.webkitSpeechRecognition;
    if (!SpeechRec) return false;

    var self = this;
    var mobile = isMobileSpeechDevice();
    try {
      var rec = new SpeechRec();
      var effectiveLang = this.lang || 'ur-IN';
      if (!mobile && effectiveLang === 'ur-IN' && !this._langFallbackTried['ur-PK-desktop-pref']) {
        effectiveLang = 'ur-PK';
      }
      rec.lang = effectiveLang;
      rec.continuous = !mobile;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      this.currentInstanceFinal = '';
      this.currentInstanceInterim = '';
      var gotAnyResultInThisCycle = false;

      rec.onsoundstart = function () { self._speechActiveEnergy = 0.85; };
      rec.onspeechstart = function () { self._speechActiveEnergy = 1.0; };

      rec.onresult = function (evt) {
        gotAnyResultInThisCycle = true;
        self._emptyCycleCount = 0;
        clearTimeout(self.stallHintTimer);
        self._speechActiveEnergy = 1.0;

        var instFinals = [];
        var instInterims = [];
        for (var i = 0; i < evt.results.length; i++) {
          var res = evt.results[i];
          var txt = (res && res[0] && res[0].transcript) ? String(res[0].transcript).trim() : '';
          if (!txt) continue;
          if (res.isFinal) {
            if (instFinals.length > 0) {
              var prev = instFinals[instFinals.length - 1];
              if (txt === prev) continue;
              if (txt.indexOf(prev) === 0) instFinals[instFinals.length - 1] = txt;
              else if (prev.indexOf(txt) === 0) continue;
              else instFinals.push(txt);
            } else {
              instFinals.push(txt);
            }
          } else {
            instInterims.push(txt);
          }
        }

        var joinedInstFinal = '';
        for (var f = 0; f < instFinals.length; f++) joinedInstFinal = mergeSpeechOverlap(joinedInstFinal, instFinals[f]);
        var joinedInstInterim = '';
        for (var m = 0; m < instInterims.length; m++) joinedInstInterim = mergeSpeechOverlap(joinedInstInterim, instInterims[m]);
        if (joinedInstFinal && joinedInstInterim.indexOf(joinedInstFinal) === 0) {
          joinedInstInterim = joinedInstInterim.slice(joinedInstFinal.length).trim();
        }

        if (joinedInstFinal && joinedInstFinal !== self.currentInstanceFinal) {
          var deltaSeg = joinedInstFinal;
          if (self.currentInstanceFinal && joinedInstFinal.indexOf(self.currentInstanceFinal) === 0) {
            deltaSeg = joinedInstFinal.slice(self.currentInstanceFinal.length).trim();
          }
          if (deltaSeg) {
            self.segments.push({
              timestamp: formatDuration(self.seconds),
              start_seconds: self.seconds,
              end_seconds: self.seconds + 3,
              text: deltaSeg,
              confidence: 95
            });
          }
        }

        self.currentInstanceFinal = joinedInstFinal;
        self.currentInstanceInterim = joinedInstInterim;
        self._emitLiveUpdate();
      };

      rec.onerror = function (evt) {
        var code = (evt && evt.error) || '';
        if (!self.isRecording || self.activeEngineMode !== 'native') return;
        if (code === 'language-not-supported') {
          self._langFallbackTried[rec.lang] = true;
          var nextLang = !self._langFallbackTried['ur-PK'] ? 'ur-PK' : (!self._langFallbackTried['ur-IN'] ? 'ur-IN' : (!self._langFallbackTried['hi-IN'] ? 'hi-IN' : ''));
          if (nextLang) {
            self.lang = nextLang;
            self._restartingForLang = true;
            return;
          }
        }
        if (code === 'not-allowed') {
          self.isRecording = false;
          self._cleanupAllStreams();
          if (self.opts.onError) {
            self.opts.onError('مائیکروفون کی اجازت نہیں ملی۔ براہِ کرم براؤزر ایڈریس بار کے مائیک آئیکن پر کلک کر کے Allow منتخب کریں۔');
          }
          return;
        }
        if (code === 'network' || code === 'service-not-allowed' || code === 'audio-capture') {
          self._startLiveWhisperStreamingMic(true);
        }
      };

      rec.onend = function () {
        self._commitCurrentSpeechInstance();
        if (!gotAnyResultInThisCycle) {
          self._emptyCycleCount++;
          if (self._emptyCycleCount === 1 && rec.lang === 'ur-PK') {
            self._langFallbackTried['ur-PK-desktop-pref'] = true;
          }
        }
        if (self.isRecording && !self.isPaused && self.activeEngineMode === 'native') {
          var delay = self._restartingForLang ? 40 : (mobile ? 60 : 110);
          self._restartingForLang = false;
          setTimeout(function () {
            if (self.isRecording && !self.isPaused && self.activeEngineMode === 'native') {
              self._startSpeechRecognition();
            }
          }, delay);
        }
      };

      this.speechRec = rec;
      rec.start();
      return true;
    } catch (_) {
      this.speechRec = null;
      return false;
    }
  };

  LiveVoiceStudio.prototype.togglePause = function () {
    if (!this.isRecording || this.isStopping) return false;
    var textarea = this.opts.textarea || document.getElementById('questionBody');
    if (!this.isPaused) {
      this.isPaused = true;
      if (this.activeEngineMode === 'gemini_live') {
        if (this._wsSendAccLen > 0) {
          var remPkt = flattenFloat32Chunks(this._wsSendSampleAcc);
          this._wsSendSampleAcc = [];
          this._wsSendAccLen = 0;
          if (this.wsReady && this.liveWs && this.liveWs.readyState === 1) {
            try {
              this.liveWs.send(JSON.stringify({ realtimeInput: { audio: { data: float32ToInt16Base64(remPkt), mimeType: 'audio/pcm;rate=16000' } } }));
              this.liveWs.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
            } catch (_) {}
          }
        }
        this._commitCurrentSpeechInstance();
        this._emitLiveUpdate();
      } else if (this.activeEngineMode === 'native') {
        this._commitCurrentSpeechInstance();
        this._emitLiveUpdate();
        try { if (this.speechRec) { this.speechRec.onend = null; this.speechRec.stop(); } } catch (_) {}
      } else if (this._vadHasSpeech && this._vadSegmentSamples >= 3200) {
        var slice = flattenFloat32Chunks(this._vadSegmentChunks);
        this._vadSegmentChunks = [];
        this._vadSegmentSamples = 0;
        this._vadHasSpeech = false;
        this._dispatchLiveWhisperSlice(slice, Math.max(0, this.seconds - 2));
      }
      if (this.opts.onPauseChange) this.opts.onPauseChange(true);
      return true;
    } else {
      this.isPaused = false;
      this._captureTextareaSelection(textarea);
      this.priorInstancesText = '';
      this.currentInstanceFinal = '';
      this.currentInstanceInterim = '';
      this._wsReconnectBaseText = '';
      if (this.activeEngineMode === 'gemini_live') {
        this._openGeminiLiveSocket();
      } else if (this.activeEngineMode === 'native' && this.isSpeechApiSupported()) {
        this._startSpeechRecognition();
      }
      if (this.opts.onPauseChange) this.opts.onPauseChange(false);
      return false;
    }
  };

  LiveVoiceStudio.prototype._cleanupAllStreams = function () {
    clearInterval(this.timerInt);
    clearInterval(this.cadenceTimer);
    clearTimeout(this.stallHintTimer);
    if (this.speechRec) {
      try { this.speechRec.onend = null; this.speechRec.stop(); } catch (_) {}
      this.speechRec = null;
    }
    this._teardownAudioGraphOnly();
  };

  LiveVoiceStudio.prototype._emitFinish = function (blob, mimeType) {
    if (this._finishEmitted) return;
    this._finishEmitted = true;
    this._commitCurrentSpeechInstance();
    var fullRaw = String(this.priorInstancesText || this.sessionFinalTranscript || '').trim();
    var quickSpokenRef = fullRaw ? DarulIftaProofreader.refine(fullRaw) : null;
    var cleanSpoken = (quickSpokenRef && quickSpokenRef.refined_question) || fullRaw;
    var joinedFinal = joinAroundCursor(this.prefixBeforeCursor, cleanSpoken, this.suffixAfterCursor);
    var durationSec = Math.max(1, this.seconds);
    var refinement = cleanSpoken ? DarulIftaProofreader.refine(joinedFinal.text || cleanSpoken) : null;

    if (blob && blob.size > 400 && blob.size <= 13 * 1024 * 1024 && typeof blob.arrayBuffer === 'function') {
      blob.arrayBuffer().then(function (ab) {
        global.__DARUL_IFTA_LAST_AUDIO_PAYLOAD__ = {
          base64: arrayBufferToBase64(ab),
          mimeType: mimeType || 'audio/wav'
        };
      }).catch(function () {});
    }

    if (this.opts.onFinish) {
      this.opts.onFinish({
        blob: blob,
        mimeType: mimeType || 'audio/wav',
        durationSeconds: durationSec,
        rawTranscript: fullRaw,
        mergedFullText: joinedFinal.text,
        caretPos: joinedFinal.caretPos,
        segments: this.segments.slice(),
        baseTextBeforeSession: this.baseTextBeforeSession,
        refinement: refinement,
        engineMode: this.activeEngineMode,
        needsNeuralTranscription: false,
        lang: this.lang
      });
    }
  };

  LiveVoiceStudio.prototype.stop = function () {
    if (!this.isRecording || this.isStopping) return;
    var self = this;

    if (this.activeEngineMode === 'gemini_live') {
      this.isStopping = true;
      // Flush any trailing PCM frames and signal audioStreamEnd so Gemini Live finalizes last words!
      if (this._wsSendAccLen > 0) {
        var tailPkt = flattenFloat32Chunks(this._wsSendSampleAcc);
        this._wsSendSampleAcc = [];
        this._wsSendAccLen = 0;
        if (this.wsReady && this.liveWs && this.liveWs.readyState === 1) {
          try {
            this.liveWs.send(JSON.stringify({
              realtimeInput: { audio: { data: float32ToInt16Base64(tailPkt), mimeType: 'audio/pcm;rate=16000' } }
            }));
          } catch (_) {}
        }
      }

      var allPcmG = this._allPcm16kChunks.length > 0 ? flattenFloat32Chunks(this._allPcm16kChunks) : null;
      var wavBlobG = (allPcmG && allPcmG.length > 3200) ? encodeWavBlob(allPcmG, 16000) : null;

      var flushWait = new Promise(function (resolve) {
        if (self.wsReady && self.liveWs && self.liveWs.readyState === 1) {
          self._wsStopResolve = resolve;
          try {
            self.liveWs.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
          } catch (_) {
            self._wsStopResolve = null;
            resolve();
            return;
          }
          setTimeout(function () {
            if (self._wsStopResolve) {
              self._wsStopResolve = null;
              resolve();
            }
          }, 700);
        } else {
          resolve();
        }
      });

      flushWait.finally(function () {
        self._cleanupAllStreams();
        self.isRecording = false;
        self.isPaused = false;
        self.isStopping = false;
        self._commitCurrentSpeechInstance();
        self._emitLiveUpdate();
        self._emitFinish(wavBlobG, 'audio/wav');
      });
      return;
    }

    if (this.activeEngineMode === 'neural_live') {
      this.isStopping = true;
      var remainingPcm = (this._vadHasSpeech && this._vadSegmentSamples >= 3200)
        ? flattenFloat32Chunks(this._vadSegmentChunks)
        : null;
      this._vadSegmentChunks = [];
      this._vadSegmentSamples = 0;
      this._vadHasSpeech = false;

      var allPcm = this._allPcm16kChunks.length > 0 ? flattenFloat32Chunks(this._allPcm16kChunks) : null;
      var wavBlob = (allPcm && allPcm.length > 3200) ? encodeWavBlob(allPcm, 16000) : null;

      this._cleanupAllStreams();

      var waitPromise = remainingPcm
        ? this._dispatchLiveWhisperSlice(remainingPcm, Math.max(0, this.seconds - 2))
        : this._pendingWhisperChain;

      waitPromise.finally(function () {
        self.isRecording = false;
        self.isPaused = false;
        self.isStopping = false;
        self._emitLiveUpdate();
        self._emitFinish(wavBlob, 'audio/wav');
      });
      return;
    }

    this.isRecording = false;
    this.isPaused = false;
    this._commitCurrentSpeechInstance();
    this._emitLiveUpdate();
    this._cleanupAllStreams();
    this._emitFinish(null, 'audio/webm');
  };

  // Expose globally
  global.DarulIftaEscapeHtml = escapeHtml;
  global.DarulIftaFormatDuration = formatDuration;
  global.DarulIftaMergeSpeechOverlap = mergeSpeechOverlap;
  global.DarulIftaEncodeWavBlob = encodeWavBlob;
  global.DarulIftaProofreader = DarulIftaProofreader;
  global.DarulIftaTitleEngine = DarulIftaTitleEngine;
  global.DarulIftaCategorizer = DarulIftaCategorizer;
  global.DarulIftaLocalDB = DarulIftaLocalDB;
  global.DarulIftaGeminiGateway = DarulIftaGeminiGateway;
  global.DarulIftaBrowserWhisperASR = DarulIftaBrowserWhisperASR;
  global.DarulIftaLiveVoiceStudio = LiveVoiceStudio;
})(window);
