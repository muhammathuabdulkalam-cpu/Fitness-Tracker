import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ImagePlus,
  Loader2,
  Pencil,
  PenLine,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Video,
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
  supportsPortionSize,
  UNIT_LABELS,
  type BodyCompositionContext,
} from '../utils/fitnessMath';
import { readApiResponse } from '../utils/apiResponse';

interface FoodTrackerViewProps {
  selectedDate: string;
  profile: UserProfile;
  bodyComp?: BodyCompositionContext;
  allFoods: FoodCatalogItem[];
  foodLogs: FoodLogEntry[];
  onAddFoodLog: (entry: FoodLogEntry) => Promise<void> | void;
  onUpdateFoodLog: (id: string, updated: FoodLogEntry) => void;
  onDeleteFoodLog: (id: string) => void;
  onAddCustomFood: (food: FoodCatalogItem) => Promise<void> | void;
}

type PortionSize = 'small' | 'medium' | 'large';

const SIZE_OPTIONS: Array<{ id: PortionSize; label: string; short: string; multiplier: number }> = [
  { id: 'small', label: 'Small', short: 'S · 0.75×', multiplier: 0.75 },
  { id: 'medium', label: 'Medium', short: 'M · 1×', multiplier: 1 },
  { id: 'large', label: 'Large', short: 'L · 1.35×', multiplier: 1.35 },
];

type InputMode = 'photo' | 'search' | 'manual' | 'prompt';

interface DetectedPlateRow {
  item: FoodCatalogItem;
  unit: FoodUnit;
  quantity: number;
  size: PortionSize;
}

const MEALS: Array<{
  id: MealType;
  label: string;
  shortLabel: string;
  accentBorder: string;
  dotColor: string;
  badgeClass: string;
  kcalColor: string;
}> = [
  {
    id: 'breakfast',
    label: 'Breakfast',
    shortLabel: 'Breakfast',
    accentBorder: 'border-l-amber-400',
    dotColor: 'bg-amber-400',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    kcalColor: 'text-amber-300',
  },
  {
    id: 'lunch',
    label: 'Lunch',
    shortLabel: 'Lunch',
    accentBorder: 'border-l-red-500',
    dotColor: 'bg-red-500',
    badgeClass: 'bg-red-500/15 text-red-300 border-red-500/40',
    kcalColor: 'text-red-400',
  },
  {
    id: 'evening_snack',
    label: 'Evening Snacks',
    shortLabel: 'Snacks',
    accentBorder: 'border-l-violet-400',
    dotColor: 'bg-violet-400',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
    kcalColor: 'text-violet-300',
  },
  {
    id: 'dinner',
    label: 'Dinner',
    shortLabel: 'Dinner',
    accentBorder: 'border-l-emerald-400',
    dotColor: 'bg-emerald-400',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    kcalColor: 'text-emerald-300',
  },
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

function getSizeMultiplier(size: PortionSize): number {
  return SIZE_OPTIONS.find((s) => s.id === size)?.multiplier ?? 1;
}

function scaleUnitWeights(
  weights: Partial<Record<FoodUnit, number>>,
  multiplier: number
): Partial<Record<FoodUnit, number>> {
  if (multiplier === 1) return weights;
  const scaled: Partial<Record<FoodUnit, number>> = {};
  for (const [k, v] of Object.entries(weights)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      scaled[k as FoodUnit] = round1(v * multiplier);
    }
  }
  return scaled;
}

async function readFileAsDataUrl(file: File): Promise<{ dataUrl: string; base64: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      resolve({ dataUrl, base64, mime: file.type || 'image/jpeg' });
    };
    reader.onerror = () => reject(new Error('Could not read uploaded photo.'));
    reader.readAsDataURL(file);
  });
}

async function compressMealPhotoForAI(file: File): Promise<{ dataUrl: string; base64: string; mime: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });

    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return await readFileAsDataUrl(file);
    }
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    if (!base64) {
      return await readFileAsDataUrl(file);
    }
    return { dataUrl, base64, mime: 'image/jpeg' };
  } catch {
    return await readFileAsDataUrl(file);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const FoodTrackerView: React.FC<FoodTrackerViewProps> = ({
  selectedDate,
  profile,
  bodyComp,
  allFoods,
  foodLogs,
  onAddFoodLog,
  onUpdateFoodLog,
  onDeleteFoodLog,
  onAddCustomFood,
}) => {
  const [selectedMeal, setSelectedMeal] = useState<MealType>('breakfast');
  const [inputMode, setInputMode] = useState<InputMode>('photo');
  const [expandedMeals, setExpandedMeals] = useState<Record<MealType, boolean>>({
    breakfast: false,
    lunch: false,
    evening_snack: false,
    dinner: false,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [showBrowseCatalog, setShowBrowseCatalog] = useState(false);

  // Active live-portion modal/sheet food
  const [activeFood, setActiveFood] = useState<FoodCatalogItem | null>(null);
  const [unit, setUnit] = useState<FoodUnit>('g');
  const [quantityStr, setQuantityStr] = useState<string>('1');
  const [portionSize, setPortionSize] = useState<PortionSize>('medium');

  // AI Meal Photo Scanner + In-App Live Camera fallback
  const [aiImagePreview, setAiImagePreview] = useState<string | null>(null);
  const [aiImageBase64, setAiImageBase64] = useState<string | null>(null);
  const [aiImageMime, setAiImageMime] = useState<string | null>(null);
  const [photoHint, setPhotoHint] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [detectedPlateRows, setDetectedPlateRows] = useState<DetectedPlateRow[]>([]);
  const [aiProviderBadge, setAiProviderBadge] = useState<string | null>(null);
  const [aiSources, setAiSources] = useState<GroundingSource[]>([]);
  const [addedToast, setAddedToast] = useState<string | null>(null);
  const [foodSaveError, setFoodSaveError] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Prompt Mode: Text + optional photo
  const [promptText, setPromptText] = useState('');
  const [promptImagePreview, setPromptImagePreview] = useState<string | null>(null);
  const [promptImageBase64, setPromptImageBase64] = useState<string | null>(null);
  const [promptImageMime, setPromptImageMime] = useState<string | null>(null);
  const [aiTextResponse, setAiTextResponse] = useState<string | null>(null);
  const promptImageInputRef = useRef<HTMLInputElement | null>(null);

  // In-app live camera stream (for mobile browsers/WebViews where OS file picker is blocked)
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Dedicated Manual / Custom Food Entry
  const [manualMode, setManualMode] = useState<'direct' | 'library'>('direct');
  const [customName, setCustomName] = useState('');
  const [customQty, setCustomQty] = useState('1');
  const [customUnit, setCustomUnit] = useState<FoodUnit>('piece');
  const [customNutritionBasis, setCustomNutritionBasis] = useState<'per_serving' | 'total'>('per_serving');
  const [customCal, setCustomCal] = useState('');
  const [customPro, setCustomPro] = useState('');
  const [customCarb, setCustomCarb] = useState('');
  const [customFat, setCustomFat] = useState('');
  const [customFiber, setCustomFiber] = useState('');
  const [customServingGrams, setCustomServingGrams] = useState('100');
  const [manualSize, setManualSize] = useState<PortionSize>('medium');
  const [manualFormError, setManualFormError] = useState<string | null>(null);

  // Edit Logged Food Entry Modal state
  const [editingEntry, setEditingEntry] = useState<FoodLogEntry | null>(null);
  const [editMeal, setEditMeal] = useState<MealType>('lunch');
  const [editUnit, setEditUnit] = useState<FoodUnit>('g');
  const [editQtyStr, setEditQtyStr] = useState('1');
  const [editCaloriesStr, setEditCaloriesStr] = useState('0');
  const [editProteinStr, setEditProteinStr] = useState('0');
  const [editCarbsStr, setEditCarbsStr] = useState('0');
  const [editFatStr, setEditFatStr] = useState('0');
  const [editFiberStr, setEditFiberStr] = useState('0');

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const replacePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const manualNameInputRef = useRef<HTMLInputElement | null>(null);

  const targets = calculateDailyTargets(profile, bodyComp);

  const stopLiveCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startLiveCamera = async () => {
    setCameraError(null);
    setAiError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Live camera is unavailable in this browser. Use the Choose Photo / File button above.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setCameraError('Camera permission denied or unavailable. Please allow camera access or pick a photo file.');
    }
  };

  const captureLiveCameraFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    stopLiveCamera();
    setAiImagePreview(dataUrl);
    setAiImageBase64(base64);
    setAiImageMime('image/jpeg');
    void runAISearch(photoHint, base64, 'image/jpeg');
  };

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
      .filter((f) => f.name.toLowerCase().includes(q) || f.category.toLowerCase().includes(q))
      .slice(0, 12);
  }, [allFoods, searchQuery]);

  const availableUnits = useMemo(
    () => (activeFood ? getAvailableUnitsForFood(activeFood) : (['g', 'kg', 'oz', 'lb', 'ml'] as FoodUnit[])),
    [activeFood]
  );

  const parsedQty = Math.max(0, Number(quantityStr) || 0);
  const showActivePortionSizes = activeFood ? supportsPortionSize(activeFood.name, unit) : false;
  const effectivePortionSize: PortionSize = showActivePortionSizes ? portionSize : 'medium';
  const sizeMultiplier = getSizeMultiplier(effectivePortionSize);

  const liveCalc = useMemo(() => {
    if (!activeFood) {
      return { gramsEquivalent: 0, calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
    }
    const scaledWeights = scaleUnitWeights(activeFood.unitWeights, sizeMultiplier);
    const effectiveQty = unit === 'g' || unit === 'kg' || unit === 'oz' || unit === 'lb' || unit === 'ml'
      ? parsedQty * sizeMultiplier
      : parsedQty;
    return calculateFoodNutrition(activeFood.per100g, scaledWeights, unit, effectiveQty);
  }, [activeFood, unit, parsedQty, sizeMultiplier]);

  const detectedPlateTotals = useMemo(() => {
    return detectedPlateRows.reduce(
      (acc, row) => {
        const appliedSize: PortionSize = supportsPortionSize(row.item.name, row.unit) ? row.size : 'medium';
        const mult = getSizeMultiplier(appliedSize);
        const calc = calculateFoodNutrition(
          row.item.per100g,
          scaleUnitWeights(row.item.unitWeights, mult),
          row.unit,
          row.unit === 'g' || row.unit === 'ml' ? row.quantity * mult : row.quantity
        );
        return {
          calories: acc.calories + calc.calories,
          protein: round1(acc.protein + calc.protein),
          carbs: round1(acc.carbs + calc.carbs),
          fat: round1(acc.fat + calc.fat),
          fiber: round1(acc.fiber + calc.fiber),
        };
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
    );
  }, [detectedPlateRows]);

  const openFoodPortionSheet = (food: FoodCatalogItem) => {
    setActiveFood(food);
    setUnit(food.defaultUnit);
    setQuantityStr(String(food.defaultQuantity > 0 ? food.defaultQuantity : 1));
    setPortionSize('medium');
  };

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

  const showToast = (msg: string) => {
    setFoodSaveError(null);
    setAddedToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setAddedToast(null);
      toastTimerRef.current = null;
    }, 3500);
  };

  const showFoodSaveError = (message: string) => {
    setAddedToast(null);
    setFoodSaveError(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  };

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    []
  );

  const logCatalogItem = async (
    food: FoodCatalogItem,
    logUnit: FoodUnit,
    logQty: number,
    size: PortionSize = 'medium'
  ) => {
    const appliedSize: PortionSize = supportsPortionSize(food.name, logUnit) ? size : 'medium';
    const mult = getSizeMultiplier(appliedSize);
    const scaledWeights = scaleUnitWeights(food.unitWeights, mult);
    const isExactWeightUnit = logUnit === 'g' || logUnit === 'kg' || logUnit === 'oz' || logUnit === 'lb' || logUnit === 'ml';
    const finalQty = isExactWeightUnit ? round1(logQty * mult) : logQty;
    const calc = calculateFoodNutrition(food.per100g, scaledWeights, logUnit, finalQty);
    const sizeLabel = appliedSize === 'medium' ? '' : ` (${appliedSize === 'small' ? 'Small' : 'Large'})`;

    const entry: FoodLogEntry = {
      id: `food-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: selectedDate,
      meal: selectedMeal,
      foodId: food.id,
      foodName: `${food.name}${sizeLabel}`,
      category: food.category,
      unit: logUnit,
      quantity: finalQty,
      gramsEquivalent: calc.gramsEquivalent,
      calories: calc.calories,
      protein: calc.protein,
      carbs: calc.carbs,
      fat: calc.fat,
      fiber: calc.fiber,
      per100g: food.per100g,
      unitWeights: scaledWeights,
      timestamp: new Date().toISOString(),
    };
    await onAddFoodLog(entry);
    return calc;
  };

  const handleLogActiveFood = async () => {
    if (!activeFood || parsedQty <= 0) return;
    setFoodSaveError(null);
    try {
      const calc = await logCatalogItem(activeFood, unit, parsedQty, effectivePortionSize);
      const mealName = MEALS.find((m) => m.id === selectedMeal)?.label ?? selectedMeal;
      showToast(`Added ${activeFood.name} (${calc.calories} kcal) to ${mealName}`);
      setQuantityStr('1');
      setSearchQuery('');
      setDetectedPlateRows([]);
      setActiveFood(null);
    } catch (err) {
      showFoodSaveError(err instanceof Error ? err.message : 'Could not save the food entry.');
    }
  };

  const handleLogAllDetectedPlate = async () => {
    if (detectedPlateRows.length === 0) return;
    setFoodSaveError(null);
    let totalKcal = 0;
    try {
      for (const row of detectedPlateRows) {
        if (row.quantity > 0) {
          const calc = await logCatalogItem(row.item, row.unit, row.quantity, row.size);
          totalKcal += calc.calories;
        }
      }
      const mealName = MEALS.find((m) => m.id === selectedMeal)?.label ?? selectedMeal;
      showToast(
        `Added ${detectedPlateRows.length} item${detectedPlateRows.length === 1 ? '' : 's'} (${totalKcal} kcal) to ${mealName}`
      );
      setDetectedPlateRows([]);
      setAiSources([]);
      setAiTextResponse(null);
      // Clear prompt mode state if in prompt mode
      if (inputMode === 'prompt') {
        setPromptText('');
        setPromptImagePreview(null);
        setPromptImageBase64(null);
        setPromptImageMime(null);
        if (promptImageInputRef.current) promptImageInputRef.current.value = '';
      }
      // Clear photo mode state
      setAiImagePreview(null);
      setAiImageBase64(null);
      setAiImageMime(null);
      setPhotoHint('');
      setSearchQuery('');
    } catch (err) {
      showFoodSaveError(
        err instanceof Error ? err.message : 'Could not save the detected food entries.'
      );
    }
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

  const openEditFoodModal = (entry: FoodLogEntry) => {
    setEditingEntry(entry);
    setEditMeal(entry.meal);
    setEditUnit(entry.unit);
    setEditQtyStr(String(entry.quantity));
    setEditCaloriesStr(String(entry.calories));
    setEditProteinStr(String(entry.protein));
    setEditCarbsStr(String(entry.carbs));
    setEditFatStr(String(entry.fat));
    setEditFiberStr(String(entry.fiber));
  };

  const recalculateEditModalFromPortion = (nextUnit: FoodUnit, nextQty: number) => {
    if (!editingEntry) return;
    const calc = calculateFoodNutrition(
      editingEntry.per100g,
      editingEntry.unitWeights,
      nextUnit,
      Math.max(0.1, nextQty)
    );
    setEditCaloriesStr(String(calc.calories));
    setEditProteinStr(String(calc.protein));
    setEditCarbsStr(String(calc.carbs));
    setEditFatStr(String(calc.fat));
    setEditFiberStr(String(calc.fiber));
  };

  const handleSaveEditedFood = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    const qty = Math.max(0.1, Number(editQtyStr) || 0.1);
    const calc = calculateFoodNutrition(editingEntry.per100g, editingEntry.unitWeights, editUnit, qty);
    onUpdateFoodLog(editingEntry.id, {
      ...editingEntry,
      meal: editMeal,
      unit: editUnit,
      quantity: qty,
      gramsEquivalent: calc.gramsEquivalent,
      calories: Math.max(0, Math.round(Number(editCaloriesStr) || 0)),
      protein: Math.max(0, round1(Number(editProteinStr) || 0)),
      carbs: Math.max(0, round1(Number(editCarbsStr) || 0)),
      fat: Math.max(0, round1(Number(editFatStr) || 0)),
      fiber: Math.max(0, round1(Number(editFiberStr) || 0)),
      timestamp: new Date().toISOString(),
    });
    showToast(`Updated ${editingEntry.foodName}`);
    setEditingEntry(null);
  };

  const runAISearch = async (
    queryOverride?: string,
    imgBase64Override?: string | null,
    imgMimeOverride?: string | null
  ) => {
    const isPromptMode = inputMode === 'prompt';
    const queryToUse = (queryOverride ?? (inputMode === 'photo' ? photoHint : searchQuery)).trim();
    const imgBase64 = imgBase64Override !== undefined ? imgBase64Override : aiImageBase64;
    const imgMime = imgMimeOverride !== undefined ? imgMimeOverride : aiImageMime;

    if (!queryToUse && !imgBase64) {
      setAiError('Upload a meal photo or enter a food name to analyze calories.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    setAiProviderBadge(null);
    setAiTextResponse(null);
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
      const data = await readApiResponse<{
        items?: unknown[];
        sources?: unknown[];
        provider?: string;
        model?: string;
      }>(res, 'Food analysis');

      if (data.provider || data.model) {
        setAiProviderBadge(`${data.provider ?? 'ai'} · ${data.model ?? ''}`);
      }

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
              : 'AI nutrition estimate; verify against package labels when available',
            source: 'ai',
            groundingSources: sources,
          };
        });

      if (items.length === 0) {
        setAiError('Could not identify food items. Try a clearer photo or type the dish name.');
        setAiTextResponse(null);
      } else {
        items.forEach((item) => onAddCustomFood(item));
        const detectedRows = items.map((item) => ({
          item,
          unit: item.defaultUnit,
          quantity: item.defaultQuantity > 0 ? item.defaultQuantity : 1,
          size: 'medium' as PortionSize,
        }));
        setDetectedPlateRows(detectedRows);

        // Generate chat-like AI text response
        const itemNames = items.map(i => i.name).join(', ');
        const totalCal = items.reduce((sum, i) => sum + (i.per100g.calories * (i.defaultQuantity > 0 ? i.defaultQuantity : 1) * (getUnitGramWeight(i.defaultUnit, i.unitWeights) / 100)), 0);
        const summary = `I found ${items.length} item${items.length === 1 ? '' : 's'} in your meal: ${itemNames}. Estimated total: ~${Math.round(totalCal)} kcal. You can adjust portions below, then tap "Add All" to log to ${MEALS.find((m) => m.id === selectedMeal)?.label}.`;
        setAiTextResponse(summary);

        // In Prompt mode, show detected items for review (don't auto-add)
        // User will click "Add All" to confirm
        if (!isPromptMode && !imgBase64 && items.length === 1) {
          openFoodPortionSheet(items[0]);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to analyze food.';
      const query = queryToUse.toLowerCase();
      const localMatches =
        !imgBase64 && query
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
        setDetectedPlateRows(
          localMatches.map((item) => ({
            item,
            unit: item.defaultUnit,
            quantity: item.defaultQuantity > 0 ? item.defaultQuantity : 1,
            size: 'medium',
          }))
        );
        setAiSources([]);
        openFoodPortionSheet(localMatches[0]);
        setAiError(`AI lookup unavailable. Showing local database matches. ${message}`);
      } else {
        setAiError(message);
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAiError(null);
    setInputMode('photo');
    try {
      const { dataUrl, base64, mime } = await compressMealPhotoForAI(file);
      setAiImagePreview(dataUrl);
      setAiImageBase64(base64);
      setAiImageMime(mime);
      void runAISearch(photoHint, base64, mime);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to read meal image.');
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runAISearch(searchQuery, null, null);
  };

  const handleCreateCustomFood = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualFormError(null);
    setFoodSaveError(null);
    const trimmedName = customName.trim();
    const qtyVal = Number(customQty);
    const calVal = Number(customCal);
    if (!trimmedName) {
      setManualFormError('Enter a food or meal name.');
      return;
    }
    if (!Number.isFinite(qtyVal) || qtyVal <= 0) {
      setManualFormError('Enter a quantity greater than 0.');
      return;
    }
    if (!Number.isFinite(calVal) || calVal < 0 || customCal.trim() === '') {
      setManualFormError('Enter valid calories (0 or higher).');
      return;
    }

    const effectiveManualSize: PortionSize = supportsPortionSize(trimmedName, customUnit)
      ? manualSize
      : 'medium';
    const sizeMult = getSizeMultiplier(effectiveManualSize);
    const baseGramsPerUnit = Math.max(
      1,
      round1(Number(customServingGrams) || getUnitGramWeight(customUnit, {}))
    );
    const gramsPerUnit = round1(baseGramsPerUnit * sizeMult);
    const totalGrams =
      customUnit === 'g' || customUnit === 'ml'
        ? round1(qtyVal * sizeMult)
        : customUnit === 'kg'
        ? round1(qtyVal * 1000 * sizeMult)
        : round1(qtyVal * gramsPerUnit);

    const proVal = Math.max(0, Number(customPro) || 0);
    const carbVal = Math.max(0, Number(customCarb) || 0);
    const fatVal = Math.max(0, Number(customFat) || 0);
    const fiberVal = Math.max(0, Number(customFiber) || 0);

    try {
      if (manualMode === 'direct') {
        const nutritionMult =
          customNutritionBasis === 'per_serving' ? qtyVal * sizeMult : sizeMult;
        const scaledCal = Math.round(calVal * nutritionMult);
        const scaledPro = round1(proVal * nutritionMult);
        const scaledCarb = round1(carbVal * nutritionMult);
        const scaledFat = round1(fatVal * nutritionMult);
        const scaledFiber = round1(fiberVal * nutritionMult);
        const factor = 100 / Math.max(1, totalGrams);
        const per100g = {
          calories: Math.min(1000, round1(scaledCal * factor)),
          protein: Math.min(100, round1(scaledPro * factor)),
          carbs: Math.min(100, round1(scaledCarb * factor)),
          fat: Math.min(100, round1(scaledFat * factor)),
          fiber: Math.min(100, round1(scaledFiber * factor)),
        };
        const sizeLabel =
          effectiveManualSize === 'medium'
            ? ''
            : ` (${effectiveManualSize === 'small' ? 'Small' : 'Large'})`;
        const unitWeights: Partial<Record<FoodUnit, number>> = {
          [customUnit]: gramsPerUnit,
          ...(customUnit !== 'piece' ? { piece: gramsPerUnit } : {}),
        };
        const entry: FoodLogEntry = {
          id: `manual-food-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          date: selectedDate,
          meal: selectedMeal,
          foodId: `manual-${Date.now()}`,
          foodName: `${trimmedName}${sizeLabel}`,
          category: selectedMeal === 'evening_snack' ? 'Snack' : 'Custom Entry',
          unit: customUnit,
          quantity: round1(qtyVal),
          gramsEquivalent: Math.max(1, totalGrams),
          calories: scaledCal,
          protein: scaledPro,
          carbs: scaledCarb,
          fat: scaledFat,
          fiber: scaledFiber,
          per100g,
          unitWeights,
          timestamp: new Date().toISOString(),
        };
        await onAddFoodLog(entry);
        const mealName = MEALS.find((m) => m.id === selectedMeal)?.label ?? selectedMeal;
        showToast(`Added ${entry.foodName} (${entry.calories} kcal, ${entry.protein}g protein) to ${mealName}`);
      } else {
        const item: FoodCatalogItem = {
          id: `custom-${Date.now()}`,
          name: trimmedName,
          category: 'Custom Food',
          per100g: {
            calories: Math.min(1000, calVal),
            protein: Math.min(100, proVal),
            carbs: Math.min(100, carbVal),
            fat: Math.min(100, fatVal),
            fiber: Math.min(100, fiberVal),
          },
          unitWeights: {
            [customUnit]: Math.max(10, Number(customServingGrams) || 100),
            bowl: Math.max(10, Number(customServingGrams) || 150),
            piece: Math.max(10, Number(customServingGrams) || 100),
          },
          defaultUnit: customUnit,
          defaultQuantity: Math.max(0.1, qtyVal),
          servingNote: 'Custom label nutrition per 100g',
          source: 'custom',
        };
        await onAddCustomFood(item);
        openFoodPortionSheet(item);
      }

      // Automatically clear all input fields for quick next entry
      setCustomName('');
      setCustomQty('1');
      setCustomCal('');
      setCustomPro('');
      setCustomCarb('');
      setCustomFat('');
      setCustomFiber('');
      setCustomServingGrams('100');
      setManualSize('medium');
      setManualFormError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save the food entry.';
      showFoodSaveError(message);
    }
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

        <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-zinc-400">
          <span>
            Maint: <strong className="text-zinc-200">{targets.maintenanceCalories.toLocaleString()}</strong> kcal ·{' '}
            {targets.dailyDeltaKcal < 0
              ? `Deficit ${Math.abs(targets.dailyDeltaKcal)} kcal`
              : targets.dailyDeltaKcal > 0
              ? `Surplus +${targets.dailyDeltaKcal} kcal`
              : 'Maintenance'}
          </span>
          <span className="text-red-300">
            Protein left: <strong>{Math.max(0, round1(targets.proteinG - dayTotals.protein))}g</strong> / {targets.proteinG}g
          </span>
        </div>
      </section>

      {/* Food Tracking Hub: Photo Auto-Calorie Scanner | Search & AI | Manual Entry */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white">Log Food &amp; Auto-Count Calories</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Upload a photo, snap live camera, search any dish, or enter manually
            </p>
          </div>
          {aiProviderBadge && (
            <span className="text-[10px] font-mono px-2 py-1 rounded-lg bg-[#18181E] border border-white/10 text-zinc-400">
              {aiProviderBadge}
            </span>
          )}
        </div>

        {/* Meal Slot Tabs: Strictly 4 Meal Categories */}
        <div
          className="grid grid-cols-4 gap-1 p-1 bg-[#18181E] border border-white/[0.06] rounded-2xl"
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
              className={`min-h-[40px] min-w-0 px-0.5 sm:px-2 py-1.5 text-[10px] sm:text-xs font-semibold rounded-xl transition-colors whitespace-nowrap truncate border-b-2 ${
                selectedMeal === m.id
                  ? 'bg-red-600/20 text-white border-red-500'
                  : 'text-zinc-400 hover:text-white border-transparent'
              }`}
            >
              <span className="sm:hidden">{m.shortLabel}</span>
              <span className="hidden sm:inline">{m.label}</span>
            </button>
          ))}
        </div>

        {/* Input Method Tabs */}
        <div
          className="grid grid-cols-4 gap-1 p-1 bg-[#18181E] border border-white/[0.06] rounded-2xl"
          role="tablist"
          aria-label="Food logging method"
        >
          <button
            id="food-tab-photo"
            type="button"
            role="tab"
            aria-selected={inputMode === 'photo'}
            onClick={() => setInputMode('photo')}
            className={`min-h-[42px] px-1.5 sm:px-2.5 py-2 text-[11px] sm:text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap border-b-2 ${
              inputMode === 'photo'
                ? 'bg-red-600/20 text-white border-red-500'
                : 'text-zinc-400 hover:text-white border-transparent'
            }`}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            Photo Scan
          </button>
          <button
            id="food-tab-search"
            type="button"
            role="tab"
            aria-selected={inputMode === 'search'}
            onClick={() => setInputMode('search')}
            className={`min-h-[42px] px-1.5 sm:px-2.5 py-2 text-[11px] sm:text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap border-b-2 ${
              inputMode === 'search'
                ? 'bg-red-600/20 text-white border-red-500'
                : 'text-zinc-400 hover:text-white border-transparent'
            }`}
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            Search &amp; AI
          </button>
          <button
            id="food-tab-prompt"
            type="button"
            role="tab"
            aria-selected={inputMode === 'prompt'}
            onClick={() => setInputMode('prompt')}
            className={`min-h-[42px] px-1.5 sm:px-2.5 py-2 text-[11px] sm:text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap border-b-2 ${
              inputMode === 'prompt'
                ? 'bg-red-600/20 text-white border-red-500'
                : 'text-zinc-400 hover:text-white border-transparent'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            Prompt
          </button>
          <button
            id="food-tab-manual"
            type="button"
            role="tab"
            aria-selected={inputMode === 'manual'}
            onClick={() => setInputMode('manual')}
            className={`min-h-[42px] px-1.5 sm:px-2.5 py-2 text-[11px] sm:text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap border-b-2 ${
              inputMode === 'manual'
                ? 'bg-red-600/20 text-white border-red-500'
                : 'text-zinc-400 hover:text-white border-transparent'
            }`}
          >
            <PenLine className="w-3.5 h-3.5 shrink-0" />
            Manual
          </button>
        </div>

        {/* 1. MEAL PHOTO UPLOAD & IN-APP LIVE CAMERA */}
        {inputMode === 'photo' && (
          <div role="tabpanel" aria-labelledby="food-tab-photo" className="space-y-3">
            {cameraOpen ? (
              <div className="p-3 rounded-2xl bg-[#18181E] border border-red-500/40 space-y-3">
                <div className="relative rounded-xl overflow-hidden bg-black aspect-[4/3]">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={captureLiveCameraFrame}
                    className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2"
                  >
                    <Camera className="w-4 h-4" />
                    Capture &amp; Count Calories
                  </button>
                  <button
                    type="button"
                    onClick={stopLiveCamera}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#09090B] border border-white/15 text-zinc-300 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : !aiImagePreview ? (
              <div className="border border-dashed border-zinc-700 bg-[#18181E] rounded-2xl p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-red-600/15 border border-red-500/35 flex items-center justify-center shrink-0">
                    <ImagePlus className="w-5 h-5 text-red-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">Upload or Snap Meal Photo</p>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Choose a file from device/gallery or open live camera directly
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label htmlFor="meal-photo-native" className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                      Choose Photo / File (all formats)
                    </label>
                    <input
                      id="meal-photo-native"
                      ref={photoInputRef}
                      type="file"
                      onChange={(e) => void handleImageUpload(e)}
                      className="block w-full text-xs text-zinc-300 bg-[#09090B] border border-white/15 rounded-xl p-1.5 cursor-pointer file:mr-3 file:min-h-[42px] file:px-4 file:py-2 file:rounded-lg file:border-0 file:bg-red-600 file:hover:bg-red-500 file:text-white file:text-xs file:font-bold file:cursor-pointer"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => void startLiveCamera()}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#09090B] border border-red-500/45 hover:bg-red-600/15 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Video className="w-4 h-4 text-red-400 shrink-0" />
                    Open Live Camera in App (Mobile Backup)
                  </button>
                </div>

                {cameraError && (
                  <p role="alert" className="text-xs text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-xl px-3 py-2">
                    {cameraError}
                  </p>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-[#18181E] border border-red-500/30 space-y-3">
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={aiImagePreview}
                      alt="Uploaded meal preview"
                      className="w-14 h-14 rounded-xl object-cover shrink-0 border border-white/10"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white">Meal photo</p>
                      <p role="status" aria-live="polite" className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                        {aiLoading
                          ? 'Scanning plate & counting calories...'
                          : detectedPlateRows.length > 0
                          ? `${detectedPlateRows.length} item${detectedPlateRows.length === 1 ? '' : 's'} · ${detectedPlateTotals.calories} kcal`
                          : 'Tap Re-Scan if needed'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAiImagePreview(null);
                      setAiImageBase64(null);
                      setAiImageMime(null);
                      setDetectedPlateRows([]);
                    }}
                    aria-label="Remove meal photo"
                    className="w-9 h-9 rounded-xl bg-[#09090B] text-zinc-400 hover:text-red-400 flex items-center justify-center shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    id="meal-photo-replace"
                    ref={replacePhotoInputRef}
                    type="file"
                    aria-label="Upload a different meal photo"
                    onChange={(e) => void handleImageUpload(e)}
                    className="block w-full text-xs text-zinc-300 bg-[#09090B] border border-white/10 rounded-xl p-1 cursor-pointer file:mr-2.5 file:min-h-[36px] file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-zinc-800 file:hover:bg-zinc-700 file:text-white file:text-xs file:font-semibold file:cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => void startLiveCamera()}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-[#09090B] border border-white/15 hover:border-red-500/50 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Video className="w-3.5 h-3.5 text-red-400" />
                    Snap New Photo
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    aria-label="Optional dish hint"
                    placeholder="Optional hint (e.g. 2 masala dosa, small poori)..."
                    value={photoHint}
                    onChange={(e) => setPhotoHint(e.target.value)}
                    className="w-full flex-1 min-h-[44px] px-3 py-2 text-base sm:text-xs bg-[#09090B] text-white placeholder:text-zinc-500 border border-white/10 rounded-xl"
                  />
                  <button
                    type="button"
                    disabled={aiLoading || !aiImageBase64}
                    onClick={() => void runAISearch(photoHint, aiImageBase64, aiImageMime)}
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-xl flex items-center justify-center gap-1.5 shrink-0"
                  >
                    {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {aiLoading ? 'Scanning...' : 'Re-Scan'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. SEARCH & AI NUTRITION ESTIMATE */}
        {inputMode === 'search' && (
          <div role="tabpanel" aria-labelledby="food-tab-search" className="space-y-2.5">
            <search>
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    aria-label="Search any food or dish"
                    placeholder="Search dosa, poori, idli, chicken..."
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setAiError(null);
                    }}
                    className="w-full min-h-[48px] pl-10 pr-3 py-2.5 text-base sm:text-sm bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="submit"
                  disabled={aiLoading || !searchQuery.trim()}
                  aria-label="Analyze food with AI"
                  className="h-12 px-4 rounded-2xl bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>{aiLoading ? 'Finding...' : 'AI Find'}</span>
                </motion.button>
              </form>
            </search>

            {searchQuery.trim().length > 0 && (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => void runAISearch(searchQuery, null, null)}
                  className="w-full p-3.5 rounded-2xl bg-red-600/15 border border-red-500/40 hover:bg-red-600/20 text-left flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                      {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-white truncate">
                        Estimate calories for &ldquo;{searchQuery.trim()}&rdquo;
                      </p>
                      <p className="text-[11px] text-red-200/80">
                        Includes Small / Medium / Large size scaling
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
                          <span className="text-[10px] text-red-400 font-semibold">Pick unit &amp; qty</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 3. PROMPT MODE: Text + Optional Photo for AI Analysis */}
        {inputMode === 'prompt' && (
          <div role="tabpanel" aria-labelledby="food-tab-prompt" className="space-y-3">
            <div className="p-4 bg-[#18181E] border border-white/[0.08] rounded-2xl space-y-4">
              <div>
                <p className="text-xs font-semibold text-zinc-200">
                  Describe Your Meal to {MEALS.find((m) => m.id === selectedMeal)?.label}
                </p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Type what you ate (e.g. "2 masala dosa with sambar", "chicken biryani 300g") and optionally add a photo
                </p>
              </div>

              <div className="space-y-3">
                <label htmlFor="prompt-text" className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                  What did you eat? *
                </label>
                <textarea
                  id="prompt-text"
                  required
                  placeholder="e.g. 2 masala dosa with sambar and chutney, or chicken biryani 300g, or just 'paneer butter masala with 2 naan'..."
                  value={promptText}
                  onChange={(e) => {
                    setPromptText(e.target.value);
                    setAiError(null);
                  }}
                  rows={3}
                  className="w-full min-h-[90px] px-3 py-2.5 text-base sm:text-sm bg-[#09090B] text-white placeholder:text-zinc-500 border border-white/10 rounded-xl resize-none focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>

              <div className="space-y-3 pt-2 border-t border-white/[0.06]">
                <label className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                  <ImagePlus className="w-4 h-4 text-red-400 shrink-0" />
                  Add Photo (Optional)
                </label>
                {promptImagePreview ? (
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={promptImagePreview}
                        alt="Meal photo preview"
                        className="w-14 h-14 rounded-xl object-cover shrink-0 border border-white/10"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white">Photo attached</p>
                        <p className="text-[11px] text-zinc-400">Will be analyzed with your description</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPromptImagePreview(null);
                        setPromptImageBase64(null);
                        setPromptImageMime(null);
                        if (promptImageInputRef.current) promptImageInputRef.current.value = '';
                      }}
                      aria-label="Remove meal photo"
                      className="w-9 h-9 rounded-xl bg-[#09090B] text-zinc-400 hover:text-red-400 flex items-center justify-center shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <input
                    ref={promptImageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setAiError(null);
                      try {
                        const { dataUrl, base64, mime } = await compressMealPhotoForAI(file);
                        setPromptImagePreview(dataUrl);
                        setPromptImageBase64(base64);
                        setPromptImageMime(mime);
                      } catch (err) {
                        setAiError(err instanceof Error ? err.message : 'Failed to read meal image.');
                      }
                    }}
                    className="block w-full text-xs text-zinc-300 bg-[#09090B] border border-white/15 rounded-xl p-1.5 cursor-pointer file:mr-3 file:min-h-[42px] file:px-4 file:py-2 file:rounded-lg file:border-0 file:bg-red-600 file:hover:bg-red-500 file:text-white file:text-xs file:font-bold file:cursor-pointer"
                  />
                )}
              </div>

              <button
                type="button"
                disabled={aiLoading || !promptText.trim()}
                onClick={() => void runAISearch(promptText, promptImageBase64, promptImageMime)}
                className="w-full min-h-[48px] px-4 py-2.5 text-sm font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-xl flex items-center justify-center gap-2 transition-colors"
              >
                {aiLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Analyze
                  </>
                )}
              </button>
            </div>

            {/* AI Analysis Results - Show detected items for review before adding */}
            {detectedPlateRows.length > 0 && (
              <div className="space-y-3 pt-1">
                {/* Chat-like AI Response */}
                {aiTextResponse && (
                  <div className="flex items-start gap-3 p-3 rounded-2xl bg-[#0A0A0C] border border-white/10">
                    <div className="w-8 h-8 rounded-full bg-red-600/20 border border-red-500/30 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4 text-red-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-red-300 mb-1">AfzyFit AI</p>
                      <p className="text-sm text-zinc-100 leading-relaxed whitespace-pre-wrap">{aiTextResponse}</p>
                    </div>
                  </div>
                )}

                <div className="p-3.5 rounded-2xl bg-red-600/15 border border-red-500/40 space-y-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-red-300 font-semibold">
                      AI Analysis Result ({detectedPlateRows.length} item{detectedPlateRows.length === 1 ? '' : 's'})
                    </p>
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-0.5">
                      <span className="text-xl font-extrabold font-mono tabular-nums text-white">
                        {detectedPlateTotals.calories.toLocaleString()} kcal
                      </span>
                      <span className="text-xs font-mono tabular-nums text-zinc-300">
                        · P {detectedPlateTotals.protein}g · C {detectedPlateTotals.carbs}g · F {detectedPlateTotals.fat}g
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleLogAllDetectedPlate}
                      className="flex-1 sm:flex-none min-h-[42px] px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4 shrink-0" />
                      Add All ({detectedPlateTotals.calories} kcal) to {MEALS.find((m) => m.id === selectedMeal)?.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDetectedPlateRows([]);
                        setAiSources([]);
                        setAiTextResponse(null);
                        setPromptText('');
                        setPromptImagePreview(null);
                        setPromptImageBase64(null);
                        setPromptImageMime(null);
                        if (promptImageInputRef.current) promptImageInputRef.current.value = '';
                      }}
                      aria-label="Clear analysis"
                      className="min-h-[42px] px-3 text-xs font-medium text-zinc-300 hover:text-white bg-[#18181E] border border-white/10 rounded-xl shrink-0"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-2xl overflow-hidden bg-[#18181E]">
                  {detectedPlateRows.map((row, idx) => {
                    const rowUnits = getAvailableUnitsForFood(row.item);
                    const rowSupportsSize = supportsPortionSize(row.item.name, row.unit);
                    const effectiveRowSize: PortionSize = rowSupportsSize ? row.size : 'medium';
                    const mult = getSizeMultiplier(effectiveRowSize);
                    const rowCalc = calculateFoodNutrition(
                      row.item.per100g,
                      scaleUnitWeights(row.item.unitWeights, mult),
                      row.unit,
                      row.unit === 'g' || row.unit === 'ml' ? row.quantity * mult : row.quantity
                    );
                    return (
                      <div
                        key={row.item.id}
                        className="px-3.5 py-3 space-y-2.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-3"
                      >
                        <div className="flex items-start justify-between gap-2 min-w-0 sm:flex-1">
                          <button
                            type="button"
                            onClick={() => openFoodPortionSheet(row.item)}
                            className="text-left min-w-0 flex-1"
                          >
                            <p className="text-sm font-semibold text-white truncate">{row.item.name}</p>
                            <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                              {rowCalc.gramsEquivalent}g · P {rowCalc.protein}g · C {rowCalc.carbs}g · F {rowCalc.fat}g
                            </p>
                          </button>
                          <span className="sm:hidden text-sm font-bold font-mono tabular-nums text-red-400 whitespace-nowrap shrink-0">
                            {rowCalc.calories} kcal
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {rowSupportsSize && (
                            <select
                              aria-label={`Size for ${row.item.name}`}
                              value={row.size}
                              onChange={(e) => {
                                const nextSize = e.target.value as PortionSize;
                                setDetectedPlateRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, size: nextSize } : r))
                                );
                              }}
                              className="min-h-[38px] px-1.5 py-1 text-xs bg-[#09090B] text-zinc-200 border border-white/10 rounded-xl"
                            >
                              <option value="small">Small</option>
                              <option value="medium">Med</option>
                              <option value="large">Large</option>
                            </select>
                          )}
                          <input
                            type="number"
                            step="any"
                            min="0.1"
                            aria-label={`Quantity for ${row.item.name}`}
                            value={row.quantity}
                            onChange={(e) => {
                              const nextQty = Math.max(0.1, Number(e.target.value) || 0.1);
                              setDetectedPlateRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, quantity: nextQty } : r))
                              );
                            }}
                            className="w-14 min-h-[38px] px-2 py-1 text-xs font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                          />
                          <select
                            aria-label={`Unit for ${row.item.name}`}
                            value={row.unit}
                            onChange={(e) => {
                              const nextUnit = e.target.value as FoodUnit;
                              setDetectedPlateRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, unit: nextUnit } : r))
                              );
                            }}
                            className="flex-1 sm:flex-none min-h-[38px] px-2 py-1 text-xs bg-[#09090B] text-white border border-white/10 rounded-xl"
                          >
                            {rowUnits.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                          <span className="hidden sm:inline-block w-16 text-right text-sm font-bold font-mono tabular-nums text-red-400">
                            {rowCalc.calories} kcal
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              setFoodSaveError(null);
                              try {
                                const calc = await logCatalogItem(row.item, row.unit, row.quantity, row.size);
                                showToast(`Added ${row.item.name} (${calc.calories} kcal)`);
                                setDetectedPlateRows((prev) => prev.filter((_, i) => i !== idx));
                                if (detectedPlateRows.length === 1) {
                                  setPromptText('');
                                  setPromptImagePreview(null);
                                  setPromptImageBase64(null);
                                  setPromptImageMime(null);
                                  setAiTextResponse(null);
                                  if (promptImageInputRef.current) promptImageInputRef.current.value = '';
                                }
                              } catch (err) {
                                showFoodSaveError(
                                  err instanceof Error ? err.message : 'Could not save the food entry.'
                                );
                              }
                            }}
                            className="min-h-[38px] px-3 py-1 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-500 whitespace-nowrap"
                          >
                            + Add
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDetectedPlateRows((prev) => prev.filter((_, i) => i !== idx));
                              // Clear AI response if no items left
                              if (detectedPlateRows.length === 1) {
                                setAiTextResponse(null);
                              }
                            }}
                            aria-label={`Dismiss ${row.item.name}`}
                            className="min-w-[32px] min-h-[38px] flex items-center justify-center text-zinc-500 hover:text-red-400"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {aiSources.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] text-zinc-500">Sources:</span>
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
          </div>
        )}

        {/* 4. DEDICATED CUSTOM / MANUAL FOOD ENTRY */}
        {inputMode === 'manual' && (
          <div role="tabpanel" aria-labelledby="food-tab-manual">
            <form onSubmit={handleCreateCustomFood} className="p-4 bg-[#18181E] border border-white/[0.08] rounded-2xl space-y-3" noValidate>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-zinc-200">
                    Add Custom Food / Snack to {MEALS.find((m) => m.id === selectedMeal)?.label}
                  </p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Supports any custom food, quantity, serving size, calories, and macros
                  </p>
                </div>
                <div className="flex items-center gap-1 p-0.5 bg-[#09090B] rounded-xl border border-white/10">
                  <button
                    type="button"
                    onClick={() => setManualMode('direct')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors ${
                      manualMode === 'direct' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    This Meal
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualMode('library')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors ${
                      manualMode === 'library' ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Per 100g Label
                  </button>
                </div>
              </div>

              {manualMode === 'direct' && supportsPortionSize(customName, customUnit) && (
                <div>
                  <span className="block text-[11px] font-medium text-zinc-400 mb-1">Portion Size (Dosa / Poori / Chapathi)</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SIZE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setManualSize(opt.id)}
                        className={`min-h-[38px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                          manualSize === opt.id
                            ? 'bg-red-600 text-white border-red-500'
                            : 'bg-[#09090B] text-zinc-300 border-white/10 hover:border-white/25'
                        }`}
                      >
                        {opt.label} ({opt.multiplier}×)
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-5">
                  <label htmlFor="manual-food-name" className="block text-[11px] font-medium text-zinc-400 mb-1">
                    Food Name *
                  </label>
                  <input
                    ref={manualNameInputRef}
                    id="manual-food-name"
                    type="text"
                    required
                    placeholder={
                      selectedMeal === 'evening_snack'
                        ? 'e.g. Roasted Makhana, Protein Shake, Sprouts'
                        : 'e.g. Paneer Bhurji, Oats, Boiled Eggs'
                    }
                    value={customName}
                    onChange={(e) => {
                      setCustomName(e.target.value);
                      setManualFormError(null);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#09090B] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="manual-food-qty" className="block text-[11px] font-medium text-zinc-400 mb-1">
                    Quantity *
                  </label>
                  <input
                    id="manual-food-qty"
                    type="number"
                    step="any"
                    min="0.1"
                    required
                    value={customQty}
                    onChange={(e) => {
                      setCustomQty(e.target.value);
                      setManualFormError(null);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#09090B] text-white font-mono border border-white/10 rounded-xl"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="manual-food-unit" className="block text-[11px] font-medium text-zinc-400 mb-1">
                    Serving Size
                  </label>
                  <select
                    id="manual-food-unit"
                    value={customUnit}
                    onChange={(e) => {
                      const nextU = e.target.value as FoodUnit;
                      setCustomUnit(nextU);
                      setCustomServingGrams(String(getUnitGramWeight(nextU, {})));
                    }}
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#09090B] text-white border border-white/10 rounded-xl"
                  >
                    {(Object.keys(UNIT_LABELS) as FoodUnit[]).map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABELS[u]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="manual-food-grams" className="block text-[11px] font-medium text-zinc-400 mb-1">
                    {manualMode === 'direct' ? 'g / serving' : '1 Serving (g)'}
                  </label>
                  <input
                    id="manual-food-grams"
                    type="number"
                    min="1"
                    value={customServingGrams}
                    onChange={(e) => setCustomServingGrams(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#09090B] text-white font-mono border border-white/10 rounded-xl"
                  />
                </div>
              </div>

              {manualMode === 'direct' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <span>Nutrition values entered below are:</span>
                  <div className="flex items-center gap-1 p-0.5 bg-[#09090B] rounded-lg border border-white/10">
                    <button
                      type="button"
                      onClick={() => setCustomNutritionBasis('per_serving')}
                      className={`px-2 py-1 rounded-md font-semibold ${
                        customNutritionBasis === 'per_serving'
                          ? 'bg-red-600/80 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Per Serving (× Qty)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomNutritionBasis('total')}
                      className={`px-2 py-1 rounded-md font-semibold ${
                        customNutritionBasis === 'total'
                          ? 'bg-red-600/80 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Total for Entry
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div>
                  <label htmlFor="manual-food-kcal" className="block text-[11px] text-zinc-400 mb-1">
                    Calories (kcal) *
                  </label>
                  <input
                    id="manual-food-kcal"
                    type="number"
                    step="0.1"
                    min="0"
                    required
                    placeholder="250"
                    value={customCal}
                    onChange={(e) => {
                      setCustomCal(e.target.value);
                      setManualFormError(null);
                    }}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-base sm:text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="manual-food-pro" className="block text-[11px] text-zinc-400 mb-1">
                    Protein (g)
                  </label>
                  <input
                    id="manual-food-pro"
                    type="number"
                    step="0.1"
                    min="0"
                    placeholder="0"
                    value={customPro}
                    onChange={(e) => setCustomPro(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-base sm:text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="manual-food-carb" className="block text-[11px] text-zinc-400 mb-1">
                    Carbs (g)
                  </label>
                  <input
                    id="manual-food-carb"
                    type="number"
                    step="0.1"
                    min="0"
                    placeholder="0"
                    value={customCarb}
                    onChange={(e) => setCustomCarb(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-base sm:text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="manual-food-fat" className="block text-[11px] text-zinc-400 mb-1">
                    Fat (g)
                  </label>
                  <input
                    id="manual-food-fat"
                    type="number"
                    step="0.1"
                    min="0"
                    placeholder="0"
                    value={customFat}
                    onChange={(e) => setCustomFat(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-base sm:text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="manual-food-fiber" className="block text-[11px] text-zinc-400 mb-1">
                    Fiber (g)
                  </label>
                  <input
                    id="manual-food-fiber"
                    type="number"
                    step="0.1"
                    min="0"
                    placeholder="0"
                    value={customFiber}
                    onChange={(e) => setCustomFiber(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-base sm:text-xs bg-[#09090B] text-white font-mono border border-white/10 rounded-xl"
                  />
                </div>
              </div>

              {manualMode === 'direct' && customCal.trim() !== '' && (
                <div className="px-3 py-2 rounded-xl bg-[#09090B] border border-white/[0.06] text-[11px] font-mono tabular-nums text-zinc-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-zinc-400">Entry Preview:</span>
                  <span>
                    {Math.max(0.1, Number(customQty) || 1)} {customUnit}
                  </span>
                  <span className="text-red-400 font-bold">
                    {Math.round(
                      (Number(customCal) || 0) *
                        (customNutritionBasis === 'per_serving'
                          ? Math.max(0.1, Number(customQty) || 1)
                          : 1)
                    )}{' '}
                    kcal
                  </span>
                  <span>
                    P{' '}
                    {round1(
                      (Number(customPro) || 0) *
                        (customNutritionBasis === 'per_serving'
                          ? Math.max(0.1, Number(customQty) || 1)
                          : 1)
                    )}
                    g · C{' '}
                    {round1(
                      (Number(customCarb) || 0) *
                        (customNutritionBasis === 'per_serving'
                          ? Math.max(0.1, Number(customQty) || 1)
                          : 1)
                    )}
                    g · F{' '}
                    {round1(
                      (Number(customFat) || 0) *
                        (customNutritionBasis === 'per_serving'
                          ? Math.max(0.1, Number(customQty) || 1)
                          : 1)
                    )}
                    g
                  </span>
                </div>
              )}

              {manualFormError && (
                <p role="alert" className="text-xs text-red-400">
                  {manualFormError}
                </p>
              )}

              <button
                type="submit"
                className="w-full sm:w-auto min-h-[44px] px-5 py-2 text-xs sm:text-sm font-bold bg-red-600 text-white rounded-xl hover:bg-red-500 transition-colors flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                {manualMode === 'direct'
                  ? `Add to ${MEALS.find((m) => m.id === selectedMeal)?.label}`
                  : 'Save & Select Portion'}
              </button>
            </form>
          </div>
        )}

        {addedToast && typeof document !== 'undefined' && createPortal(
          <div role="status" aria-live="polite" className="fixed bottom-24 sm:bottom-6 right-4 z-[60] max-w-[calc(100vw-2rem)] text-xs text-emerald-300 bg-emerald-950/90 backdrop-blur border border-emerald-500/40 rounded-2xl px-3.5 py-2.5 flex items-center gap-2 shadow-lg shadow-emerald-950/40">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{addedToast}</span>
          </div>,
          document.body
        )}

        {foodSaveError && typeof document !== 'undefined' && createPortal(
          <div role="alert" className="fixed bottom-24 sm:bottom-6 right-4 z-[60] max-w-[calc(100vw-2rem)] text-xs text-red-300 bg-red-950/90 backdrop-blur border border-red-500/40 rounded-2xl px-3.5 py-2.5 shadow-lg shadow-red-950/40">
            {foodSaveError}
          </div>,
          document.body
        )}

        {aiError && (
          <p role="alert" className="text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-2xl px-3.5 py-2.5">
            {aiError}
          </p>
        )}

        {/* AUTO-COUNTED DETECTED PLATE ITEMS BREAKDOWN (for Photo/Search modes only - Prompt has its own) */}
        {detectedPlateRows.length > 0 && inputMode !== 'prompt' && (
          <div className="space-y-3 pt-1">
            <div className="p-3.5 rounded-2xl bg-red-600/15 border border-red-500/40 space-y-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-red-300 font-semibold">
                  Auto-Counted Meal Total ({detectedPlateRows.length} item{detectedPlateRows.length === 1 ? '' : 's'})
                </p>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-0.5">
                  <span className="text-xl font-extrabold font-mono tabular-nums text-white">
                    {detectedPlateTotals.calories.toLocaleString()} kcal
                  </span>
                  <span className="text-xs font-mono tabular-nums text-zinc-300">
                    · P {detectedPlateTotals.protein}g · C {detectedPlateTotals.carbs}g · F {detectedPlateTotals.fat}g
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleLogAllDetectedPlate}
                  className="flex-1 sm:flex-none min-h-[42px] px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  Add All ({detectedPlateTotals.calories} kcal) to {MEALS.find((m) => m.id === selectedMeal)?.label}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDetectedPlateRows([]);
                    setAiSources([]);
                  }}
                  aria-label="Clear detected foods"
                  className="min-h-[42px] px-3 text-xs font-medium text-zinc-300 hover:text-white bg-[#18181E] border border-white/10 rounded-xl shrink-0"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-2xl overflow-hidden bg-[#18181E]">
              {detectedPlateRows.map((row, idx) => {
                const rowUnits = getAvailableUnitsForFood(row.item);
                const rowSupportsSize = supportsPortionSize(row.item.name, row.unit);
                const effectiveRowSize: PortionSize = rowSupportsSize ? row.size : 'medium';
                const mult = getSizeMultiplier(effectiveRowSize);
                const rowCalc = calculateFoodNutrition(
                  row.item.per100g,
                  scaleUnitWeights(row.item.unitWeights, mult),
                  row.unit,
                  row.unit === 'g' || row.unit === 'ml' ? row.quantity * mult : row.quantity
                );
                return (
                  <div
                    key={row.item.id}
                    className="px-3.5 py-3 space-y-2.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-3"
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0 sm:flex-1">
                      <button
                        type="button"
                        onClick={() => openFoodPortionSheet(row.item)}
                        className="text-left min-w-0 flex-1"
                      >
                        <p className="text-sm font-semibold text-white truncate">{row.item.name}</p>
                        <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                          {rowCalc.gramsEquivalent}g · P {rowCalc.protein}g · C {rowCalc.carbs}g · F {rowCalc.fat}g
                        </p>
                      </button>
                      <span className="sm:hidden text-sm font-bold font-mono tabular-nums text-red-400 whitespace-nowrap shrink-0">
                        {rowCalc.calories} kcal
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {rowSupportsSize && (
                        <select
                          aria-label={`Size for ${row.item.name}`}
                          value={row.size}
                          onChange={(e) => {
                            const nextSize = e.target.value as PortionSize;
                            setDetectedPlateRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, size: nextSize } : r))
                            );
                          }}
                          className="min-h-[38px] px-1.5 py-1 text-xs bg-[#09090B] text-zinc-200 border border-white/10 rounded-xl"
                        >
                          <option value="small">Small</option>
                          <option value="medium">Med</option>
                          <option value="large">Large</option>
                        </select>
                      )}
                      <input
                        type="number"
                        step="any"
                        min="0.1"
                        aria-label={`Quantity for ${row.item.name}`}
                        value={row.quantity}
                        onChange={(e) => {
                          const nextQty = Math.max(0.1, Number(e.target.value) || 0.1);
                          setDetectedPlateRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, quantity: nextQty } : r))
                          );
                        }}
                        className="w-14 min-h-[38px] px-2 py-1 text-xs font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                      />
                      <select
                        aria-label={`Unit for ${row.item.name}`}
                        value={row.unit}
                        onChange={(e) => {
                          const nextUnit = e.target.value as FoodUnit;
                          setDetectedPlateRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, unit: nextUnit } : r))
                          );
                        }}
                        className="flex-1 sm:flex-none min-h-[38px] px-2 py-1 text-xs bg-[#09090B] text-white border border-white/10 rounded-xl"
                      >
                        {rowUnits.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                      <span className="hidden sm:inline-block w-16 text-right text-sm font-bold font-mono tabular-nums text-red-400">
                        {rowCalc.calories} kcal
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          setFoodSaveError(null);
                          try {
                            const calc = await logCatalogItem(row.item, row.unit, row.quantity, row.size);
                            showToast(`Added ${row.item.name} (${calc.calories} kcal)`);
                            setDetectedPlateRows((prev) => prev.filter((_, i) => i !== idx));
                            if (detectedPlateRows.length === 1) {
                              setAiImagePreview(null);
                              setAiImageBase64(null);
                              setAiImageMime(null);
                              setPhotoHint('');
                              setSearchQuery('');
                            }
                          } catch (err) {
                            showFoodSaveError(
                              err instanceof Error ? err.message : 'Could not save the food entry.'
                            );
                          }
                        }}
                        className="min-h-[38px] px-3 py-1 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-500 whitespace-nowrap"
                      >
                        + Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetectedPlateRows((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`Dismiss ${row.item.name}`}
                        className="min-w-[32px] min-h-[38px] flex items-center justify-center text-zinc-500 hover:text-red-400"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {aiSources.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] text-zinc-500">Sources:</span>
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

        {/* User's Saved AI / Custom Foods */}
        {userSavedFoods.length > 0 && (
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

        {/* Collapsible Standard Reference Library */}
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
      </section>

      {/* Compact Collapsible Accordion Meal-by-Meal Daily Food Diary */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div>
            <h3 className="text-base font-bold text-white">Daily Food Diary</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Tap any meal header to expand or collapse entries
            </p>
          </div>
          <span className="px-3 py-1 rounded-xl bg-red-600/15 border border-red-500/40 text-sm font-bold font-mono tabular-nums text-red-300">
            {dayTotals.calories.toLocaleString()} kcal
          </span>
        </div>

        <div className="space-y-2.5">
          {MEALS.map((meal) => {
            const entries = dayLogs.filter((e) => e.meal === meal.id);
            const mealKcal = entries.reduce((s, e) => s + e.calories, 0);
            const mealPro = round1(entries.reduce((s, e) => s + e.protein, 0));
            const mealCarbs = round1(entries.reduce((s, e) => s + e.carbs, 0));
            const mealFat = round1(entries.reduce((s, e) => s + e.fat, 0));
            const isExpanded = expandedMeals[meal.id];

            return (
              <div
                key={meal.id}
                className={`bg-[#121216] border border-white/[0.08] border-l-4 ${meal.accentBorder} rounded-3xl overflow-hidden transition-colors`}
              >
                {/* Independent Accordion Header */}
                <div className="flex items-center justify-between gap-2 p-3.5 sm:px-5 sm:py-4">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={`meal-panel-${meal.id}`}
                    onClick={() =>
                      setExpandedMeals((prev) => ({
                        ...prev,
                        [meal.id]: !prev[meal.id],
                      }))
                    }
                    className="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2 text-left py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded-xl"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${meal.dotColor}`} />
                      <h4 className="text-sm sm:text-base font-bold text-white truncate">
                        {meal.label}
                      </h4>
                      <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                        ({entries.length})
                      </span>
                    </div>

                    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                      <span
                        className={`text-[11px] font-mono tabular-nums font-bold px-2.5 py-0.5 rounded-lg border ${meal.badgeClass}`}
                      >
                        {mealKcal} kcal
                      </span>
                      <span className="text-[11px] font-mono tabular-nums font-semibold text-zinc-300">
                        P {mealPro}g
                      </span>
                      <span className="hidden md:inline text-[11px] font-mono tabular-nums text-zinc-500">
                        · C {mealCarbs}g · F {mealFat}g
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedMeal(meal.id);
                      setInputMode('manual');
                      setExpandedMeals((prev) => ({ ...prev, [meal.id]: true }));
                      window.setTimeout(() => manualNameInputRef.current?.focus(), 60);
                    }}
                    className="min-h-[34px] px-3 py-1 rounded-xl bg-[#18181E] border border-white/10 hover:border-red-500/50 text-xs font-semibold text-zinc-200 hover:text-white shrink-0"
                  >
                    + Add
                  </button>

                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={`meal-panel-${meal.id}`}
                    aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${meal.label}`}
                    title={`${isExpanded ? 'Collapse' : 'Expand'} ${meal.label}`}
                    onClick={() =>
                      setExpandedMeals((prev) => ({
                        ...prev,
                        [meal.id]: !prev[meal.id],
                      }))
                    }
                    className="h-[34px] w-[34px] flex items-center justify-center rounded-xl bg-[#18181E] border border-white/10 text-zinc-400 hover:text-white hover:border-red-500/40 shrink-0"
                  >
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>

                {isExpanded && (
                  <div
                    id={`meal-panel-${meal.id}`}
                    className="px-3.5 sm:px-5 pb-4 pt-1 border-t border-white/[0.06] space-y-2.5"
                  >
                    {entries.length === 0 ? (
                      <p className="text-xs text-zinc-500 py-2">
                        No foods logged for {meal.label} yet. Tap &ldquo;+ Add&rdquo; above to add custom or searched items.
                      </p>
                    ) : (
                      entries.map((entry) => {
                        const entryUnits = getAvailableUnitsForFood({
                          unitWeights: entry.unitWeights,
                          defaultUnit: entry.unit,
                        });
                        return (
                          <div
                            key={entry.id}
                            className="bg-[#18181E] border border-white/[0.07] rounded-2xl p-3 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-white leading-snug break-words">
                                  {entry.foodName}
                                </p>
                                <p className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                                  {entry.quantity} {entry.unit} ({entry.gramsEquivalent.toLocaleString()}g) · P {entry.protein}g · C {entry.carbs}g · F {entry.fat}g
                                </p>
                              </div>
                              <span className={`text-sm font-bold font-mono tabular-nums whitespace-nowrap shrink-0 ${meal.kcalColor}`}>
                                {entry.calories} kcal
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  step="any"
                                  min="0.1"
                                  aria-label={`Quantity for ${entry.foodName}`}
                                  value={entry.quantity}
                                  onChange={(e) =>
                                    handleInlineEditEntry(entry, entry.unit, Number(e.target.value) || 0.1)
                                  }
                                  className="w-16 min-h-[38px] px-2 py-1 text-xs font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                                />
                                <select
                                  aria-label={`Unit for ${entry.foodName}`}
                                  value={entry.unit}
                                  onChange={(e) =>
                                    handleInlineEditEntry(entry, e.target.value as FoodUnit, entry.quantity)
                                  }
                                  className="min-h-[38px] px-2 py-1 text-xs bg-[#09090B] text-white border border-white/10 rounded-xl"
                                >
                                  {entryUnits.map((u) => (
                                    <option key={u} value={u}>
                                      {u}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openEditFoodModal(entry)}
                                  aria-label={`Edit ${entry.foodName}`}
                                  className="min-h-[38px] px-2.5 py-1 flex items-center gap-1 text-xs font-semibold text-zinc-300 hover:text-white bg-[#09090B] border border-white/10 hover:border-red-500/50 rounded-xl transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteFoodLog(entry.id)}
                                  aria-label={`Remove ${entry.foodName}`}
                                  className="min-w-[38px] min-h-[38px] flex items-center justify-center text-zinc-400 hover:text-red-400 bg-[#09090B] border border-white/10 rounded-xl transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Slide-Up Mobile-App Live Portion, Size (S/M/L) & Multi-Unit Sheet */}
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

              <div className="p-4 rounded-2xl bg-[#18181E] border border-red-500/25 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <motion.p
                      key={`${liveCalc.calories}-${unit}-${parsedQty}-${effectivePortionSize}`}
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
                      1 {showActivePortionSizes ? `${effectivePortionSize} ` : ''}
                      {unit} = {round1(getUnitGramWeight(unit, activeFood.unitWeights) * sizeMultiplier).toLocaleString()}g · Total:{' '}
                      <strong className="text-zinc-200">{liveCalc.gramsEquivalent.toLocaleString()} g</strong>
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-[#09090B] border border-white/10 text-xs font-mono tabular-nums text-zinc-200">
                    {parsedQty} {unit}
                    {showActivePortionSizes ? ` · ${effectivePortionSize}` : ''}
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

              {/* Small / Medium / Large Portion Size Selector (only for breads/discrete tiffin items like dosa, poori, chapathi) */}
              {showActivePortionSizes && (
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-zinc-300">
                    Size (Small / Medium / Large)
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {SIZE_OPTIONS.map((opt) => {
                      const active = portionSize === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPortionSize(opt.id)}
                          className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            active
                              ? 'bg-red-600 text-white border-red-500'
                              : 'bg-[#18181E] text-zinc-300 border-white/10 hover:border-red-500/40'
                          }`}
                        >
                          {opt.label} <span className="opacity-75 font-mono">({opt.multiplier}×)</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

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
                        {UNIT_LABELS[u]} ({round1(getUnitGramWeight(u, activeFood.unitWeights) * sizeMultiplier)}g)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {availableUnits.map((u) => {
                    const isSelected = u === unit;
                    const gWeight = round1(getUnitGramWeight(u, activeFood.unitWeights) * sizeMultiplier);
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

              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={handleLogActiveFood}
                disabled={parsedQty <= 0}
                className="w-full min-h-[50px] py-3 px-4 text-sm font-bold bg-red-600 text-white rounded-2xl hover:bg-red-500 disabled:opacity-40 transition-colors flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Add {parsedQty} {unit}
                {showActivePortionSizes ? ` (${effectivePortionSize})` : ''} to {MEALS.find((m) => m.id === selectedMeal)?.label} · {liveCalc.calories} kcal
              </motion.button>
            </motion.section>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Logged Food Entry Modal */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            onClick={() => setEditingEntry(null)}
            className="fixed inset-0 bg-black/75"
            aria-hidden="true"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`Edit ${editingEntry.foodName}`}
            className="relative z-10 w-full sm:max-w-md max-h-[90vh] overflow-y-auto bg-[#121216] border border-white/10 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-wider text-red-400 font-semibold">
                  Edit Logged Food
                </p>
                <h3 className="text-base font-bold text-white truncate">{editingEntry.foodName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                aria-label="Close food editor"
                className="w-9 h-9 rounded-xl bg-[#18181E] border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedFood} className="space-y-3">
              <div>
                <label htmlFor="edit-food-meal" className="block text-xs text-zinc-400 mb-1">
                  Meal Slot
                </label>
                <select
                  id="edit-food-meal"
                  value={editMeal}
                  onChange={(e) => setEditMeal(e.target.value as MealType)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
                >
                  {MEALS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="edit-food-qty" className="block text-xs text-zinc-400 mb-1">
                    Quantity
                  </label>
                  <input
                    id="edit-food-qty"
                    type="number"
                    step="any"
                    min="0.1"
                    value={editQtyStr}
                    onChange={(e) => {
                      setEditQtyStr(e.target.value);
                      recalculateEditModalFromPortion(editUnit, Number(e.target.value) || 0.1);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 text-base font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-food-unit" className="block text-xs text-zinc-400 mb-1">
                    Unit
                  </label>
                  <select
                    id="edit-food-unit"
                    value={editUnit}
                    onChange={(e) => {
                      const nextU = e.target.value as FoodUnit;
                      setEditUnit(nextU);
                      recalculateEditModalFromPortion(nextU, Number(editQtyStr) || 1);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
                  >
                    {getAvailableUnitsForFood({
                      unitWeights: editingEntry.unitWeights,
                      defaultUnit: editingEntry.unit,
                    }).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div>
                  <label htmlFor="edit-food-kcal" className="block text-[11px] text-zinc-400 mb-1">
                    Calories (kcal)
                  </label>
                  <input
                    id="edit-food-kcal"
                    type="number"
                    min="0"
                    value={editCaloriesStr}
                    onChange={(e) => setEditCaloriesStr(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-food-pro" className="block text-[11px] text-zinc-400 mb-1">
                    Protein (g)
                  </label>
                  <input
                    id="edit-food-pro"
                    type="number"
                    step="0.1"
                    min="0"
                    value={editProteinStr}
                    onChange={(e) => setEditProteinStr(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-food-carb" className="block text-[11px] text-zinc-400 mb-1">
                    Carbs (g)
                  </label>
                  <input
                    id="edit-food-carb"
                    type="number"
                    step="0.1"
                    min="0"
                    value={editCarbsStr}
                    onChange={(e) => setEditCarbsStr(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-food-fat" className="block text-[11px] text-zinc-400 mb-1">
                    Fat (g)
                  </label>
                  <input
                    id="edit-food-fat"
                    type="number"
                    step="0.1"
                    min="0"
                    value={editFatStr}
                    onChange={(e) => setEditFatStr(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-food-fiber" className="block text-[11px] text-zinc-400 mb-1">
                    Fiber (g)
                  </label>
                  <input
                    id="edit-food-fiber"
                    type="number"
                    step="0.1"
                    min="0"
                    value={editFiberStr}
                    onChange={(e) => setEditFiberStr(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="flex-1 min-h-[44px] px-4 py-2 text-sm font-semibold bg-[#18181E] border border-white/10 text-zinc-300 rounded-xl hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[44px] px-4 py-2 text-sm font-bold bg-red-600 text-white rounded-xl hover:bg-red-500"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
};
