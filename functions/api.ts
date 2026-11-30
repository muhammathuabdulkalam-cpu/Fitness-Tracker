import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { buildCultReportFingerprint, parseCultSmartScalePdf } from './cultPdfParser.js';
import { buildDeterministicCultInsights, computeAuthoritativeRoadmap } from './nutritionEngine.js';

const PRIMARY_GEMINI_MODEL = 'gemini-3.1-flash-lite';
const FALLBACK_GEMINI_MODEL = 'gemini-3.8-flash';
const REQUEST_TIMEOUT_MS = 22000;

type ProviderName = 'ollama' | 'groq' | 'openrouter' | 'huggingface' | 'openai-compat' | 'gemini';

interface OpenAICompatConfig {
  provider: Exclude<ProviderName, 'ollama' | 'gemini'>;
  baseUrl: string;
  apiKey: string;
  textModel: string;
  visionModel: string;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: REQUEST_TIMEOUT_MS,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getOllamaConfig() {
  const baseUrl = (process.env.OLLAMA_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return null;
  return {
    provider: 'ollama' as const,
    baseUrl,
    textModel: (process.env.OLLAMA_MODEL || 'qwen2.5:7b').trim(),
    visionModel: (process.env.OLLAMA_VISION_MODEL || process.env.OLLAMA_MODEL || 'qwen2.5vl:7b').trim(),
  };
}

function getOpenAICompatConfigs(): OpenAICompatConfig[] {
  const configs: OpenAICompatConfig[] = [];

  if (process.env.OPENAI_COMPAT_BASE_URL && process.env.OPENAI_COMPAT_API_KEY) {
    configs.push({
      provider: 'openai-compat',
      baseUrl: process.env.OPENAI_COMPAT_BASE_URL.trim().replace(/\/+$/, ''),
      apiKey: process.env.OPENAI_COMPAT_API_KEY.trim(),
      textModel: (process.env.OPENAI_COMPAT_MODEL || 'llama-3.3-70b-versatile').trim(),
      visionModel: (
        process.env.OPENAI_COMPAT_VISION_MODEL ||
        process.env.OPENAI_COMPAT_MODEL ||
        'meta-llama/llama-4-scout-17b-16e-instruct'
      ).trim(),
    });
  }

  if (process.env.GROQ_API_KEY) {
    configs.push({
      provider: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: process.env.GROQ_API_KEY.trim(),
      textModel: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim(),
      visionModel: (process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct').trim(),
    });
  }

  if (process.env.OPENROUTER_API_KEY) {
    configs.push({
      provider: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: process.env.OPENROUTER_API_KEY.trim(),
      textModel: (process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free').trim(),
      visionModel: (process.env.OPENROUTER_VISION_MODEL || 'qwen/qwen2.5-vl-72b-instruct').trim(),
    });
  }

  if (process.env.HF_TOKEN) {
    configs.push({
      provider: 'huggingface',
      baseUrl: 'https://router.huggingface.co/v1',
      apiKey: process.env.HF_TOKEN.trim(),
      textModel: (process.env.HF_MODEL || 'Qwen/Qwen2.5-72B-Instruct').trim(),
      visionModel: (process.env.HF_VISION_MODEL || 'Qwen/Qwen2.5-VL-7B-Instruct').trim(),
    });
  }

  return configs;
}

function getConfiguredProviderSummary() {
  const ollama = getOllamaConfig();
  const openAICompat = getOpenAICompatConfigs();
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const activeProviders: string[] = [
    ...(ollama ? [`ollama (${ollama.textModel} / ${ollama.visionModel})`] : []),
    ...openAICompat.map((c) => `${c.provider} (${c.textModel})`),
    ...(hasGemini ? [`gemini (${PRIMARY_GEMINI_MODEL})`] : []),
  ];
  return {
    primaryProvider: activeProviders[0] ?? 'none',
    activeProviders,
    ollamaConfigured: Boolean(ollama),
    openSourceConfigured: Boolean(ollama || openAICompat.length > 0),
    hasGeminiKey: hasGemini,
  };
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status = (err as { status?: number })?.status;
  return (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    status === 404 ||
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('resource_exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('deadline expired') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('not found') ||
    msg.includes('not supported')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callOllamaGenerate(opts: {
  prompt: string;
  systemInstruction?: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  imageBase64?: string;
  jsonMode?: boolean;
}): Promise<{ text: string; modelUsed: string; provider: ProviderName }> {
  const cfg = getOllamaConfig();
  if (!cfg) {
    throw new Error('Ollama is not configured.');
  }
  const model = opts.imageBase64 ? cfg.visionModel : cfg.textModel;
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string; images?: string[] }> = [];

  if (opts.systemInstruction) {
    messages.push({ role: 'system', content: opts.systemInstruction });
  }
  if (opts.history) {
    for (const h of opts.history) {
      messages.push({
        role: h.role === 'model' ? 'assistant' : 'user',
        content: h.text,
      });
    }
  }
  messages.push({
    role: 'user',
    content: opts.prompt,
    ...(opts.imageBase64 ? { images: [opts.imageBase64] } : {}),
  });

  const res = await fetch(`${cfg.baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      ...(opts.jsonMode ? { format: 'json' } : {}),
      options: { temperature: opts.jsonMode ? 0.2 : 0.6 },
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Ollama (${res.status}): ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as { message?: { content?: string }; response?: string };
  const text = (data.message?.content ?? data.response ?? '').trim();
  if (!text) throw new Error('Ollama returned an empty response.');
  return { text, modelUsed: model, provider: 'ollama' };
}

async function callOpenAICompatGenerate(
  cfg: OpenAICompatConfig,
  opts: {
    prompt: string;
    systemInstruction?: string;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
    imageBase64?: string;
    imageMime?: string;
    jsonMode?: boolean;
  }
): Promise<{ text: string; modelUsed: string; provider: ProviderName }> {
  const model = opts.imageBase64 ? cfg.visionModel : cfg.textModel;
  const messages: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
  }> = [];

  if (opts.systemInstruction) {
    messages.push({ role: 'system', content: opts.systemInstruction });
  }
  if (opts.history) {
    for (const h of opts.history) {
      messages.push({
        role: h.role === 'model' ? 'assistant' : 'user',
        content: h.text,
      });
    }
  }

  if (opts.imageBase64) {
    const mime = opts.imageMime || 'image/jpeg';
    messages.push({
      role: 'user',
      content: [
        { type: 'image_url', image_url: { url: `data:${mime};base64,${opts.imageBase64}` } },
        { type: 'text', text: opts.prompt },
      ],
    });
  } else {
    messages.push({ role: 'user', content: opts.prompt });
  }

  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      model,
      messages,
      temperature: opts.jsonMode ? 0.2 : 0.6,
      ...(opts.jsonMode && !opts.imageBase64 ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${cfg.provider} (${res.status}): ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = (data.choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw new Error(`${cfg.provider} returned an empty response.`);
  return { text, modelUsed: model, provider: cfg.provider };
}

interface GroundingSource {
  title: string;
  uri: string;
}

function extractGroundingSources(response: {
  candidates?: Array<{
    groundingMetadata?: {
      groundingChunks?: Array<{
        web?: { uri?: string; title?: string };
      }>;
    };
  }>;
}): GroundingSource[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      sources.push({
        uri,
        title: title || new URL(uri).hostname,
      });
    }
  }
  return sources.slice(0, 6);
}

/**
 * Unified AI runner across:
 * 1. Ollama (if OLLAMA_BASE_URL is set, for non-PDF inputs)
 * 2. Open-source OpenAI-compatible providers (Groq / OpenRouter / HuggingFace / custom)
 * 3. Fast Gemini (`gemini-3.1-flash-lite` primary, `gemini-3.8-flash` fallback) with timeout & 504 retry
 */
async function runUnifiedAI(opts: {
  prompt: string;
  systemInstruction?: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  inlineData?: { mimeType: string; data: string };
  jsonMode?: boolean;
  wantsSearch?: boolean;
  geminiSchema?: Record<string, unknown>;
}): Promise<{ text: string; sources: GroundingSource[]; modelUsed: string; provider: ProviderName }> {
  const errors: string[] = [];
  const isPdf = opts.inlineData?.mimeType === 'application/pdf';
  const imageBase64 = !isPdf ? opts.inlineData?.data : undefined;
  const imageMime = !isPdf ? opts.inlineData?.mimeType : undefined;

  // 1. Try Ollama if configured (text + images)
  if (!isPdf && getOllamaConfig()) {
    try {
      const out = await callOllamaGenerate({
        prompt: opts.prompt,
        systemInstruction: opts.systemInstruction,
        history: opts.history,
        imageBase64,
        jsonMode: opts.jsonMode,
      });
      return { ...out, sources: [] };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  // 2. Try configured open-source cloud providers (Groq / OpenRouter / HuggingFace / OpenAI-compat)
  if (!isPdf) {
    for (const cfg of getOpenAICompatConfigs()) {
      try {
        const out = await callOpenAICompatGenerate(cfg, {
          prompt: opts.prompt,
          systemInstruction: opts.systemInstruction,
          history: opts.history,
          imageBase64,
          imageMime,
          jsonMode: opts.jsonMode,
        });
        return { ...out, sources: [] };
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
  }

  // 3. Fast Gemini fallback (using gemini-3.1-flash-lite first to avoid 504 DEADLINE_EXCEEDED)
  const ai = getGeminiClient();
  if (!ai) {
    const detail = errors.length > 0 ? ` Provider errors: ${errors.join(' | ')}` : '';
    throw new Error(
      `No AI provider is configured or reachable. Add OLLAMA_BASE_URL, GROQ_API_KEY, OPENROUTER_API_KEY, or GEMINI_API_KEY.${detail}`
    );
  }

  const searchEnabled = Boolean(opts.wantsSearch) && process.env.GEMINI_SEARCH_ENABLED === 'true';
  const attempts: Array<{ model: string; useSearch: boolean; delayMs: number }> = searchEnabled
    ? [
        { model: PRIMARY_GEMINI_MODEL, useSearch: true, delayMs: 0 },
        { model: PRIMARY_GEMINI_MODEL, useSearch: false, delayMs: 0 },
        { model: FALLBACK_GEMINI_MODEL, useSearch: false, delayMs: 300 },
      ]
    : [
        { model: PRIMARY_GEMINI_MODEL, useSearch: false, delayMs: 0 },
        { model: FALLBACK_GEMINI_MODEL, useSearch: false, delayMs: 300 },
        { model: PRIMARY_GEMINI_MODEL, useSearch: false, delayMs: 700 },
      ];

  let lastGeminiErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      let response;
      if (opts.history && !opts.inlineData) {
        const chat = ai.chats.create({
          model: attempt.model,
          history: opts.history.map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
          config: {
            ...(opts.systemInstruction ? { systemInstruction: opts.systemInstruction } : {}),
            ...(attempt.useSearch ? { tools: [{ googleSearch: {} }] } : {}),
          },
        });
        response = await chat.sendMessage({ message: opts.prompt });
      } else {
        const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
        if (opts.inlineData) {
          parts.push({ inlineData: opts.inlineData });
        }
        parts.push({ text: opts.prompt });
        response = await ai.models.generateContent({
          model: attempt.model,
          contents: { parts },
          config: {
            ...(opts.systemInstruction ? { systemInstruction: opts.systemInstruction } : {}),
            temperature: opts.jsonMode ? 0.2 : 0.6,
            ...(attempt.useSearch
              ? { tools: [{ googleSearch: {} }] }
              : opts.jsonMode
              ? {
                  responseMimeType: 'application/json',
                  ...(opts.geminiSchema ? { responseSchema: opts.geminiSchema } : {}),
                }
              : {}),
          },
        });
      }

      const text = (response.text ?? '').trim();
      if (!text) {
        throw new Error(`Gemini (${attempt.model}) returned empty output.`);
      }
      return {
        text,
        sources: extractGroundingSources(response),
        modelUsed: attempt.model,
        provider: 'gemini',
      };
    } catch (err) {
      lastGeminiErr = err;
      if (!isRetryableGeminiError(err) && !attempt.useSearch) {
        throw err;
      }
    }
  }

  throw lastGeminiErr;
}

// Short in-memory cache for repeated text-only food nutrition queries (15 min TTL)
const foodQueryCache = new Map<string, { expiresAt: number; payload: unknown }>();

function detectMimeTypeFromBase64(base64: string, fallbackMime?: string, fileName?: string): string {
  const trimmed = base64.trim();
  if (trimmed.startsWith('JVBERi')) return 'application/pdf';
  if (trimmed.startsWith('iVBORw0KGgo')) return 'image/png';
  if (trimmed.startsWith('/9j/')) return 'image/jpeg';
  if (trimmed.startsWith('UklGR')) return 'image/webp';
  if (fileName && fileName.toLowerCase().endsWith('.pdf')) return 'application/pdf';
  if (fallbackMime && fallbackMime !== 'application/octet-stream') return fallbackMime;
  return 'image/jpeg';
}

function safeParseJson<T>(rawText: string, fallback: T): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    if (startObj !== -1 && endObj > startObj) {
      try {
        return JSON.parse(cleaned.slice(startObj, endObj + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

function formatAIError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('No AI provider is configured')) {
    return { status: 503, message: msg };
  }
  if (msg.includes('API_KEY_INVALID') || /invalid api key|api key.*invalid/i.test(msg)) {
    return {
      status: 403,
      message: 'AI API key was rejected. Please verify your key in .env or Render Environment Variables.',
    };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'AI provider rejected this request. Check that your API key has permission for the selected model.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'AI rate limit reached. Please wait a few seconds or configure GROQ_API_KEY / OLLAMA_BASE_URL.',
    };
  }
  if (msg.includes('504') || msg.toLowerCase().includes('deadline') || msg.toLowerCase().includes('timeout')) {
    return {
      status: 504,
      message: 'AI model timed out. Try again or configure a faster provider (Groq / OpenRouter / Ollama).',
    };
  }
  return { status: 500, message: `AI analysis failed: ${msg}` };
}

export function createApiApp(options: { includeApiFallback?: boolean } = {}) {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    const summary = getConfiguredProviderSummary();
    res.json({
      ok: true,
      model: PRIMARY_GEMINI_MODEL,
      fallbackModel: FALLBACK_GEMINI_MODEL,
      hasApiKey: summary.hasGeminiKey || summary.openSourceConfigured,
      ...summary,
    });
  });

  // 1. Cult Smart Scale Daily Report Analyzer (PDF & Screenshot)
  app.post('/api/ai/analyze-cult-report', async (req, res) => {
    try {
      const { fileDataBase64, mimeType, fileName, rawText, profile } = req.body ?? {};
      if (!fileDataBase64 && (!rawText || typeof rawText !== 'string' || !rawText.trim())) {
        return res.status(400).json({
          error: 'Please upload a Cult Smart Scale PDF/screenshot or paste report values.',
        });
      }

      let inlineData: { mimeType: string; data: string } | undefined;
      if (fileDataBase64 && typeof fileDataBase64 === 'string') {
        const cleanBase64 = fileDataBase64.includes(',')
          ? fileDataBase64.split(',')[1]
          : fileDataBase64;
        inlineData = {
          mimeType: detectMimeTypeFromBase64(cleanBase64, mimeType, fileName),
          data: cleanBase64,
        };
      }

      // Deterministic, lossless extraction for Cult.fit Smart Scale PDFs first
      if (inlineData?.mimeType === 'application/pdf') {
        try {
          const pdfBuffer = Buffer.from(inlineData.data, 'base64');
          const parsedPdf = parseCultSmartScalePdf(pdfBuffer);
          if (parsedPdf && parsedPdf.detectedFields.length >= 3) {
            const insights = buildDeterministicCultInsights(parsedPdf, profile);
            return res.json({
              extractedMetrics: parsedPdf,
              reportFingerprint: parsedPdf.reportFingerprint,
              ...insights,
              _meta: { provider: 'cult-pdf-parser', model: 'deterministic-v2' },
            });
          }
        } catch {
          // Fall through to AI extraction if PDF is image-based or non-standard
        }
      }

      const profileSummary = profile
        ? `User Profile: Name=${profile.name || 'User'}, Age=${profile.age}, Gender=${profile.gender}, Height=${profile.heightCm}cm, Current Weight=${profile.currentWeightKg}kg, Goal Weight=${profile.goalWeightKg}kg, Activity=${profile.activityLevel}, Daily Step Goal=${profile.dailyStepGoal}.`
        : 'User Profile not provided.';

      const prompt = `You are an expert sports nutritionist, exercise physiologist, and Cult.fit Smart Scale body composition specialist.
Carefully read EVERY number and label from the attached Cult Smart Scale report ${rawText ? `(and pasted text: ${rawText})` : ''}.
Only include metrics that are ACTUALLY present in the report (omit or null missing fields instead of inventing zeros).
${profileSummary}

Return ONLY valid raw JSON (no markdown fences, concise strings) matching this exact shape:
{
  "extractedMetrics": {
    "reportName": "string",
    "weightKg": null, "bmi": null, "healthScore": null, "bodyType": "string", "healthEvaluation": "string",
    "bodyFatPercent": null, "fatMassKg": null, "muscleMassKg": null, "skeletalMuscleKg": null, "skeletalMusclePercent": null,
    "leanBodyMassKg": null, "visceralFat": null, "subcutaneousFatKg": null, "subcutaneousFatPercent": null,
    "bodyWaterKg": null, "bodyWaterPercent": null, "boneMassKg": null, "proteinKg": null, "proteinPercent": null, "othersKg": null,
    "bmrKcal": null, "metabolicAge": null, "idealWeightKg": null, "weightControlKg": null, "fatControlKg": null, "muscleControlKg": null,
    "reportDate": "YYYY-MM-DD", "reportTimestamp": "YYYY-MM-DD HH:MM:SS", "heightCm": null, "age": null, "gender": "string"
  },
  "summary": "2-sentence overview",
  "metricAssessments": [
    { "metric": "BMI", "value": "25.4", "status": "Attention", "advice": "1-line advice" }
  ],
  "actionPlan": {
    "nutritionTips": ["tip 1", "tip 2", "tip 3"],
    "workoutFocus": ["focus 1", "focus 2", "focus 3"],
    "recoveryAndHabits": ["habit 1", "habit 2", "habit 3"]
  }
}`;

      const out = await runUnifiedAI({
        prompt,
        inlineData,
        jsonMode: true,
      });

      const parsed = safeParseJson<Record<string, unknown>>(out.text, {});
      const rawExtracted =
        parsed.extractedMetrics && typeof parsed.extractedMetrics === 'object'
          ? (parsed.extractedMetrics as Record<string, unknown>)
          : {};

      const cleanMetrics: Record<string, unknown> = {};
      const detectedFields: string[] = [];
      for (const [k, v] of Object.entries(rawExtracted)) {
        if (v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && !Number.isFinite(v))) {
          cleanMetrics[k] = v;
          detectedFields.push(k);
        }
      }
      const fingerprint = buildCultReportFingerprint(cleanMetrics);
      const authRoadmap = computeAuthoritativeRoadmap(profile, cleanMetrics);

      return res.json({
        ...parsed,
        extractedMetrics: {
          ...cleanMetrics,
          detectedFields,
          reportFingerprint: fingerprint,
        },
        reportFingerprint: fingerprint,
        goalRoadmap: authRoadmap.goalRoadmap,
        _meta: { provider: out.provider, model: out.modelUsed },
      });
    } catch (err) {
      const formatted = formatAIError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. AI Food & Meal Photo Auto-Calorie Scanner (Multi-Provider: Ollama / Open-Source / Gemini)
  app.post('/api/ai/analyze-food', async (req, res) => {
    try {
      const { query, imageBase64, mimeType } = req.body ?? {};
      if (!imageBase64 && (!query || typeof query !== 'string' || !query.trim())) {
        return res.status(400).json({ error: 'Provide a food name or upload a meal photo.' });
      }

      const normalizedQuery = typeof query === 'string' ? query.trim().toLowerCase() : '';
      if (!imageBase64 && normalizedQuery) {
        const cached = foodQueryCache.get(normalizedQuery);
        if (cached && cached.expiresAt > Date.now()) {
          return res.json(cached.payload);
        }
      }

      let inlineData: { mimeType: string; data: string } | undefined;
      if (imageBase64 && typeof imageBase64 === 'string') {
        const cleanBase64 = imageBase64.includes(',')
          ? imageBase64.split(',')[1]
          : imageBase64;
        inlineData = {
          mimeType: detectMimeTypeFromBase64(cleanBase64, mimeType),
          data: cleanBase64,
        };
      }

      const prompt = `You are AfzyFIt's precision nutrition engine (USDA FoodData Central & IFCT Indian food tables).
Analyze the ${imageBase64 ? 'meal photo' : 'food query'}${query ? `: "${query}"` : ''}.
Identify ALL distinct food items visible or named (1 to 6 items).
For EACH item provide realistic values STRICTLY PER 100 GRAMS plus natural portion estimate:
- name: short, clean food name (2-5 words max, NO explanations inside name)
- category: one of "Indian Meal", "Protein", "Grain", "Fruit", "Vegetable", "Dairy", "Snack", "Beverage", "Fast Food", "Dessert", "Supplement"
- caloriesPer100g, proteinPer100g, carbsPer100g, fatPer100g, fiberPer100g: numbers per 100g
- defaultUnit: one of ["g", "kg", "oz", "lb", "ml", "piece", "bowl", "cup", "plate", "tbsp", "tsp", "slice", "scoop", "glass"]
- defaultQuantity: realistic quantity in the photo/query (e.g. 2 for 2 idlis, 1 for 1 bowl, 150 for 150g)
- unitWeights: gram weights for applicable household units (e.g. {"piece": 65, "bowl": 200, "plate": 350})
- servingNote: brief 1-line portion estimate note

CRITICAL: Return ONLY valid JSON with concise values, no markdown fences:
{
  "items": [
    {
      "name": "Idli",
      "category": "Indian Meal",
      "caloriesPer100g": 130,
      "proteinPer100g": 4.2,
      "carbsPer100g": 26,
      "fatPer100g": 0.5,
      "fiberPer100g": 1.2,
      "defaultUnit": "piece",
      "defaultQuantity": 2,
      "unitWeights": { "piece": 60, "plate": 240 },
      "servingNote": "1 medium idli ≈ 60g; nutrition estimate"
    }
  ]
}`;

      const out = await runUnifiedAI({
        prompt,
        inlineData,
        jsonMode: true,
        wantsSearch: true,
      });

      const parsed = safeParseJson<{ items?: unknown[] }>(out.text, { items: [] });
      const payload = {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        sources: out.sources,
        provider: out.provider,
        model: out.modelUsed,
      };

      if (!imageBase64 && normalizedQuery && payload.items.length > 0) {
        foodQueryCache.set(normalizedQuery, {
          expiresAt: Date.now() + 15 * 60 * 1000,
          payload,
        });
      }

      return res.json(payload);
    } catch (err) {
      const formatted = formatAIError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Multi-Turn AfzyFIt AI Fitness & Nutrition Coach Chatbot
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const { message, history, context } = req.body ?? {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Please enter a message.' });
      }

      const ctxLines: string[] = [];
      if (context?.profile) {
        const p = context.profile;
        ctxLines.push(
          `Athlete: ${p.name || 'User'}, Age ${p.age}, ${p.gender}, Height ${p.heightCm}cm, Weight ${p.currentWeightKg}kg, Goal Weight ${p.goalWeightKg}kg, Daily Step Goal ${p.dailyStepGoal}.`
        );
      }
      if (context?.today) {
        const t = context.today;
        ctxLines.push(
          `Selected Date (${t.date}): Steps ${t.steps} (${t.stepDistanceKm} km, ${t.stepCalories} kcal), Gym Burn ${t.gymCalories} kcal (${t.completedSets} sets), Combined Active Burn ${t.combinedBurn} kcal, Food Eaten ${t.caloriesEaten} kcal (P ${t.proteinG}g, C ${t.carbsG}g, F ${t.fatG}g) vs Target ${t.targetIntakeKcal} kcal.`
        );
      }
      if (context?.latestBody) {
        const b = context.latestBody;
        ctxLines.push(
          `Latest Body Metrics: Weight ${b.weightKg}kg, BMI ${b.bmi ?? 'n/a'}, Body Fat ${b.bodyFatPercent ?? 'n/a'}%, Muscle ${b.muscleMassKg ?? 'n/a'}kg, Visceral Fat ${b.visceralFat ?? 'n/a'}, BMR ${b.bmrKcal ?? 'n/a'} kcal, Health Score ${b.healthScore ?? 'n/a'}, Body Type ${b.bodyType ?? 'n/a'}.`
        );
      }

      const systemInstruction = `You are AfzyFIt AI Coach — an energetic, concise, science-backed personal fitness trainer, sports nutritionist, and weight-management strategist inside the AfzyFIt app.
Provide accurate calories and macro estimates for Indian & global dishes, exercise advice, and personalized fat-loss/muscle guidance using the athlete's live stats below:
${ctxLines.join('\n') || 'No logged stats yet.'}

Response style:
- Mobile-friendly, crisp, and actionable (short paragraphs or tight bullets).
- Give exact numbers (grams, kcal, sets/reps, steps).
- Never invent user logs that aren't provided in context.`;

      const formattedHistory = Array.isArray(history)
        ? history
            .slice(-10)
            .filter(
              (m: { role?: string; text?: string }) =>
                (m.role === 'user' || m.role === 'model') &&
                typeof m.text === 'string' &&
                m.text.trim().length > 0
            )
            .map((m: { role: 'user' | 'model'; text: string }) => ({
              role: m.role,
              text: m.text.slice(0, 1500),
            }))
        : [];

      const out = await runUnifiedAI({
        prompt: message.trim().slice(0, 2000),
        systemInstruction,
        history: formattedHistory,
        wantsSearch: true,
      });

      return res.json({
        reply: out.text || 'I could not generate a response right now. Please try again.',
        sources: out.sources,
        provider: out.provider,
        model: out.modelUsed,
      });
    } catch (err) {
      const formatted = formatAIError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. End-of-Day Fitness & Calorie Balance Coach Review (Analyse Day)
  app.post('/api/ai/daily-summary', async (req, res) => {
    try {
      const { date, profile, dailyStats } = req.body ?? {};
      if (!profile || !dailyStats) {
        return res.status(400).json({ error: 'Missing profile or daily stats payload.' });
      }

      const prompt = `You are AfzyFIt's practical personal fitness coach reviewing ${profile.name || 'the user'}'s day (${date}).
Profile: Age ${profile.age}, ${profile.gender}, ${profile.heightCm}cm, Current Weight ${profile.currentWeightKg}kg, Goal Weight ${profile.goalWeightKg}kg, Target Intake ${dailyStats.targetIntakeKcal} kcal, Step Goal ${profile.dailyStepGoal}.
Today's Exact Data:
- Steps: ${dailyStats.steps} (${dailyStats.stepDistanceKm} km, ${dailyStats.stepCalories} kcal burned)
- Gym Workout: ${dailyStats.workoutName || 'Rest / None'}, ${dailyStats.completedSets} completed sets, ${dailyStats.totalVolumeKg} kg volume, ${dailyStats.workoutCalories} kcal burned
- Combined Active Burn (Steps + Gym): ${dailyStats.stepCalories + dailyStats.workoutCalories} kcal
- Food Logged: ${dailyStats.caloriesEaten} kcal (Protein ${dailyStats.proteinG}g / ${dailyStats.targetProteinG}g, Carbs ${dailyStats.carbsG}g, Fat ${dailyStats.fatG}g, Fiber ${dailyStats.fiberG}g)
- Net Calorie Balance (Eaten - Total Burned): ${dailyStats.netBalanceKcal} kcal

Return ONLY raw JSON (no markdown fences) matching:
{
  "headline": "Short 5-8 word headline",
  "verdict": "2-sentence coaching summary",
  "highlights": ["Highlight 1", "Highlight 2"],
  "tomorrowPlan": ["Adjustment 1", "Adjustment 2"]
}`;

      const out = await runUnifiedAI({
        prompt,
        jsonMode: true,
      });

      const parsed = safeParseJson<Record<string, unknown>>(out.text, {});
      return res.json({
        ...parsed,
        provider: out.provider,
        model: out.modelUsed,
      });
    } catch (err) {
      const formatted = formatAIError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5. AI Exercise Finder & Full Workout Builder
  app.post('/api/ai/workout', async (req, res) => {
    try {
      const { mode, query, profile } = req.body ?? {};
      if (!query || typeof query !== 'string' || !query.trim()) {
        return res.status(400).json({ error: 'Enter an exercise or workout goal to search with AI.' });
      }
      const cleanMode = mode === 'generate' ? 'generate' : 'find';
      const weightKg = Number(profile?.currentWeightKg) || 70;
      const goalWeightKg = Number(profile?.goalWeightKg) || weightKg;

      const prompt =
        cleanMode === 'find'
          ? `You are AfzyFIt's certified strength & conditioning specialist.
Search/find exercises matching: "${query.trim()}".
User body weight: ${weightKg} kg, goal weight: ${goalWeightKg} kg.
Return 1 to 6 matching exercises with accurate Compendium MET, realistic target sets/reps/weight (or durationMin for cardio/HIIT), and crisp 1-line form cues.
CRITICAL: Return ONLY valid JSON (no markdown fences):
{
  "exercises": [
    {
      "name": "Incline Smith Machine Press",
      "muscleGroup": "Chest",
      "category": "strength",
      "met": 5.5,
      "defaultSets": 3,
      "defaultReps": 10,
      "defaultWeightKg": 40,
      "defaultDurationMin": 0,
      "formTip": "Keep scapulae retracted and lower to upper chest."
    }
  ]
}
Category MUST be one of: "strength", "cardio", "core", "hiit". For cardio/hiit set defaultSets=1, defaultReps=1, and positive defaultDurationMin (e.g. 20).`
          : `You are AfzyFIt's certified strength & conditioning coach.
Design a complete, effective single-day workout plan for: "${query.trim()}".
User stats: Age ${profile?.age ?? 25}, ${profile?.gender ?? 'male'}, Weight ${weightKg} kg, Goal ${goalWeightKg} kg.
Include 4 to 7 exercises ordered logically (compound first, isolation/core/cardio finisher after).
CRITICAL: Return ONLY valid JSON (no markdown fences):
{
  "routineName": "Short 3-6 word split name",
  "focus": "Primary muscles or goal",
  "exercises": [
    {
      "name": "Barbell Bench Press",
      "muscleGroup": "Chest",
      "category": "strength",
      "met": 6.0,
      "defaultSets": 4,
      "defaultReps": 10,
      "defaultWeightKg": 50,
      "defaultDurationMin": 0,
      "formTip": "Control 2s eccentric, drive feet into floor."
    }
  ]
}`;

      const out = await runUnifiedAI({
        prompt,
        jsonMode: true,
      });

      const parsed = safeParseJson<{
        routineName?: string;
        focus?: string;
        exercises?: unknown[];
      }>(out.text, { exercises: [] });

      return res.json({
        routineName: typeof parsed.routineName === 'string' ? parsed.routineName : 'AI Custom Split',
        focus: typeof parsed.focus === 'string' ? parsed.focus : 'AI Generated',
        exercises: Array.isArray(parsed.exercises) ? parsed.exercises : [],
        provider: out.provider,
        model: out.modelUsed,
      });
    } catch (err) {
      const formatted = formatAIError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. AI Workout Calorie Burn Analyzer (verifies exact calories burned per exercise before adding to dashboard)
  app.post('/api/ai/analyze-workout-burn', async (req, res) => {
    try {
      const { date, profile, exercises } = req.body ?? {};
      if (!Array.isArray(exercises) || exercises.length === 0) {
        return res.status(400).json({ error: 'No completed exercises provided for calorie burn analysis.' });
      }

      const weightKg = Number(profile?.currentWeightKg) || 70;
      const age = Number(profile?.age) || 26;
      const gender = profile?.gender || 'male';
      const heightCm = Number(profile?.heightCm) || 170;

      const summaryList = exercises.slice(0, 30).map((ex: Record<string, unknown>) => ({
        id: String(ex.id ?? ''),
        name: String(ex.name ?? 'Exercise'),
        muscleGroup: String(ex.muscleGroup ?? 'General'),
        category: String(ex.category ?? 'strength'),
        met: Number(ex.met) || 5,
        completedSets: Number(ex.completedSets) || 0,
        totalReps: Number(ex.totalReps) || 0,
        volumeKg: Number(ex.volumeKg) || 0,
        durationMin: Number(ex.durationMin) || 0,
      }));

      const prompt = `You are AfzyFIt's exercise physiology & metabolic expenditure engine.
Compute realistic active + EPOC calories burned for each completed exercise on ${date || 'today'} for this athlete:
- Weight: ${weightKg} kg, Height: ${heightCm} cm, Age: ${age}, Gender: ${gender}.
Exercises logged:
${JSON.stringify(summaryList, null, 2)}

Rules:
- Use Compendium of Physical Activities MET * 3.5 * weightKg / 200 * active+recovery minutes + mechanical load factor (tonnage).
- If completedSets <= 0 and durationMin <= 0, caloriesBurned MUST be 0.
- Keep calories realistic (strength exercise of 3-4 sets usually ~35 to 110 kcal depending on load & muscle mass; heavy deadlifts/squats higher than bicep curls; cardio matches duration & MET).
- Provide a brief 1-line physiological reasoning per item.

CRITICAL: Return ONLY valid raw JSON (no markdown fences):
{
  "items": [
    {
      "id": "exact-exercise-id-from-input",
      "caloriesBurned": 84,
      "met": 6.0,
      "reasoning": "4x10 Bench @ 60kg (~6.5m TUT+rest + EPOC)"
    }
  ],
  "summaryNote": "1-sentence workout metabolic verdict"
}`;

      const out = await runUnifiedAI({
        prompt,
        jsonMode: true,
      });

      const parsed = safeParseJson<{
        items?: Array<{ id?: string; caloriesBurned?: number; met?: number; reasoning?: string }>;
        summaryNote?: string;
      }>(out.text, { items: [] });

      const items = Array.isArray(parsed.items)
        ? parsed.items.map((item) => ({
            id: String(item.id ?? ''),
            caloriesBurned: Math.max(0, Math.round(Number(item.caloriesBurned) || 0)),
            met: Number(item.met) > 0 ? Number(item.met) : undefined,
            reasoning: typeof item.reasoning === 'string' ? item.reasoning : '',
          }))
        : [];

      const totalCaloriesBurned = items.reduce((sum, i) => sum + i.caloriesBurned, 0);
      return res.json({
        items,
        totalCaloriesBurned,
        summaryNote: typeof parsed.summaryNote === 'string' ? parsed.summaryNote : '',
        provider: out.provider,
        model: out.modelUsed,
      });
    } catch (err) {
      const formatted = formatAIError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (options.includeApiFallback !== false) {
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'AfzyFit API route not found. Check the backend deployment.' });
    });
  }

  return app;
}
