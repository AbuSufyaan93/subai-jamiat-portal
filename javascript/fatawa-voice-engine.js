/**
 * Darul Ifta — Unified Voice-to-Text Studio, Semantic Urdu Proofreader,
 * Scholarly Title Synthesizer, Auto-Categorizer & Hybrid IndexedDB Store
 * Subai Jamiat Ahle Hadees Mumbai
 */
(function (global) {
  'use strict';

  if (global.__DARUL_IFTA_VOICE_ENGINE_LOADED__) return;
  global.__DARUL_IFTA_VOICE_ENGINE_LOADED__ = true;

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
    { pattern: /(?:ذکو[ۃتہ]|زکات|ذکات|زکوت|زکوۃ)(?=\s|$|[،۔؟])/gu, replace: 'زکوٰۃ', original: 'زکات / زکوۃ', corrected: 'زکوٰۃ', reason: 'معیاری شرعی املا: زکوٰۃ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /صدقہ\s+فطر|صدقے\s+فطر/gi, replace: 'صدقۂ فطر', original: 'صدقہ فطر', corrected: 'صدقۂ فطر', reason: 'فقہی اصطلاح: صدقۂ فطر', category: 'fiqh_term', confidence: 'high' },
    { pattern: /(?:طیمم|تیامم|تیموم)(?=\s|$|[،۔؟])/gu, replace: 'تیمم', original: 'طیمم', corrected: 'تیمم', reason: 'شرعی املا: تیمم', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:نماذ|نماس)(?=\s|$|[،۔؟])/gu, replace: 'نماز', original: 'نماذ / نماس', corrected: 'نماز', reason: 'شرعی املا: نماز', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:ووضو|وزو|وذو|وضوء)(?=\s|$|[،۔؟])/gu, replace: 'وضو', original: 'ووضو / وزو / وذو', corrected: 'وضو', reason: 'شرعی املا: وضو', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:گسل|غصل)(?=\s+(?:کرنا|کرنے|فرض|واجب|جنابت|کا|کی|کے|سے|میں))/gu, replace: 'غسل', original: 'گسل', corrected: 'غسل', reason: 'صوتی تصحیح: غسل', category: 'asr_context', confidence: 'very_high' },
    { pattern: /(?:حیز|ہیز|حیذ)(?=\s+(?:کی|کے|کا|میں|سے|آنا|آنے|حالت|ختم))/gu, replace: 'حیض', original: 'حیز / ہیز', corrected: 'حیض', reason: 'صوتی تصحیح: حیض', category: 'asr_context', confidence: 'very_high' },
    { pattern: /حالت\s+حیض/gi, replace: 'حالتِ حیض', original: 'حالت حیض', corrected: 'حالتِ حیض', reason: 'اردو اضافت: حالتِ حیض', category: 'izafat', confidence: 'high' },
    { pattern: /نفاث(?=\s+(?:کی|کے|کا|میں|سے|حالت|کا\s+خون))/gu, replace: 'نفاس', original: 'نفاث', corrected: 'نفاس', reason: 'صوتی تصحیح: نفاس', category: 'asr_context', confidence: 'very_high' },
    { pattern: /(?:روذہ|روذے)(?=\s|$|[،۔؟])/gu, replace: function (m) { return m === 'روذے' ? 'روزے' : 'روزہ'; }, original: 'روذہ / روذے', corrected: 'روزہ / روزے', reason: 'شرعی املا: روزہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:اتکاف|اعتقاف)(?=\s|$|[،۔؟])/gu, replace: 'اعتکاف', original: 'اتکاف', corrected: 'اعتکاف', reason: 'شرعی املا: اعتکاف', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:اکیکہ|عقیقا|عقیکہ)(?=\s|$|[،۔؟])/gu, replace: 'عقیقہ', original: 'اکیکہ', corrected: 'عقیقہ', reason: 'شرعی املا: عقیقہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:کربانی|قرمانی)(?=\s|$|[،۔؟])/gu, replace: 'قربانی', original: 'کربانی', corrected: 'قربانی', reason: 'صوتی تصحیح: قربانی', category: 'asr_context', confidence: 'very_high' },
    { pattern: /رکیہ\s+شرعیہ|رقیہ\s+شرعی(?![ہۃ])/gi, replace: 'رقیہ شرعیہ', original: 'رکیہ شرعیہ', corrected: 'رقیہ شرعیہ', reason: 'شرعی اصطلاح: رقیہ شرعیہ', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:تلاک|تلاق|طلاک)(?=\s|$|[،۔؟])/gu, replace: 'طلاق', original: 'تلاک / تلاق / طلاک', corrected: 'طلاق', reason: 'شرعی املا: طلاق', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:نکاہ)(?=\s|$|[،۔؟])/gu, replace: 'نکاح', original: 'نکاہ', corrected: 'نکاح', reason: 'شرعی املا: نکاح', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:وراست|ورثت)(?=\s|$|[،۔؟])/gu, replace: 'وراثت', original: 'وراست', corrected: 'وراثت', reason: 'شرعی املا: وراثت', category: 'fiqh_term', confidence: 'very_high' },
    { pattern: /(?:وسیت|وصییت)(?=\s|$|[،۔؟])/gu, replace: 'وصیت', original: 'وسیت', corrected: 'وصیت', reason: 'شرعی املا: وصیت', category: 'fiqh_term', confidence: 'very_high' },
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
    { pattern: /مفتیان\s+کرام/g, replace: 'مفتیانِ کرام', original: 'مفتیان کرام', corrected: 'مفتیانِ کرام', reason: 'اردو اضافت و احترام', category: 'izafat', confidence: 'high' },
    { pattern: /مفتیان\s+عظام/g, replace: 'مفتیانِ عظام', original: 'مفتیان عظام', corrected: 'مفتیانِ عظام', reason: 'اردو اضافت و احترام', category: 'izafat', confidence: 'high' },
    { pattern: /براہ\s+کرم/g, replace: 'براہِ کرم', original: 'براہ کرم', corrected: 'براہِ کرم', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' },
    { pattern: /جزاک\s+اللہ\s+خیر(?!اً|ا)/g, replace: 'جزاک اللہ خیراً', original: 'جزاک اللہ خیر', corrected: 'جزاک اللہ خیراً', reason: 'دعائیہ املا', category: 'typography', confidence: 'high' },
    { pattern: /اہل\s+حدیث/g, replace: 'اہلِ حدیث', original: 'اہل حدیث', corrected: 'اہلِ حدیث', reason: 'اردو اضافت', category: 'izafat', confidence: 'high' }
  ];

  var SPOKEN_FILLERS = [
    'تو\\s+بھائی', 'ارے\\s+بھائی', 'دیکھیں\\s+جی', 'دیکھو\\s+جی', 'اچھا\\s+جی', 'تو\\s+جی',
    'جی\\s+تو', 'وہ\\s+کیا\\s+ہے\\s+نا', 'وہ\\s+کیا\\s+کہتے\\s+ہیں',
    'میں\\s+یہ\\s+کہہ\\s+رہا\\s+تھا\\s+کہ', 'بس\\s+یہ\\s+کہ\\s+جی',
    'مطلب\\s+یہ\\s+کہ\\s+جی', 'ہاں\\s+تو\\s+جی'
  ];

  var POLITE_UPGRADES = [
    { pattern: /(?:^|(?<=\s))یار\s+(?=مفتی|مولانا|شیخ|عالم|صاحب|بھائی|بتا|مجھے)/gu, replace: 'محترم ', original: 'یار', corrected: 'محترم', reason: 'مہذب و باوقار خطاب', category: 'politeness', confidence: 'very_high' },
    { pattern: /جواب\s+دو(?=$|[\s،۔؟!])/gu, replace: 'جواب عنایت فرمائیں', original: 'جواب دو', corrected: 'جواب عنایت فرمائیں', reason: 'مہذب و باوقار اسلوب', category: 'politeness', confidence: 'very_high' },
    { pattern: /بتا\s+دو(?=$|[\s،۔؟!])/gu, replace: 'رہنمائی فرمائیں', original: 'بتا دو', corrected: 'رہنمائی فرمائیں', reason: 'مہذب و باوقار اسلوب', category: 'politeness', confidence: 'very_high' },
    { pattern: /بتاؤ(?=$|[\s،۔؟!])/gu, replace: 'مطلع فرمائیں', original: 'بتاؤ', corrected: 'مطلع فرمائیں', reason: 'مہذب و باوقار اسلوب', category: 'politeness', confidence: 'very_high' },
    { pattern: /جلدی\s+جواب\s+(?:دینا|دو)/gu, replace: 'از راہِ کرم جلد جواب عنایت فرمائیں', original: 'جلدی جواب دینا/دو', corrected: 'از راہِ کرم جلد جواب عنایت فرمائیں', reason: 'مہذب درخواست', category: 'politeness', confidence: 'high' },
    { pattern: /ذرا\s+بتانا(?=$|[\s،۔؟!])/gu, replace: 'براہِ کرم رہنمائی فرمائیں', original: 'ذرا بتانا', corrected: 'براہِ کرم رہنمائی فرمائیں', reason: 'مہذب درخواست', category: 'politeness', confidence: 'high' }
  ];

  var DarulIftaProofreader = {
    detectLanguage: function (text) {
      if (!text) return 'اردو';
      var hasDev = /[\u0900-\u097F]/.test(text);
      var hasUr = /[ٹڈڑںےھپچژگک]/.test(text);
      var hasAr = /[\u0600-\u06FF]/.test(text);
      var hasEn = /[a-zA-Z]{3,}/.test(text);
      if (hasDev && !hasUr) return 'ہندی';
      if (!hasAr && hasEn) return 'انگریزی / رومن اردو';
      if (hasAr && !hasUr && /[\u064B-\u065F]|(?:هل\s+يجوز|ما\s+حكم|فضيلة\s+الشيخ)/.test(text)) return 'عربی';
      if (hasAr && hasEn) return 'اردو + انگریزی';
      return 'اردو';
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
        if (!/[؟?.!۔]$/.test(text)) {
          text += (/کیا|کیوں|کیسے|کب|کہاں|کتنا|کتنے|کون|حکم|جائز|درست|صحیح|کیسا|کیسی/i.test(text)) ? '؟' : '۔';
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

    createQuestion: function (payload, audioBlob) {
      var self = this;
      return self.getAllQuestions().then(function (all) {
        var maxId = all.reduce(function (mx, q) { return Math.max(mx, Number(q.id) || 0); }, 120);
        var nextId = maxId + 1;
        var qNum = 'Q-' + String(nextId).padStart(6, '0');
        var audioIdbKey = audioBlob ? ('audio_' + qNum + '_' + Date.now()) : '';

        var rawText = String(payload.raw_transcript || payload.original_transcript || payload.question || '').trim();
        var userFinalText = String(payload.question || payload.final_question || '').trim();
        var refObj = DarulIftaProofreader.refine(userFinalText || rawText);
        var refinedText = String(payload.refined_question || refObj.refined_question || userFinalText).trim();
        var politeText = String(payload.polite_formatted_question || refObj.polite_formatted_question || DarulIftaProofreader.formatPoliteDarulIftaQuestion(refinedText)).trim();
        var effectiveTitle = String(payload.final_title || payload.title || DarulIftaTitleEngine.synthesize(userFinalText || refinedText)).trim();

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
            detected_language: payload.detected_language || refObj.detected_language || 'اردو',
            confidence: 98,
            has_multiple_questions: Boolean(refObj.multiple_questions && refObj.multiple_questions.hasMultiple),
            multiple_questions_details: (refObj.multiple_questions && refObj.multiple_questions.details) || '',
            segments: payload.audio_segments || [],
            uploaded_at: new Date().toISOString()
          };
        }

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
          question: userFinalText || refinedText,
          original_question_text: userFinalText || rawText,
          raw_transcript: rawText,
          original_transcript: rawText,
          refined_question: refinedText,
          polished_transcript: refinedText,
          polite_formatted_question: politeText,
          final_question: userFinalText || refinedText,
          corrections: Array.isArray(payload.corrections) && payload.corrections.length ? payload.corrections : refObj.corrections,
          detected_language: payload.detected_language || refObj.detected_language || 'اردو',
          asked_by_name: String(payload.name || 'سائل').trim(),
          city: String(payload.city || 'ممبئی').trim(),
          whatsapp: String(payload.whatsapp || payload.phoneNo || '').trim(),
          phone_no: String(payload.whatsapp || payload.phoneNo || '').trim(),
          guest_email: String(payload.email || '').trim(),
          user_id: payload.user_id || null,
          audio: audioObj,
          attachments: Array.isArray(payload.attachments_meta) ? payload.attachments_meta : [],
          answer: '',
          mufti_name: '',
          reference_link: '',
          status: 'submitted',
          visibility: 'public',
          date: new Date().toLocaleDateString('en-GB'),
          created_at: new Date().toISOString(),
          audit_logs: [{ timestamp: new Date().toISOString(), action: 'submitted', changed_by: payload.name || 'سائل', details: audioObj ? 'صوتی و تحریری سوال موصول ہوا' : 'تحریری سوال موصول ہوا' }]
        };

        var saveStep = audioBlob ? saveBlobToIDB(audioIdbKey, audioBlob, { question_number: qNum }) : Promise.resolve(null);
        return saveStep.then(function () {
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
  // 5. LIVE VOICE-TO-TEXT STUDIO CONTROLLER (Antigravity-Inspired Live UX)
  // ═══════════════════════════════════════════════════════════════════════════
  function LiveVoiceStudio(opts) {
    this.opts = opts || {};
    this.isRecording = false;
    this.isPaused = false;
    this.appendMode = false;
    this.mediaRecorder = null;
    this.audioStream = null;
    this.audioChunks = [];
    this.audioCtx = null;
    this.analyser = null;
    this.vizFrame = null;
    this.speechRec = null;
    this.timerInt = null;
    this.seconds = 0;
    this.lang = 'ur-IN';
    this.baseTextBeforeSession = '';
    this.sessionFinalTranscript = '';
    this.sessionInterimTranscript = '';
    this.segments = [];
    this.lastFinalChunk = '';
    this.lastRawForUndo = '';
  }

  LiveVoiceStudio.prototype.isSpeechApiSupported = function () {
    return Boolean(global.SpeechRecognition || global.webkitSpeechRecognition);
  };

  LiveVoiceStudio.prototype.setLanguage = function (langCode) {
    this.lang = langCode || 'ur-IN';
    if (this.isRecording && !this.isPaused && this.speechRec) {
      try {
        this._restartingForLang = true;
        this.speechRec.lang = this.lang;
        this.speechRec.stop();
      } catch (_) {}
    }
  };

  LiveVoiceStudio.prototype.start = async function (appendMode) {
    if (this.isRecording) {
      this.stop();
      return;
    }

    var textarea = this.opts.textarea || document.getElementById('questionBody');
    this.appendMode = Boolean(appendMode);
    var existing = textarea ? textarea.value.trim() : '';
    this.baseTextBeforeSession = (this.appendMode || existing.length > 0) ? existing : '';
    this.sessionFinalTranscript = '';
    this.sessionInterimTranscript = '';
    this.segments = [];
    this.lastFinalChunk = '';
    this.seconds = 0;
    this.isPaused = false;

    // 1. Request microphone stream for BOTH live visualizer AND high-quality audio recording
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (this.opts.onError) this.opts.onError('آپ کے براؤزر میں مائیکروفون ریکارڈنگ کی سہولت دستیاب نہیں ہے۔ براہِ کرم آڈیو فائل اپلوڈ کریں یا کروم/ایج استعمال کریں۔');
      return;
    }

    try {
      this.audioStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch (err) {
      if (this.opts.onError) this.opts.onError('مائیکروفون کی اجازت نہیں مل سکی۔ براہِ کرم براؤزر کی سیٹنگز میں مائیکروفون آن کریں یا آڈیو فائل اپلوڈ کریں۔');
      return;
    }

    this.isRecording = true;
    this.audioChunks = [];

    // 2. Setup MediaRecorder (cross-browser mimeType)
    var mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
    var chosenMime = '';
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported) {
      for (var i = 0; i < mimeCandidates.length; i++) {
        if (MediaRecorder.isTypeSupported(mimeCandidates[i])) {
          chosenMime = mimeCandidates[i];
          break;
        }
      }
    }

    try {
      this.mediaRecorder = chosenMime ? new MediaRecorder(this.audioStream, { mimeType: chosenMime }) : new MediaRecorder(this.audioStream);
    } catch (_) {
      this.mediaRecorder = new MediaRecorder(this.audioStream);
    }
    this._mimeType = chosenMime || (this.mediaRecorder.mimeType || 'audio/webm');

    var self = this;
    this.mediaRecorder.ondataavailable = function (e) {
      if (e.data && e.data.size > 0) self.audioChunks.push(e.data);
    };

    this.mediaRecorder.onstop = function () {
      var blob = self.audioChunks.length > 0 ? new Blob(self.audioChunks, { type: self._mimeType }) : null;
      var fullRaw = self.sessionFinalTranscript.trim();
      var durationSec = Math.max(1, self.seconds);

      // Run instant local refinement + polite Darul Ifta formatting
      var refinement = fullRaw ? DarulIftaProofreader.refine(fullRaw) : null;
      if (self.opts.onFinish) {
        self.opts.onFinish({
          blob: blob,
          mimeType: self._mimeType,
          durationSeconds: durationSec,
          rawTranscript: fullRaw,
          segments: self.segments.slice(),
          baseTextBeforeSession: self.baseTextBeforeSession,
          refinement: refinement,
          lang: self.lang
        });
      }
    };

    this.mediaRecorder.start(250);

    // 3. Setup Live Web Audio Harmonic Visualizer
    this._startVisualizer();

    // 4. Start Live Speech Recognition with Continuous Auto-Restart Watchdog
    this._startSpeechRecognition();

    // 5. Start Timer (max 10 mins)
    clearInterval(this.timerInt);
    this.timerInt = setInterval(function () {
      if (!self.isRecording || self.isPaused) return;
      self.seconds++;
      if (self.opts.onTick) self.opts.onTick(self.seconds, formatDuration(self.seconds));
      if (self.seconds >= 600) self.stop();
    }, 1000);

    if (this.opts.onStart) {
      this.opts.onStart({ speechSupported: this.isSpeechApiSupported(), lang: this.lang });
    }
  };

  LiveVoiceStudio.prototype._startVisualizer = function () {
    var self = this;
    try {
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx || !this.audioStream) return;
      this.audioCtx = new AudioCtx();
      var src = this.audioCtx.createMediaStreamSource(this.audioStream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.78;
      src.connect(this.analyser);
      var dataArr = new Uint8Array(this.analyser.frequencyBinCount);

      var loop = function () {
        if (!self.isRecording) return;
        self.vizFrame = requestAnimationFrame(loop);
        if (self.isPaused || !self.analyser) return;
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
    if (!SpeechRec) return;

    var self = this;
    try {
      var rec = new SpeechRec();
      rec.lang = this.lang || 'ur-IN';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 2;

      rec.onresult = function (evt) {
        var interim = '';
        for (var i = evt.resultIndex; i < evt.results.length; i++) {
          var res = evt.results[i];
          var txt = (res[0] && res[0].transcript) ? res[0].transcript.trim() : '';
          if (!txt) continue;

          if (res.isFinal) {
            // Overlap deduplication against repeated Android/Chrome final chunks
            if (txt !== self.lastFinalChunk) {
              self.lastFinalChunk = txt;
              self.sessionFinalTranscript = (self.sessionFinalTranscript ? (self.sessionFinalTranscript + ' ') : '') + txt;
              self.segments.push({
                timestamp: formatDuration(self.seconds),
                start_seconds: self.seconds,
                end_seconds: self.seconds + 4,
                text: txt,
                confidence: Math.round(((res[0] && res[0].confidence) || 0.94) * 100)
              });
            }
          } else {
            interim += (interim ? ' ' : '') + txt;
          }
        }
        self.sessionInterimTranscript = interim;
        var combinedLive = [self.baseTextBeforeSession, self.sessionFinalTranscript, interim].filter(Boolean).join(self.baseTextBeforeSession ? '\n' : ' ').replace(/\s+\n/g, '\n').trim();
        var committedOnly = [self.baseTextBeforeSession, self.sessionFinalTranscript].filter(Boolean).join(self.baseTextBeforeSession ? '\n' : ' ').trim();

        if (self.opts.onLiveTranscript) {
          self.opts.onLiveTranscript({
            finalSessionText: self.sessionFinalTranscript,
            interimText: interim,
            committedFullText: committedOnly,
            liveFullText: combinedLive,
            segmentsCount: self.segments.length
          });
        }
      };

      rec.onerror = function (evt) {
        if (evt && (evt.error === 'not-allowed' || evt.error === 'service-not-allowed')) {
          if (self.opts.onSpeechNote) self.opts.onSpeechNote('اسپیچ ریکگنیشن کی اجازت نہیں ملی — آڈیو ریکارڈ ہو رہی ہے۔');
          return;
        }
        // Transient errors ('no-speech', 'network', 'aborted') handled gracefully by onend watchdog
      };

      rec.onend = function () {
        if (self.isRecording && !self.isPaused) {
          setTimeout(function () {
            if (self.isRecording && !self.isPaused) {
              self._startSpeechRecognition();
            }
          }, self._restartingForLang ? 80 : 180);
          self._restartingForLang = false;
        }
      };

      this.speechRec = rec;
      rec.start();
    } catch (_) {}
  };

  LiveVoiceStudio.prototype.togglePause = function () {
    if (!this.isRecording || !this.mediaRecorder) return false;
    if (!this.isPaused) {
      this.isPaused = true;
      try { if (this.mediaRecorder.state === 'recording') this.mediaRecorder.pause(); } catch (_) {}
      try { if (this.speechRec) this.speechRec.stop(); } catch (_) {}
      if (this.opts.onPauseChange) this.opts.onPauseChange(true);
      return true;
    } else {
      this.isPaused = false;
      try { if (this.mediaRecorder.state === 'paused') this.mediaRecorder.resume(); } catch (_) {}
      this._startSpeechRecognition();
      if (this.opts.onPauseChange) this.opts.onPauseChange(false);
      return false;
    }
  };

  LiveVoiceStudio.prototype.stop = function () {
    if (!this.isRecording) return;
    this.isRecording = false;
    this.isPaused = false;
    clearInterval(this.timerInt);
    if (this.vizFrame) { cancelAnimationFrame(this.vizFrame); this.vizFrame = null; }
    if (this.speechRec) {
      try { this.speechRec.onend = null; this.speechRec.stop(); } catch (_) {}
      this.speechRec = null;
    }
    if (this.audioCtx) {
      try { this.audioCtx.close(); } catch (_) {}
      this.audioCtx = null;
      this.analyser = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try { this.mediaRecorder.stop(); } catch (_) {}
    }
    if (this.audioStream) {
      this.audioStream.getTracks().forEach(function (t) { try { t.stop(); } catch (_) {} });
      this.audioStream = null;
    }
  };

  // Expose globally
  global.DarulIftaEscapeHtml = escapeHtml;
  global.DarulIftaFormatDuration = formatDuration;
  global.DarulIftaProofreader = DarulIftaProofreader;
  global.DarulIftaTitleEngine = DarulIftaTitleEngine;
  global.DarulIftaCategorizer = DarulIftaCategorizer;
  global.DarulIftaLocalDB = DarulIftaLocalDB;
  global.DarulIftaLiveVoiceStudio = LiveVoiceStudio;
})(window);
