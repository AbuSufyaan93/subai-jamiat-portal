/**
 * Dar-ul-Ifta Dedicated Neural Whisper Speech-to-Text Web Worker (v22)
 * Subai Jamiat Ahle Hadees Mumbai
 * - Runs 100% off the main UI thread (zero browser freeze!)
 * - Genuine WebGPU adapter+device probe with guaranteed WASM q8 fallback
 * - Explicit CDN wasmPaths so ONNX Runtime Web never 404s on GitHub Pages
 * - Real-time token-by-token Urdu word streaming via WhisperTextStreamer
 */

const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.2/dist/transformers.min.js';
const ONNX_WASM_DIST = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.2/dist/';
const WHISPER_MODEL_ID = 'onnx-community/whisper-base';

let transformersMod = null;
let transcriberPromise = null;
let activeBackend = 'wasm';

function mapLangToWhisper(langCode) {
  const lc = String(langCode || 'ur-IN').toLowerCase();
  if (lc.startsWith('ar')) return 'arabic';
  if (lc.startsWith('hi')) return 'hindi';
  if (lc.startsWith('en')) return 'english';
  return 'urdu';
}

async function probeWorkingWebGPU() {
  if (!self.navigator || !self.navigator.gpu) return false;
  try {
    const adapter = await self.navigator.gpu.requestAdapter();
    if (!adapter) return false;
    const device = await adapter.requestDevice();
    if (!device) return false;
    try { device.destroy(); } catch (_) {}
    return true;
  } catch (_) {
    return false;
  }
}

async function ensureTranscriber(reqId) {
  if (transcriberPromise) return transcriberPromise;

  transcriberPromise = (async () => {
    self.postMessage({
      id: reqId,
      type: 'progress',
      phase: 'loading_sdk',
      percent: 6,
      message: 'صوتی اے آئی انجن لوڈ ہو رہا ہے...'
    });

    transformersMod = await import(TRANSFORMERS_CDN);
    const { pipeline, env } = transformersMod;

    env.allowLocalModels = false;
    env.useBrowserCache = true;
    if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
      env.backends.onnx.wasm.wasmPaths = ONNX_WASM_DIST;
      if (typeof SharedArrayBuffer === 'undefined') {
        env.backends.onnx.wasm.numThreads = 1;
      }
    }

    const fileProgressMap = {};
    const onModelProgress = (p) => {
      if (!p) return;
      if (p.file && typeof p.progress === 'number') {
        fileProgressMap[p.file] = p.progress;
        const vals = Object.values(fileProgressMap);
        const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
        const pct = Math.max(10, Math.min(92, Math.round(avg)));
        self.postMessage({
          id: reqId,
          type: 'progress',
          phase: 'downloading_model',
          percent: pct,
          message: 'اردو صوتی ماڈل تیار ہو رہا ہے (' + pct + '%) — اگلی بار فوری چلے گا...'
        });
      }
    };

    const canUseWebGPU = await probeWorkingWebGPU();
    if (canUseWebGPU) {
      try {
        activeBackend = 'webgpu';
        const gpuPipe = await pipeline('automatic-speech-recognition', WHISPER_MODEL_ID, {
          dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
          device: 'webgpu',
          progress_callback: onModelProgress
        });
        self.postMessage({
          id: reqId,
          type: 'ready',
          backend: 'webgpu',
          percent: 94,
          message: 'تیز رفتار صوتی انجن تیار ہے — الفاظ تحریر ہو رہے ہیں...'
        });
        return gpuPipe;
      } catch (gpuErr) {
        // Clean fallback to guaranteed WASM q8
      }
    }

    activeBackend = 'wasm';
    const wasmPipe = await pipeline('automatic-speech-recognition', WHISPER_MODEL_ID, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: onModelProgress
    });
    self.postMessage({
      id: reqId,
      type: 'ready',
      backend: 'wasm',
      percent: 94,
      message: 'اردو صوتی انجن تیار ہے — الفاظ تحریر ہو رہے ہیں...'
    });
    return wasmPipe;
  })();

  transcriberPromise.catch(() => {
    transcriberPromise = null;
  });

  return transcriberPromise;
}

// Serialize transcription jobs cleanly so live mic rolling chunks execute in strict order
let jobQueue = Promise.resolve();

self.onmessage = (evt) => {
  const data = evt.data || {};
  const reqId = data.id || 'job_0';

  if (data.type === 'warmup') {
    ensureTranscriber(reqId)
      .then(() => self.postMessage({ id: reqId, type: 'warmup_done', backend: activeBackend }))
      .catch((err) => self.postMessage({ id: reqId, type: 'error', message: (err && err.message) || String(err) }));
    return;
  }

  if (data.type === 'transcribe') {
    jobQueue = jobQueue.then(async () => {
      try {
        const pcm = data.pcm instanceof Float32Array ? data.pcm : new Float32Array(data.pcm);
        const lang = mapLangToWhisper(data.lang);
        const pipe = await ensureTranscriber(reqId);

        const StreamerCls = transformersMod.WhisperTextStreamer || transformersMod.TextStreamer;
        let streamedText = '';
        let tokenCount = 0;

        let streamer = null;
        if (StreamerCls && pipe.tokenizer) {
          streamer = new StreamerCls(pipe.tokenizer, {
            skip_prompt: true,
            skip_special_tokens: true,
            callback_function: (piece) => {
              if (!piece) return;
              // Filter Whisper special timestamp tags if any leak through
              const cleanedPiece = String(piece).replace(/<\|[^|]+\|>/g, '');
              if (!cleanedPiece) return;
              streamedText += cleanedPiece;
              tokenCount++;
              self.postMessage({
                id: reqId,
                type: 'partial',
                token: cleanedPiece,
                textSoFar: streamedText.trim(),
                tokenCount
              });
            }
          });

          // Guard against Transformers.js 3.4.2 bug where initial <|0.00|> timestamp token after skip_prompt calls tokenizer.decode([])
          const origPut = streamer.put.bind(streamer);
          streamer.put = (value) => {
            if (!value || !value[0]) return;
            if (value[0].length === 1 && typeof streamer.timestamp_begin === 'number') {
              const tok = Number(value[0][0]);
              if (tok >= streamer.timestamp_begin && (!streamer.token_cache || streamer.token_cache.length === 0)) {
                const t = (tok - streamer.timestamp_begin) * (streamer.time_precision || 0.02);
                if (streamer.waiting_for_timestamp) {
                  if (typeof streamer.on_chunk_end === 'function') streamer.on_chunk_end(t);
                } else {
                  if (typeof streamer.on_chunk_start === 'function') streamer.on_chunk_start(t);
                }
                streamer.waiting_for_timestamp = !streamer.waiting_for_timestamp;
                if (streamer.next_tokens_are_prompt) streamer.next_tokens_are_prompt = false;
                return;
              }
            }
            if (value[0].length === 0 && (!streamer.token_cache || streamer.token_cache.length === 0)) {
              return;
            }
            return origPut(value);
          };
        }

        self.postMessage({
          id: reqId,
          type: 'progress',
          phase: 'transcribing',
          percent: 96,
          message: 'آڈیو سے الفاظ براہِ راست تحریر ہو رہے ہیں...'
        });

        function sanitizeWhisperLoops(str) {
          if (!str) return '';
          return String(str)
            .replace(/<\|[^|]+\|>/g, '')
            .replace(/([،,۔.!؟?\-])(?:\s*\1){2,}/g, '$1')
            .replace(/\b(\S+)(?:\s+\1){3,}/gu, '$1')
            .replace(/(.{2,10}?)\1{3,}/gu, '$1')
            .replace(/\s+/g, ' ')
            .trim();
        }

        const totalSec = pcm.length / 16000;
        const inferOpts = {
          language: lang,
          task: 'transcribe',
          chunk_length_s: totalSec > 26 ? 24 : 30,
          stride_length_s: totalSec > 26 ? 4 : 5,
          no_repeat_ngram_size: 3,
          repetition_penalty: 1.24,
          return_timestamps: Boolean(data.returnTimestamps)
        };
        if (streamer) {
          inferOpts.streamer = streamer;
        }

        const out = await pipe(pcm, inferOpts);
        const finalText = sanitizeWhisperLoops((out && out.text) || streamedText || '');

        const segments = [];
        if (out && Array.isArray(out.chunks)) {
          for (const ch of out.chunks) {
            const ts = Array.isArray(ch.timestamp) ? ch.timestamp : [0, 0];
            const st = Math.max(0, Math.round(Number(ts[0]) || 0));
            const en = Math.max(st + 1, Math.round(Number(ts[1]) || (st + 3)));
            const segTxt = sanitizeWhisperLoops(ch.text || '');
            if (segTxt) {
              const m = String(Math.floor(st / 60)).padStart(2, '0');
              const s = String(st % 60).padStart(2, '0');
              segments.push({
                timestamp: m + ':' + s,
                start_seconds: st,
                end_seconds: en,
                text: segTxt,
                confidence: 94
              });
            }
          }
        }

        self.postMessage({
          id: reqId,
          type: 'done',
          text: finalText,
          segments,
          durationSeconds: Math.max(1, Math.round(totalSec)),
          backend: activeBackend,
          language: lang
        });
      } catch (err) {
        self.postMessage({
          id: reqId,
          type: 'error',
          message: (err && err.message) || String(err)
        });
      }
    });
  }
};
