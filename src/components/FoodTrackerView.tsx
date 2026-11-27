import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FoodCatalogItem,
  FoodLogEntry,
  FoodUnit,
  GroundingSource,
  MealType,
  UserProfile,
} from '../types/fitness';
import {
  calculateDailyTargets,
  calculateFoodNutrition,
  getAvailableUnitsForFood,
  getUnitGramWeight,
  round1,
  UNIT_LABELS,
} from '../utils/fitnessMath';
import { readApiResponse } from '../utils/apiResponse';

interface FoodTrackerViewProps {
  selectedDate: string;
  profile: UserProfile;
  allFoods: FoodCatalogItem[];
  foodLogs: FoodLogEntry[];
  onAddFoodLog: (entry: FoodLogEntry) => void;
  onUpdateFoodLog: (id: string, updated: FoodLogEntry) => void;
  onDeleteFoodLog: (id: string) => void;
  onAddCustomFood: (food: FoodCatalogItem) => void;
}

const MEALS: Array<{ id: MealType; label: string }> = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'morning_snack', label: 'Morning' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'evening_snack', label: 'Evening' },
  { id: 'dinner', label: 'Dinner' },
];

const SHORT_UNIT_LABELS: Record<FoodUnit, string> = {
  g: 'g',
  kg: 'kg',
  oz: 'oz',
  lb: 'lb',
  ml: 'ml',
  piece: 'piece',
  bowl: 'bowl',
  cup: 'cup',
  plate: 'plate',
  tbsp: 'tbsp',
  tsp: 'tsp',
  slice: 'slice',
  scoop: 'scoop',
  glass: 'glass',
};

export const FoodTrackerView: React.FC<FoodTrackerViewProps> = ({
  selectedDate,
  profile,
  allFoods,
  foodLogs,
  onAddFoodLog,
  onUpdateFoodLog,
  onDeleteFoodLog,
  onAddCustomFood,
}) => {
  const [selectedMeal, setSelectedMeal] = useState<MealType>('lunch');
  const [searchQuery, setSearchQuery] = useState('');
  const [showBrowseCatalog, setShowBrowseCatalog] = useState(false);

  // Active live-portion modal/sheet food (null by default — zero default food form!)
  const [activeFood, setActiveFood] = useState<FoodCatalogItem | null>(null);
  const [unit, setUnit] = useState<FoodUnit>('g');
  const [quantityStr, setQuantityStr] = useState<string>('1');

  // AI + Google Search Nutrition & Meal Photo Scanner
  const [aiImagePreview, setAiImagePreview] = useState<string | null>(null);
  const [aiImageBase64, setAiImageBase64] = useState<string | null>(null);
  const [aiImageMime, setAiImageMime] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiDetectedItems, setAiDetectedItems] = useState<FoodCatalogItem[]>([]);
  const [aiSources, setAiSources] = useState<GroundingSource[]>([]);
  const [addedToast, setAddedToast] = useState<string | null>(null);

  // Manual Custom Food Drawer (hidden by default)
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCal, setCustomCal] = useState('');
  const [customPro, setCustomPro] = useState('');
  const [customCarb, setCustomCarb] = useState('');
  const [customFat, setCustomFat] = useState('');
  const [customFiber, setCustomFiber] = useState('');
  const [customServingGrams, setCustomServingGrams] = useState('150');

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const targets = calculateDailyTargets(profile);

  const dayLogs = useMemo(
    () => foodLogs.filter((entry) => entry.date === selectedDate),
    [foodLogs, selectedDate]
  );

  const dayTotals = useMemo(() => {
    return dayLogs.reduce(
      (acc, item) => ({
        calories: acc.calories + item.calories,
        protein: round1(acc.protein + item.protein),
        carbs: round1(acc.carbs + item.carbs),
        fat: round1(acc.fat + item.fat),
        fiber: round1(acc.fiber + item.fiber),
      }),
      { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
    );
  }, [dayLogs]);

  const userSavedFoods = useMemo(
    () => allFoods.filter((f) => f.source === 'ai' || f.source === 'custom'),
    [allFoods]
  );

  const matchingFoods = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return allFoods
      .filter(
        (f) => f.name.toLowerCase().includes(q) || f.category.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [allFoods, searchQuery]);

  const availableUnits = useMemo(
    () => (activeFood ? getAvailableUnitsForFood(activeFood) : (['g', 'kg', 'oz', 'lb', 'ml'] as FoodUnit[])),
    [activeFood]
  );

  const parsedQty = Math.max(0, Number(quantityStr) || 0);

  const liveCalc = useMemo(() => {
    if (!activeFood) {
      return { gramsEquivalent: 0, calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
    }
    return calculateFoodNutrition(
      activeFood.per100g,
      activeFood.unitWeights,
      unit,
      parsedQty
    );
  }, [activeFood, unit, parsedQty]);

  const openFoodPortionSheet = (food: FoodCatalogItem) => {
    setActiveFood(food);
    setUnit(food.defaultUnit);
    setQuantityStr(String(food.defaultQuantity > 0 ? food.defaultQuantity : 1));
  };

  /**
   * Instant single-unit-change reactivity:
   * Switching ANY unit immediately recalculates grams, calories, protein, carbs, fat, and fiber
   * strictly for the selected unit. Sensible smart normalization prevents accidental "100 kg"
   * while guaranteeing every single unit click updates the displayed values live.
   */
  const handleUnitChange = (nextUnit: FoodUnit) => {
    if (nextUnit === unit) return;
    const prevIsSmallWeight = unit === 'g' || unit === 'ml';
    const nextIsSmallWeight = nextUnit === 'g' || nextUnit === 'ml';

    setUnit(nextUnit);
    if (prevIsSmallWeight && !nextIsSmallWeight && parsedQty >= 25) {
      setQuantityStr('1');
    } else if (!prevIsSmallWeight && nextIsSmallWeight && parsedQty > 0 && parsedQty <= 5) {
      setQuantityStr('100');
    } else if (parsedQty <= 0) {
      setQuantityStr(nextIsSmallWeight ? '100' : '1');
    }
  };

  const handleLogActiveFood = () => {
    if (!activeFood || parsedQty <= 0) return;
    const entry: FoodLogEntry = {
      id: `food-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: selectedDate,
      meal: selectedMeal,
      foodId: activeFood.id,
      foodName: activeFood.name,
      category: activeFood.category,
      unit,
      quantity: parsedQty,
      gramsEquivalent: liveCalc.gramsEquivalent,
      calories: liveCalc.calories,
      protein: liveCalc.protein,
      carbs: liveCalc.carbs,
      fat: liveCalc.fat,
      fiber: liveCalc.fiber,
      per100g: activeFood.per100g,
      unitWeights: activeFood.unitWeights,
      timestamp: new Date().toISOString(),
    };
    onAddFoodLog(entry);
    const mealName = MEALS.find((m) => m.id === selectedMeal)?.label ?? selectedMeal;
    setAddedToast(`Added ${parsedQty} ${unit} ${activeFood.name} (${liveCalc.calories} kcal) to ${mealName}`);
    setActiveFood(null);
    window.setTimeout(() => setAddedToast(null), 3500);
  };

  const handleInlineEditEntry = (entry: FoodLogEntry, nextUnit: FoodUnit, nextQty: number) => {
    let adjustedQty = Math.max(0.1, nextQty);
    if (nextUnit !== entry.unit) {
      const prevSmall = entry.unit === 'g' || entry.unit === 'ml';
      const nextSmall = nextUnit === 'g' || nextUnit === 'ml';
      if (prevSmall && !nextSmall && entry.quantity >= 25) {
        adjustedQty = 1;
      } else if (!prevSmall && nextSmall && entry.quantity <= 5) {
        adjustedQty = 100;
      }
    }
    const calc = calculateFoodNutrition(entry.per100g, entry.unitWeights, nextUnit, adjustedQty);
    onUpdateFoodLog(entry.id, {
      ...entry,
      unit: nextUnit,
      quantity: adjustedQty,
      gramsEquivalent: calc.gramsEquivalent,
      calories: calc.calories,
      protein: calc.protein,
      carbs: calc.carbs,
      fat: calc.fat,
      fiber: calc.fiber,
    });
  };

  const runAISearch = async (queryOverride?: string, imgBase64Override?: string | null, imgMimeOverride?: string | null) => {
    const queryToUse = (queryOverride ?? searchQuery).trim();
    const imgBase64 = imgBase64Override !== undefined ? imgBase64Override : aiImageBase64;
    const imgMime = imgMimeOverride !== undefined ? imgMimeOverride : aiImageMime;

    if (!queryToUse && !imgBase64) {
      setAiError('Type any food name or upload a meal photo to analyze exact nutrition.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/analyze-food', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: queryToUse,
          imageBase64: imgBase64,
          mimeType: imgMime,
        }),
      });
      const data = await readApiResponse<{ items?: unknown[]; sources?: unknown[] }>(res, 'Food search');

      const sources: GroundingSource[] = Array.isArray(data.sources)
        ? data.sources.filter(
            (source): source is GroundingSource =>
              Boolean(source) &&
              typeof source === 'object' &&
              typeof (source as GroundingSource).title === 'string' &&
              typeof (source as GroundingSource).uri === 'string'
          )
        : [];
      setAiSources(sources);

      const items: FoodCatalogItem[] = (Array.isArray(data.items) ? data.items : [])
        .filter(
          (raw): raw is Record<string, unknown> =>
            Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw)
        )
        .map((raw, idx) => {
          const rawWeights =
            raw.unitWeights && typeof raw.unitWeights === 'object'
              ? (raw.unitWeights as Record<string, unknown>)
              : {};
          const cleanWeights: Partial<Record<FoodUnit, number>> = {};
          for (const key of ['piece', 'bowl', 'cup', 'plate', 'tbsp', 'tsp', 'slice', 'scoop', 'glass'] as const) {
            const weight = Number(rawWeights[key]);
            if (Number.isFinite(weight) && weight > 0) {
              cleanWeights[key] = weight;
            }
          }
          const rawDefUnit = String(raw.defaultUnit || 'g') as FoodUnit;
          const validUnit: FoodUnit = rawDefUnit in UNIT_LABELS ? rawDefUnit : 'g';

          return {
            id: `ai-food-${Date.now()}-${idx}`,
            name: String(raw.name || queryToUse || 'Analyzed Food'),
            category: String(raw.category || 'AI Verified'),
            per100g: {
              calories: Math.max(0, Number(raw.caloriesPer100g) || 0),
              protein: Math.max(0, Number(raw.proteinPer100g) || 0),
              carbs: Math.max(0, Number(raw.carbsPer100g) || 0),
              fat: Math.max(0, Number(raw.fatPer100g) || 0),
              fiber: Math.max(0, Number(raw.fiberPer100g) || 0),
            },
            unitWeights: cleanWeights,
            defaultUnit: validUnit,
            defaultQuantity: Number(raw.defaultQuantity) > 0 ? Number(raw.defaultQuantity) : 1,
            servingNote: raw.servingNote
              ? String(raw.servingNote)
              : 'Gemini nutrition estimate; check package labels when available',
            source: 'ai',
            groundingSources: sources,
          };
        });

      if (items.length === 0) {
        setAiError('Could not identify that dish. Try adding a clearer name or portion.');
      } else {
        items.forEach((item) => onAddCustomFood(item));
        setAiDetectedItems(items);
        openFoodPortionSheet(items[0]);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to analyze food.';
      const query = queryToUse.toLowerCase();
      const localMatches = !imgBase64 && query
        ? allFoods
            .map((food) => {
              const name = food.name.toLowerCase();
              const category = food.category.toLowerCase();
              const score =
                name === query
                  ? 3
                  : name.includes(query)
                    ? 2
                    : query.includes(name) || category.includes(query)
                      ? 1
                      : 0;
              return { food, score };
            })
            .filter(({ score }) => score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 8)
            .map(({ food }) => food)
        : [];

      if (localMatches.length > 0) {
        setAiDetectedItems(localMatches);
        setAiSources([]);
        openFoodPortionSheet(localMatches[0]);
        setAiError(`AI lookup is unavailable. Showing matches from your reference database. ${message}`);
      } else {
        setAiError(message);
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const mime = file.type || 'image/jpeg';
      setAiImagePreview(dataUrl);
      setAiImageBase64(base64);
      setAiImageMime(mime);
      // Automatically trigger real-time AI meal photo scan immediately on upload
      void runAISearch(searchQuery, base64, mime);
    };
    reader.readAsDataURL(file);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runAISearch();
  };

  const handleCreateCustomFood = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;
    const item: FoodCatalogItem = {
      id: `custom-${Date.now()}`,
      name: customName.trim(),
      category: 'Custom Food',
      per100g: {
        calories: Math.max(0, Number(customCal) || 0),
        protein: Math.max(0, Number(customPro) || 0),
        carbs: Math.max(0, Number(customCarb) || 0),
        fat: Math.max(0, Number(customFat) || 0),
        fiber: Math.max(0, Number(customFiber) || 0),
      },
      unitWeights: {
        bowl: Math.max(10, Number(customServingGrams) || 150),
        piece: Math.max(10, Number(customServingGrams) || 100),
      },
      defaultUnit: 'g',
      defaultQuantity: 100,
      servingNote: 'Custom label nutrition per 100g',
      source: 'custom',
    };
    onAddCustomFood(item);
    openFoodPortionSheet(item);
    setCustomName('');
    setCustomCal('');
    setCustomPro('');
    setCustomCarb('');
    setCustomFat('');
    setCustomFiber('');
    setShowCustomForm(false);
  };

  const calPct = Math.min(100, Math.round((dayTotals.calories / Math.max(1, targets.targetCalories)) * 100));
  const proPct = Math.min(100, Math.round((dayTotals.protein / Math.max(1, targets.proteinG)) * 100));
  const carbPct = Math.min(100, Math.round((dayTotals.carbs / Math.max(1, targets.carbsG)) * 100));
  const fatPct = Math.min(100, Math.round((dayTotals.fat / Math.max(1, targets.fatG)) * 100));

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact App-Style Daily Macro Header */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-zinc-400">
              Intake · {selectedDate}
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-white mt-0.5" data-testid="food-day-calories">
              {dayTotals.calories.toLocaleString()}{' '}
              <span className="text-xs font-normal text-zinc-400">/ {targets.targetCalories.toLocaleString()} kcal</span>
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-red-400">
            {Math.max(0, targets.targetCalories - dayTotals.calories).toLocaleString()} left
          </span>
        </div>

        <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
          <motion.div
            initial={false}
            animate={{ width: `${calPct}%` }}
            transition={{ duration: 0.35 }}
            className="h-full bg-red-500 rounded-full"
          />
        </div>

        <div className="grid grid-cols-4 gap-2.5 pt-0.5">
          {[
            { label: 'Protein', val: `${dayTotals.protein}g`, goal: `${targets.proteinG}g`, pct: proPct, color: 'bg-red-500', text: 'text-red-400' },
            { label: 'Carbs', val: `${dayTotals.carbs}g`, goal: `${targets.carbsG}g`, pct: carbPct, color: 'bg-zinc-200', text: 'text-zinc-100' },
            { label: 'Fat', val: `${dayTotals.fat}g`, goal: `${targets.fatG}g`, pct: fatPct, color: 'bg-amber-400', text: 'text-amber-400' },
            { label: 'Fiber', val: `${dayTotals.fiber}g`, goal: `${targets.fiberG}g`, pct: Math.min(100, Math.round((dayTotals.fiber / Math.max(1, targets.fiberG)) * 100)), color: 'bg-emerald-400', text: 'text-emerald-400' },
          ].map((m) => (
            <div key={m.label} className="space-y-1">
              <div className="flex items-baseline justify-between text-[10px]">
                <span className="text-zinc-400">{m.label}</span>
                <span className={`font-mono tabular-nums font-semibold ${m.text}`}>{m.val}</span>
              </div>
              <div className="h-1 rounded-full bg-zinc-800 overflow-hidden">
                <div className={`h-full rounded-full ${m.color}`} style={{ width: `${m.pct}%` }} />
              </div>
              <p className="text-[10px] font-mono tabular-nums text-zinc-500">/ {m.goal}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Real-Time Search-First Mobile Food App Hub (No Default Static Form!) */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white">Search &amp; Track Food</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Estimate any dish with Gemini, or snap your plate for analysis
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCustomForm((v) => !v)}
            className="min-h-[38px] px-2.5 text-xs font-semibold text-red-400 hover:text-red-300 whitespace-nowrap shrink-0"
          >
            {showCustomForm ? 'Close' : '+ Label'}
          </button>
        </div>

        {/* Meal Slot Tabs */}
        <div
          className="flex items-center gap-1 p-1 bg-[#18181E] border border-white/[0.06] rounded-2xl overflow-x-auto no-scrollbar"
          role="tablist"
          aria-label="Select meal slot"
        >
          {MEALS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={selectedMeal === m.id}
              onClick={() => setSelectedMeal(m.id)}
              className={`flex-1 min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                selectedMeal === m.id
                  ? 'bg-red-600 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Unified App-Style Search + Camera + AI Lookup Bar */}
        <form onSubmit={handleSearchSubmit} className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="Search any food or dish"
                placeholder="Search any food (e.g. chicken biryani, oats, idli)..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setAiError(null);
                }}
                className="w-full min-h-[48px] pl-10 pr-3 py-2.5 text-sm bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>

            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              aria-label="Scan meal photo with AI"
              className="w-12 h-12 rounded-2xl bg-[#18181E] border border-white/10 hover:border-red-500/60 text-zinc-200 hover:text-red-400 flex items-center justify-center shrink-0 transition-colors"
            >
              <Camera className="w-5 h-5" />
            </button>

            <motion.button
              whileTap={{ scale: 0.94 }}
              type="submit"
              disabled={aiLoading || (!searchQuery.trim() && !aiImageBase64)}
              aria-label="Analyze food with AI"
              className="h-12 px-4 rounded-2xl bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
            >
              {aiLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{aiLoading ? 'Finding...' : 'AI Find'}</span>
            </motion.button>
          </div>

          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="sr-only"
          />

          {/* Uploaded Meal Photo Preview Chip */}
          {aiImagePreview && (
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-[#18181E] border border-red-500/30">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={aiImagePreview}
                  alt="Meal photo being scanned"
                  className="w-12 h-12 rounded-xl object-cover shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">Meal photo attached</p>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {aiLoading ? 'Identifying foods & exact per-100g macros...' : 'Tap AI Find to re-scan'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAiImagePreview(null);
                  setAiImageBase64(null);
                  setAiImageMime(null);
                }}
                aria-label="Remove meal photo"
                className="w-8 h-8 rounded-xl bg-[#09090B] text-zinc-400 hover:text-red-400 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </form>

        {addedToast && (
          <div className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-2xl px-3.5 py-2.5">
            {addedToast}
          </div>
        )}

        {aiError && (
          <p className="text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-2xl px-3.5 py-2.5">
            {aiError}
          </p>
        )}

        {/* Custom Food Label Form (Collapsed unless toggled) */}
        {showCustomForm && (
          <form onSubmit={handleCreateCustomFood} className="p-4 bg-[#18181E] border border-white/[0.08] rounded-2xl space-y-3">
            <p className="text-xs font-semibold text-zinc-200">Add Custom Nutrition Label (per 100g)</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                placeholder="Food name (e.g. Homemade Upma)"
                aria-label="Custom food name"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                className="min-h-[42px] px-3 py-2 text-sm bg-[#09090B] text-white border border-white/10 rounded-xl"
              />
              <input
                type="number"
                min="10"
                placeholder="1 bowl/serving grams (150)"
                aria-label="Serving weight in grams"
                value={customServingGrams}
                onChange={(e) => setCustomServingGrams(e.target.value)}
                className="min-h-[42px] px-3 py-2 text-sm bg-[#09090B] text-white font-mono border border-white/10 rounded-xl"
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <input type="number" step="0.1" required placeholder="Kcal" aria-label="Calories per 100g" value={customCal} onChange={(e) => setCustomCal(e.target.value)} className="min-h-[40px] px-2.5 py-1.5 text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl" />
              <input type="number" step="0.1" placeholder="Protein g" aria-label="Protein per 100g" value={customPro} onChange={(e) => setCustomPro(e.target.value)} className="min-h-[40px] px-2.5 py-1.5 text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl" />
              <input type="number" step="0.1" placeholder="Carbs g" aria-label="Carbs per 100g" value={customCarb} onChange={(e) => setCustomCarb(e.target.value)} className="min-h-[40px] px-2.5 py-1.5 text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl" />
              <input type="number" step="0.1" placeholder="Fat g" aria-label="Fat per 100g" value={customFat} onChange={(e) => setCustomFat(e.target.value)} className="min-h-[40px] px-2.5 py-1.5 text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl" />
              <input type="number" step="0.1" placeholder="Fiber g" aria-label="Fiber per 100g" value={customFiber} onChange={(e) => setCustomFiber(e.target.value)} className="min-h-[40px] px-2.5 py-1.5 text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl" />
            </div>
            <button type="submit" className="min-h-[42px] px-4 py-2 text-xs font-semibold bg-red-600 text-white rounded-xl hover:bg-red-500">
              Save &amp; Select Portion
            </button>
          </form>
        )}

        {/* Live Search Results OR AI Detected Items */}
        {searchQuery.trim().length > 0 && (
          <div className="space-y-2">
            {/* Primary 1-Tap AI + Google Search Banner */}
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void runAISearch()}
              className="w-full p-3.5 rounded-2xl bg-red-600/15 border border-red-500/40 hover:bg-red-600/20 text-left flex items-center justify-between gap-3 transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                  {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                </span>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-white truncate">
                    Detect exact calories for &ldquo;{searchQuery.trim()}&rdquo;
                  </p>
                  <p className="text-[11px] text-red-200/80">
                    Gemini nutrition estimates &amp; household serving weights
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-red-300 whitespace-nowrap shrink-0">
                {aiLoading ? 'Searching...' : 'Analyze →'}
              </span>
            </button>

            {matchingFoods.length > 0 && (
              <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-2xl overflow-hidden bg-[#18181E]/60">
                {matchingFoods.map((food) => (
                  <button
                    key={food.id}
                    type="button"
                    onClick={() => openFoodPortionSheet(food)}
                    className="w-full min-h-[56px] px-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{food.name}</p>
                      <p className="text-[11px] text-zinc-400 font-mono tabular-nums truncate">
                        {food.category} · P {food.per100g.protein}g · C {food.per100g.carbs}g · F {food.per100g.fat}g
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-xs font-mono tabular-nums font-bold text-white block">
                        {food.per100g.calories} kcal
                      </span>
                      <span className="text-[10px] text-red-400 font-semibold">Select qty</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Latest AI Detected Items List (if multiple items detected on a plate or last search) */}
        {aiDetectedItems.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-zinc-200">
                {aiDetectedItems.some((item) => item.source === 'ai')
                  ? 'AI Detected Foods (tap to pick unit & add)'
                  : 'Reference Matches (tap to pick unit & add)'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setAiDetectedItems([]);
                  setAiSources([]);
                }}
                className="text-[11px] text-zinc-500 hover:text-zinc-300"
              >
                Clear
              </button>
            </div>
            <div className="divide-y divide-white/[0.06] border border-red-500/25 rounded-2xl overflow-hidden bg-[#18181E]">
              {aiDetectedItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openFoodPortionSheet(item)}
                  className="w-full px-4 py-3 text-left hover:bg-red-600/10 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{item.name}</p>
                    <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                      {item.per100g.calories} kcal/100g · P {item.per100g.protein}g · C {item.per100g.carbs}g · F {item.per100g.fat}g
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-red-600 text-white text-xs font-semibold whitespace-nowrap shrink-0">
                    + Pick Qty
                  </span>
                </button>
              ))}
            </div>

            {aiSources.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] text-zinc-500">Search sources:</span>
                {aiSources.map((src) => (
                  <a
                    key={src.uri}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#18181E] border border-white/10 hover:border-red-500/50 text-[10px] text-zinc-300 hover:text-white"
                  >
                    <ExternalLink className="w-2.5 h-2.5 text-red-400 shrink-0" />
                    <span className="truncate max-w-[140px]">{src.title}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {/* User's Saved AI / Custom Foods (only appears after user searches or adds foods) */}
        {searchQuery.trim() === '' && userSavedFoods.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-zinc-400">Your Recent AI &amp; Custom Foods</p>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {userSavedFoods.slice(0, 10).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => openFoodPortionSheet(f)}
                  className="min-h-[38px] px-3 py-1.5 rounded-2xl bg-[#18181E] border border-white/10 hover:border-red-500/50 text-xs text-white whitespace-nowrap shrink-0 flex items-center gap-2 transition-colors"
                >
                  <span className="font-medium">{f.name}</span>
                  <span className="font-mono text-[11px] text-red-400">{f.per100g.calories}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Collapsible Standard Reference Library (Collapsed by default so no default food clutter!) */}
        {searchQuery.trim() === '' && (
          <div className="pt-1 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={() => setShowBrowseCatalog((v) => !v)}
              className="w-full py-2 flex items-center justify-between text-xs font-medium text-zinc-400 hover:text-white transition-colors"
            >
              <span>Browse quick food reference ({allFoods.length} items)</span>
              {showBrowseCatalog ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showBrowseCatalog && (
              <div className="mt-2 max-h-60 overflow-y-auto divide-y divide-white/[0.06] border border-white/[0.08] rounded-2xl bg-[#18181E]/50">
                {allFoods.map((food) => (
                  <button
                    key={food.id}
                    type="button"
                    onClick={() => openFoodPortionSheet(food)}
                    className="w-full min-h-[52px] px-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-100 truncate">{food.name}</p>
                      <p className="text-[11px] text-zinc-400 font-mono tabular-nums truncate">
                        {food.category} · P {food.per100g.protein}g · C {food.per100g.carbs}g · F {food.per100g.fat}g
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-zinc-200 whitespace-nowrap shrink-0">
                      {food.per100g.calories} kcal/100g
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Meal-by-Meal Daily Food Diary */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-white">Daily Food Diary</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Tap any unit or quantity below to recalculate live
            </p>
          </div>
          <span className="text-sm font-bold font-mono tabular-nums text-red-400">
            {dayTotals.calories.toLocaleString()} kcal
          </span>
        </div>

        <div className="divide-y divide-white/[0.08]">
          {MEALS.map((meal) => {
            const entries = dayLogs.filter((e) => e.meal === meal.id);
            const mealKcal = entries.reduce((s, e) => s + e.calories, 0);
            return (
              <div key={meal.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2.5">
                    <h4 className="text-sm font-semibold text-white">{meal.label}</h4>
                    <span className="text-xs font-mono tabular-nums text-zinc-400">
                      {entries.length} · {mealKcal} kcal
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMeal(meal.id);
                      searchInputRef.current?.focus();
                    }}
                    className="text-xs font-semibold text-red-400 hover:text-red-300"
                  >
                    + Add
                  </button>
                </div>

                {entries.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-1">Nothing logged yet.</p>
                ) : (
                  <div className="divide-y divide-white/[0.05]">
                    {entries.map((entry) => {
                      const entryUnits = getAvailableUnitsForFood({
                        unitWeights: entry.unitWeights,
                        defaultUnit: entry.unit,
                      });
                      return (
                        <div
                          key={entry.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-zinc-100">{entry.foodName}</p>
                            <p className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                              {entry.gramsEquivalent.toLocaleString()}g · P {entry.protein}g · C {entry.carbs}g · F {entry.fat}g
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              type="number"
                              step="any"
                              min="0.1"
                              aria-label={`Quantity for ${entry.foodName}`}
                              value={entry.quantity}
                              onChange={(e) =>
                                handleInlineEditEntry(entry, entry.unit, Number(e.target.value) || 0.1)
                              }
                              className="w-18 min-h-[38px] px-2.5 py-1 text-xs font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-xl"
                            />
                            <select
                              aria-label={`Unit for ${entry.foodName}`}
                              value={entry.unit}
                              onChange={(e) =>
                                handleInlineEditEntry(entry, e.target.value as FoodUnit, entry.quantity)
                              }
                              className="min-h-[38px] px-2 py-1 text-xs bg-[#18181E] text-white border border-white/10 rounded-xl"
                            >
                              {entryUnits.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                            <span className="w-18 text-right text-sm font-bold font-mono tabular-nums text-white">
                              {entry.calories} kcal
                            </span>
                            <button
                              type="button"
                              onClick={() => onDeleteFoodLog(entry.id)}
                              aria-label={`Remove ${entry.foodName}`}
                              className="min-w-[38px] min-h-[38px] flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-xl transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Slide-Up Mobile-App Live Portion & Multi-Unit Sheet */}
      <AnimatePresence>
        {activeFood && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveFood(null)}
              className="fixed inset-0 bg-black/75"
              aria-hidden="true"
            />
            <motion.section
              role="dialog"
              aria-modal="true"
              aria-label={`Configure portion for ${activeFood.name}`}
              initial={{ opacity: 0, y: 60 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 50 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full sm:max-w-lg max-h-[90vh] overflow-y-auto bg-[#121216] border border-white/10 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl"
            >
              {/* Sheet Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-red-400">
                    {activeFood.category} · {activeFood.per100g.calories} kcal / 100g
                  </p>
                  <h3 className="text-lg font-bold text-white mt-0.5 truncate" data-testid="selected-food-name">
                    {activeFood.name}
                  </h3>
                  {activeFood.servingNote && (
                    <p className="text-[11px] text-zinc-400 mt-0.5">{activeFood.servingNote}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveFood(null)}
                  aria-label="Close food portion picker"
                  className="w-9 h-9 rounded-xl bg-[#18181E] border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Hero Live Calorie + Macro Readout */}
              <div className="p-4 rounded-2xl bg-[#18181E] border border-red-500/25 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <motion.p
                      key={`${liveCalc.calories}-${unit}-${parsedQty}`}
                      initial={{ scale: 0.94 }}
                      animate={{ scale: 1 }}
                      transition={{ duration: 0.14 }}
                      className="text-3xl font-extrabold font-mono tabular-nums text-white"
                      data-testid="live-food-calories"
                    >
                      {liveCalc.calories.toLocaleString()}{' '}
                      <span className="text-sm font-semibold text-red-400">kcal</span>
                    </motion.p>
                    <p className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                      1 {unit} = {getUnitGramWeight(unit, activeFood.unitWeights).toLocaleString()}g · Total:{' '}
                      <strong className="text-zinc-200">{liveCalc.gramsEquivalent.toLocaleString()} g</strong>
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-[#09090B] border border-white/10 text-xs font-mono tabular-nums text-zinc-200">
                    {parsedQty} {unit}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2 pt-2.5 border-t border-white/[0.08] text-center">
                  <div>
                    <p className="text-[10px] text-zinc-400">Protein</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-red-400" data-testid="live-food-protein">
                      {liveCalc.protein}g
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-zinc-400">Carbs</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-white" data-testid="live-food-carbs">
                      {liveCalc.carbs}g
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-zinc-400">Fat</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-amber-400" data-testid="live-food-fat">
                      {liveCalc.fat}g
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-zinc-400">Fiber</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-emerald-400">
                      {liveCalc.fiber}g
                    </p>
                  </div>
                </div>
              </div>

              {/* 1-Tap Unit Switcher Chips (Recalculates Instantly on Every Single Click) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="food-unit-select" className="text-xs font-semibold text-zinc-300">
                    Select Unit (recalculates live)
                  </label>
                  <select
                    id="food-unit-select"
                    value={unit}
                    onChange={(e) => handleUnitChange(e.target.value as FoodUnit)}
                    className="h-8 px-2 text-xs bg-[#18181E] text-zinc-200 border border-white/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600"
                  >
                    {availableUnits.map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABELS[u]} ({getUnitGramWeight(u, activeFood.unitWeights)}g)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {availableUnits.map((u) => {
                    const isSelected = u === unit;
                    const gWeight = getUnitGramWeight(u, activeFood.unitWeights);
                    return (
                      <motion.button
                        whileTap={{ scale: 0.94 }}
                        key={u}
                        type="button"
                        onClick={() => handleUnitChange(u)}
                        className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-red-600 text-white border-red-500'
                            : 'bg-[#18181E] text-zinc-300 border-white/10 hover:border-red-500/40'
                        }`}
                      >
                        <span>{SHORT_UNIT_LABELS[u]}</span>
                        <span className={`text-[10px] font-mono ${isSelected ? 'text-red-100' : 'text-zinc-500'}`}>
                          {gWeight}g
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              {/* Quantity Stepper + Quick Chips */}
              <div className="space-y-2.5">
                <label htmlFor="food-quantity-input" className="block text-xs font-semibold text-zinc-300">
                  Quantity ({UNIT_LABELS[unit]})
                </label>
                <div className="flex items-center gap-2">
                  <motion.button
                    whileTap={{ scale: 0.92 }}
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => {
                      const step = unit === 'g' || unit === 'ml' ? 25 : 0.5;
                      setQuantityStr(String(Math.max(0.1, round1(parsedQty - step))));
                    }}
                    className="w-12 h-12 rounded-2xl bg-[#18181E] border border-white/10 text-white hover:border-red-500 font-bold text-lg shrink-0"
                  >
                    -
                  </motion.button>
                  <input
                    id="food-quantity-input"
                    type="number"
                    step="any"
                    min="0"
                    value={quantityStr}
                    onChange={(e) => setQuantityStr(e.target.value)}
                    className="flex-1 h-12 px-4 text-center text-base font-bold font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                  <motion.button
                    whileTap={{ scale: 0.92 }}
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => {
                      const step = unit === 'g' || unit === 'ml' ? 25 : 0.5;
                      setQuantityStr(String(round1(parsedQty + step)));
                    }}
                    className="w-12 h-12 rounded-2xl bg-[#18181E] border border-white/10 text-white hover:border-red-500 font-bold text-lg shrink-0"
                  >
                    +
                  </motion.button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(unit === 'g' || unit === 'ml' ? [50, 100, 150, 250, 500] : [0.25, 0.5, 1, 1.5, 2, 3]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setQuantityStr(String(q))}
                      className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-xs font-mono tabular-nums transition-colors ${
                        parsedQty === q
                          ? 'bg-red-600 text-white border-red-500'
                          : 'bg-[#18181E] text-zinc-300 border-white/10 hover:border-white/25'
                      }`}
                    >
                      {q} {unit}
                    </button>
                  ))}
                </div>
              </div>

              {/* Grounding Sources if AI-verified */}
              {activeFood.groundingSources && activeFood.groundingSources.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeFood.groundingSources.map((src) => (
                    <a
                      key={src.uri}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#18181E] border border-white/10 text-[10px] text-zinc-300 hover:text-white"
                    >
                      <ExternalLink className="w-2.5 h-2.5 text-red-400 shrink-0" />
                      <span className="truncate max-w-[150px]">{src.title}</span>
                    </a>
                  ))}
                </div>
              )}

              {/* Primary Add CTA */}
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={handleLogActiveFood}
                disabled={parsedQty <= 0}
                className="w-full min-h-[50px] py-3 px-4 text-sm font-bold bg-red-600 text-white rounded-2xl hover:bg-red-500 disabled:opacity-40 transition-colors flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Add {parsedQty} {unit} to {MEALS.find((m) => m.id === selectedMeal)?.label} · {liveCalc.calories} kcal
              </motion.button>
            </motion.section>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
