import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const PRIMARY_MODEL = 'gemini-3.8-flash';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

function isRetryableQuotaOrCapacityError(err: unknown): boolean {
  if (isRateLimitError(err)) return true;
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return (
    status === 503 ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.toLowerCase().includes('high demand') ||
    msg.toLowerCase().includes('overloaded')
  );
}

function isModelAvailabilityError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status = (err as { status?: number })?.status;
  return (
    status === 404 ||
    ((status === 400 || status === 403) &&
      /(model|not found|not available|not supported|permission to use)/i.test(msg))
  );
}

function isGoogleSearchAccessError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status = (err as { status?: number })?.status;
  const invalidKey = /api_key_invalid|invalid api key|api key.*invalid/i.test(msg);
  return (
    (status === 400 || status === 403) &&
    !invalidKey &&
    (/(google search|grounding|search tool|tool access|billing)/i.test(msg) || status === 403)
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Google Search grounding is opt-in so free-tier projects can generate without a paid-only tool.
 * When enabled, grounding failures retry without Search and/or on the fallback model.
 */
async function generateWithFallback<T>(
  runner: (opts: { model: string; useSearch: boolean }) => Promise<T>,
  wantsSearch: boolean
): Promise<{ result: T; modelUsed: string; searchUsed: boolean }> {
  const searchEnabled = wantsSearch && process.env.GEMINI_SEARCH_ENABLED === 'true';
  const attempts: Array<{ model: string; useSearch: boolean; delayMs: number }> = searchEnabled
    ? [
        { model: PRIMARY_MODEL, useSearch: true, delayMs: 0 },
        { model: PRIMARY_MODEL, useSearch: false, delayMs: 0 },
        { model: FALLBACK_MODEL, useSearch: true, delayMs: 0 },
        { model: FALLBACK_MODEL, useSearch: false, delayMs: 0 },
        { model: FALLBACK_MODEL, useSearch: false, delayMs: 900 },
      ]
    : [
        { model: PRIMARY_MODEL, useSearch: false, delayMs: 0 },
        { model: FALLBACK_MODEL, useSearch: false, delayMs: 0 },
        { model: FALLBACK_MODEL, useSearch: false, delayMs: 900 },
      ];

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      const result = await runner({ model: attempt.model, useSearch: attempt.useSearch });
      return { result, modelUsed: attempt.model, searchUsed: attempt.useSearch };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const searchUnsupported =
        attempt.useSearch &&
        (msg.includes('400') || msg.includes('INVALID_ARGUMENT') || msg.includes('not supported'));
      const canTryAnotherAttempt =
        isRetryableQuotaOrCapacityError(err) ||
        isModelAvailabilityError(err) ||
        searchUnsupported ||
        (attempt.useSearch && isGoogleSearchAccessError(err));
      if (!canTryAnotherAttempt) {
        throw err;
      }
    }
  }
  throw lastError;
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

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: msg };
  }
  if (msg.includes('API_KEY_INVALID') || /invalid api key|api key.*invalid/i.test(msg)) {
    return {
      status: 403,
      message: 'Gemini API key was rejected. Please verify your key in Settings > Secrets.',
    };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message:
        'Gemini rejected this request. Check that the API key can use the selected model and Google Search grounding.',
    };
  }
  if (isRateLimitError(err)) {
    return {
      status: 429,
      message:
        'Free-tier Gemini API quota is temporarily busy. Please wait a few seconds or select a billing-enabled API key in Settings > Secrets.',
    };
  }
  return { status: 500, message: `AI analysis failed: ${msg}` };
}

function thinkingConfigFor(model: string) {
  if (model === PRIMARY_MODEL) {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  return {};
}


export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      model: PRIMARY_MODEL,
      fallbackModel: FALLBACK_MODEL,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // 1. Cult Smart Scale Daily Report Analyzer (PDF & Screenshot bulletproof)
  app.post('/api/ai/analyze-cult-report', async (req, res) => {
    try {
      const { fileDataBase64, mimeType, fileName, rawText, profile } = req.body ?? {};
      if (!fileDataBase64 && (!rawText || typeof rawText !== 'string' || !rawText.trim())) {
        return res.status(400).json({
          error: 'Please upload a Cult Smart Scale PDF/screenshot or paste report values.',
        });
      }

      const ai = getGeminiClient();
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];

      if (fileDataBase64 && typeof fileDataBase64 === 'string') {
        const cleanBase64 = fileDataBase64.includes(',')
          ? fileDataBase64.split(',')[1]
          : fileDataBase64;
        const resolvedMime = detectMimeTypeFromBase64(cleanBase64, mimeType, fileName);
        parts.push({
          inlineData: {
            mimeType: resolvedMime,
            data: cleanBase64,
          },
        });
      }

      const profileSummary = profile
        ? `User Profile: Name=${profile.name || 'User'}, Age=${profile.age}, Gender=${profile.gender}, Height=${profile.heightCm}cm, Current Weight=${profile.currentWeightKg}kg, Goal Weight=${profile.goalWeightKg}kg, Activity=${profile.activityLevel}, Daily Step Goal=${profile.dailyStepGoal}.`
        : 'User Profile not provided.';

      parts.push({
        text: `You are an expert sports nutritionist, exercise physiologist, and Cult.fit Smart Scale body composition specialist.
Carefully read EVERY number and label from the attached Cult Smart Scale PDF/screenshot ${rawText ? `(and pasted text: ${rawText})` : ''}.
${profileSummary}

Extraction rules for Cult Smart Scale PDF reports:
1. Extract exact numbers visible on the report:
   - weightKg (e.g. "Weight-91.25" -> 91.25)
   - bmi (e.g. "28.7")
   - healthScore (e.g. "84.0 HEALTH SCORE" -> 84.0)
   - bodyType (e.g. "Muscular overweight", "Standard muscular", etc.)
   - healthEvaluation (e.g. "Good")
   - bodyFatPercent (e.g. "Fat Ratio 25.6%" -> 25.6)
   - fatMassKg (e.g. "Fat mass 23.4kg" -> 23.4)
   - muscleMassKg (e.g. "Muscle mass(kg) 61.1" -> 61.1)
   - skeletalMuscleKg (e.g. "Skeletal Muscle mass(kg) 35.2" -> 35.2)
   - skeletalMusclePercent (calculate (skeletalMuscleKg / weightKg) * 100 rounded to 1 decimal if only kg is shown)
   - leanBodyMassKg (e.g. "Lean Body Mass 67.9kg" -> 67.9)
   - visceralFat (e.g. "Visceral fat 11.0" -> 11.0)
   - subcutaneousFatKg (e.g. "Subcutaneous fat mass 15.6kg" -> 15.6)
   - subcutaneousFatPercent (calculate (subcutaneousFatKg / weightKg) * 100 rounded to 1 decimal if only kg is shown)
   - bodyWaterKg (e.g. "Total body water 45.7kg" -> 45.7)
   - bodyWaterPercent (if only kg is shown, compute (bodyWaterKg / weightKg) * 100 rounded to 1 decimal, e.g. 50.1)
   - boneMassKg (e.g. "Bone Mass(kg) 3.2" -> 3.2)
   - proteinKg (e.g. "Protein mass 11.6kg" -> 11.6)
   - proteinPercent (if only kg is shown, compute (proteinKg / weightKg) * 100 rounded to 1 decimal, e.g. 12.7)
   - bmrKcal (e.g. "BMR 1893.0kcal" -> 1893)
   - metabolicAge (e.g. "Body age 30" -> 30)
   - idealWeightKg (e.g. "Standard weight 69.7kg" -> 69.7)
   - weightControlKg (e.g. "-21.6")
   - fatControlKg (e.g. "-12.1")
   - muscleControlKg (e.g. "0")
   - reportDate (normalize to YYYY-MM-DD if date like 2026.11.20 is shown)
   - heightCm, age, gender (if printed in header)
2. Evaluate key extracted metrics against healthy athletic ranges in metricAssessments (8-12 concise rows).
3. Build a realistic, safe, personalized Goal Weight roadmap targeting ${profile?.goalWeightKg ?? 'ideal'} kg (exact daily calories, protein/carbs/fat grams, daily steps, weeklyPaceKg, estimatedWeeks).
4. Provide actionable nutritionTips (3-4), workoutFocus (3-4), and recoveryAndHabits (3-4).

Return strictly valid JSON matching the requested schema.`,
      });

      const { result: response } = await generateWithFallback(
        ({ model }) =>
          ai.models.generateContent({
            model,
            contents: { parts },
            config: {
              ...thinkingConfigFor(model),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  extractedMetrics: {
                    type: Type.OBJECT,
                    properties: {
                      weightKg: { type: Type.NUMBER },
                      bmi: { type: Type.NUMBER },
                      healthScore: { type: Type.NUMBER },
                      bodyType: { type: Type.STRING },
                      healthEvaluation: { type: Type.STRING },
                      bodyFatPercent: { type: Type.NUMBER },
                      fatMassKg: { type: Type.NUMBER },
                      muscleMassKg: { type: Type.NUMBER },
                      skeletalMuscleKg: { type: Type.NUMBER },
                      skeletalMusclePercent: { type: Type.NUMBER },
                      leanBodyMassKg: { type: Type.NUMBER },
                      visceralFat: { type: Type.NUMBER },
                      subcutaneousFatKg: { type: Type.NUMBER },
                      subcutaneousFatPercent: { type: Type.NUMBER },
                      bodyWaterKg: { type: Type.NUMBER },
                      bodyWaterPercent: { type: Type.NUMBER },
                      boneMassKg: { type: Type.NUMBER },
                      proteinKg: { type: Type.NUMBER },
                      proteinPercent: { type: Type.NUMBER },
                      bmrKcal: { type: Type.NUMBER },
                      metabolicAge: { type: Type.NUMBER },
                      idealWeightKg: { type: Type.NUMBER },
                      weightControlKg: { type: Type.NUMBER },
                      fatControlKg: { type: Type.NUMBER },
                      muscleControlKg: { type: Type.NUMBER },
                      reportDate: { type: Type.STRING },
                      heightCm: { type: Type.NUMBER },
                      age: { type: Type.NUMBER },
                      gender: { type: Type.STRING },
                    },
                  },
                  summary: { type: Type.STRING },
                  goalRoadmap: {
                    type: Type.OBJECT,
                    properties: {
                      targetWeightKg: { type: Type.NUMBER },
                      weightDeltaKg: { type: Type.NUMBER },
                      estimatedWeeks: { type: Type.INTEGER },
                      recommendedDailyCalories: { type: Type.INTEGER },
                      recommendedProteinG: { type: Type.INTEGER },
                      recommendedCarbsG: { type: Type.INTEGER },
                      recommendedFatG: { type: Type.INTEGER },
                      recommendedDailySteps: { type: Type.INTEGER },
                      weeklyPaceKg: { type: Type.NUMBER },
                    },
                  },
                  metricAssessments: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        metric: { type: Type.STRING },
                        value: { type: Type.STRING },
                        status: { type: Type.STRING },
                        advice: { type: Type.STRING },
                      },
                    },
                  },
                  actionPlan: {
                    type: Type.OBJECT,
                    properties: {
                      nutritionTips: { type: Type.ARRAY, items: { type: Type.STRING } },
                      workoutFocus: { type: Type.ARRAY, items: { type: Type.STRING } },
                      recoveryAndHabits: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                  },
                },
              },
            },
          }),
        false
      );

      const parsed = safeParseJson(response.text ?? '{}', {});
      return res.json(parsed);
    } catch (err) {
      const formatted = formatGeminiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. AI + Google Search Grounded Food & Meal Photo Nutrition Engine (Real-time multi-unit)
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

      const ai = getGeminiClient();
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];

      if (imageBase64 && typeof imageBase64 === 'string') {
        const cleanBase64 = imageBase64.includes(',')
          ? imageBase64.split(',')[1]
          : imageBase64;
        parts.push({
          inlineData: {
            mimeType: detectMimeTypeFromBase64(cleanBase64, mimeType),
            data: cleanBase64,
          },
        });
      }

      parts.push({
        text: `You are AfzyFIt's nutrition estimation engine. Use common nutrition reference knowledge for the ${imageBase64 ? 'meal photo' : 'food query'}${query ? `: "${query}"` : ''}.
If Google Search grounding is available, use it to check current sources. Otherwise, provide a realistic estimate and do not claim the values were live-verified.

Identify 1 to 4 distinct food items. For EACH item provide:
- name: clear, specific food name
- category: one of "Indian Meal", "Protein", "Grain", "Fruit", "Vegetable", "Dairy", "Snack", "Beverage", "Fast Food", "Dessert", "Supplement"
- caloriesPer100g, proteinPer100g, carbsPer100g, fatPer100g, fiberPer100g: exact numbers strictly PER 100 GRAMS (must be realistic and accurate!)
- defaultUnit: best natural unit from ["g", "kg", "oz", "lb", "ml", "piece", "bowl", "cup", "plate", "tbsp", "tsp", "slice", "scoop", "glass"]
- defaultQuantity: realistic default quantity (e.g. 1 for bowl/piece/plate, 100 for g, 250 for ml)
- unitWeights: realistic gram weight for 1 unit of applicable household measures:
  { "piece": number, "bowl": number, "cup": number, "plate": number, "tbsp": number, "tsp": number, "slice": number, "scoop": number, "glass": number }
  (Include realistic gram weights for EVERY measure that makes sense for this food, omit or set 0 for irrelevant ones, always include at least 2 natural measures when possible.)
- servingNote: brief 1-line note that marks values as an estimate unless live sources were used

CRITICAL: Return ONLY raw JSON with NO markdown formatting or extra prose, shaped exactly like:
{
  "items": [
    {
      "name": "string",
      "category": "string",
      "caloriesPer100g": 0,
      "proteinPer100g": 0,
      "carbsPer100g": 0,
      "fatPer100g": 0,
      "fiberPer100g": 0,
      "defaultUnit": "bowl",
      "defaultQuantity": 1,
      "unitWeights": { "bowl": 200, "plate": 350, "cup": 180, "tbsp": 15 },
      "servingNote": "string"
    }
  ]
}`,
      });

      const { result: response } = await generateWithFallback(
        ({ model, useSearch }) =>
          ai.models.generateContent({
            model,
            contents: { parts },
            config: {
              ...thinkingConfigFor(model),
              ...(useSearch
                ? { tools: [{ googleSearch: {} }] }
                : { responseMimeType: 'application/json' }),
            },
          }),
        true
      );

      const parsed = safeParseJson<{ items?: unknown[] }>(response.text ?? '{"items":[]}', {
        items: [],
      });
      const sources = extractGroundingSources(response);
      const payload = {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        sources,
      };

      if (!imageBase64 && normalizedQuery && payload.items.length > 0) {
        foodQueryCache.set(normalizedQuery, {
          expiresAt: Date.now() + 15 * 60 * 1000,
          payload,
        });
      }

      return res.json(payload);
    } catch (err) {
      const formatted = formatGeminiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Multi-Turn AfzyFIt AI Fitness & Nutrition Coach Chatbot (Quota-Resilient + Search Grounding)
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const { message, history, context } = req.body ?? {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Please enter a message.' });
      }

      const ai = getGeminiClient();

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

      const systemInstruction = `You are AfzyFIt AI Coach — an energetic, concise, science-backed personal fitness trainer, sports nutritionist, and step/fat-loss strategist built inside the AfzyFIt mobile app.
Provide accurate, real-world calories and macro estimates for Indian & global dishes, exercise science advice, and personalized fat-loss/muscle guidance using the athlete's real live stats below when relevant:
${ctxLines.join('\n') || 'No logged stats yet.'}

Response style:
- Mobile-friendly, crisp, and actionable (short paragraphs or tight bullets, no walls of text).
- Give exact numbers (grams, kcal, sets/reps, steps).
- Never invent user logs that aren't provided in context.`;

      const formattedHistory = Array.isArray(history)
        ? history
            .slice(-12)
            .filter(
              (m: { role?: string; text?: string }) =>
                (m.role === 'user' || m.role === 'model') &&
                typeof m.text === 'string' &&
                m.text.trim().length > 0
            )
            .map((m: { role: 'user' | 'model'; text: string }) => ({
              role: m.role,
              parts: [{ text: m.text.slice(0, 1500) }],
            }))
        : [];

      const { result: response } = await generateWithFallback(
        ({ model, useSearch }) => {
          const chat = ai.chats.create({
            model,
            history: formattedHistory,
            config: {
              ...thinkingConfigFor(model),
              systemInstruction,
              ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
            },
          });
          return chat.sendMessage({ message: message.trim().slice(0, 2000) });
        },
        true
      );

      const sources = extractGroundingSources(response);

      return res.json({
        reply: (response.text ?? '').trim() || 'I could not generate a response right now. Please try again.',
        sources,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. End-of-Day Fitness & Calorie Balance Coach Review
  app.post('/api/ai/daily-summary', async (req, res) => {
    try {
      const { date, profile, dailyStats } = req.body ?? {};
      if (!profile || !dailyStats) {
        return res.status(400).json({ error: 'Missing profile or daily stats payload.' });
      }

      const ai = getGeminiClient();
      const { result: response } = await generateWithFallback(
        ({ model }) =>
          ai.models.generateContent({
            model,
            contents: `You are AfzyFIt's practical personal fitness coach reviewing ${profile.name || 'the user'}'s day (${date}).
Profile: Age ${profile.age}, ${profile.gender}, ${profile.heightCm}cm, Current Weight ${profile.currentWeightKg}kg, Goal Weight ${profile.goalWeightKg}kg, Target Intake ${dailyStats.targetIntakeKcal} kcal, Step Goal ${profile.dailyStepGoal}.
Today's Exact Data:
- Steps: ${dailyStats.steps} (${dailyStats.stepDistanceKm} km, ${dailyStats.stepCalories} kcal burned)
- Gym Workout: ${dailyStats.workoutName || 'Rest / None'}, ${dailyStats.completedSets} completed sets, ${dailyStats.totalVolumeKg} kg volume, ${dailyStats.workoutCalories} kcal burned
- Combined Active Burn (Steps + Gym): ${dailyStats.stepCalories + dailyStats.workoutCalories} kcal
- Food Logged: ${dailyStats.caloriesEaten} kcal (Protein ${dailyStats.proteinG}g / ${dailyStats.targetProteinG}g, Carbs ${dailyStats.carbsG}g, Fat ${dailyStats.fatG}g, Fiber ${dailyStats.fiberG}g)
- Net Calorie Balance (Eaten - Total Burned): ${dailyStats.netBalanceKcal} kcal

Give a concise, grounded coaching verdict with 2 specific highlights and 2 concrete adjustments for tomorrow.`,
            config: {
              ...thinkingConfigFor(model),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  headline: { type: Type.STRING },
                  verdict: { type: Type.STRING },
                  highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                  tomorrowPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
              },
            },
          }),
        false
      );

      const parsed = safeParseJson(response.text ?? '{}', {});
      return res.json(parsed);
    } catch (err) {
      const formatted = formatGeminiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'AfzyFit API route not found. Check the backend deployment.' });
  });


  return app;
}
