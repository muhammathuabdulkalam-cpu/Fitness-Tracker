import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  FileText,
  FileUp,
  Flame,
  Pencil,
  Scale,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  CultAnalysisResult,
  CultExtractedMetrics,
  FitnessGoal,
  FoodLogEntry,
  TransformationPhoto,
  UserProfile,
  WeightEntry,
} from '../types/fitness';
import {
  calculateBMI,
  calculateDailyTargets,
  extractBodyComposition,
  getRecentDates,
  normalizeWeeklyPaceForGoal,
  resolveFitnessGoal,
  round1,
  round2,
} from '../utils/fitnessMath';
import { readApiResponse } from '../utils/apiResponse';
import { TransformationGallery } from './TransformationGallery';

interface WeightCultViewProps {
  selectedDate: string;
  profile: UserProfile;
  weightEntries: WeightEntry[];
  cultAnalyses: CultAnalysisResult[];
  foodLogs: FoodLogEntry[];
  transformationPhotos: TransformationPhoto[];
  onAddWeightEntry: (
    entry: WeightEntry,
    options?: { allowOverwriteManual?: boolean }
  ) => Promise<void> | void;
  onDeleteWeightEntry: (id: string) => void;
  onAddCultAnalysis: (analysis: CultAnalysisResult) => Promise<void> | void;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void> | void;
  onUploadTransformationPhoto: (params: {
    date: string;
    file: File;
    weightKg?: number;
    note?: string;
  }) => Promise<{ photoUrl: string; storagePath?: string; mode: 'storage' | 'compact' } | null>;
  onDeleteTransformationPhoto: (photo: TransformationPhoto) => Promise<void>;
  initialSubTab?: 'weight' | 'cult' | 'photos';
}

const PACE_OPTIONS_BY_GOAL: Record<FitnessGoal, Array<{ label: string; value: number }>> = {
  weight_loss: [
    { label: 'Mild Cut (-0.25 kg/wk)', value: -0.25 },
    { label: 'Steady Cut (-0.5 kg/wk)', value: -0.5 },
    { label: 'Aggressive Cut (-0.75 kg/wk)', value: -0.75 },
  ],
  maintenance: [{ label: 'Maintain Weight (0 kg/wk)', value: 0 }],
  muscle_gain: [
    { label: 'Lean Gain (+0.25 kg/wk)', value: 0.25 },
    { label: 'Steady Gain (+0.5 kg/wk)', value: 0.5 },
  ],
};

type TrendChartMetric =
  | 'weight'
  | 'bodyFat'
  | 'muscle'
  | 'bmi'
  | 'maintenance'
  | 'nutrition';

export const WeightCultView: React.FC<WeightCultViewProps> = ({
  selectedDate,
  profile,
  weightEntries,
  cultAnalyses,
  foodLogs,
  transformationPhotos,
  onAddWeightEntry,
  onDeleteWeightEntry,
  onAddCultAnalysis,
  onUpdateProfile,
  onUploadTransformationPhoto,
  onDeleteTransformationPhoto,
  initialSubTab = 'weight',
}) => {
  const [subTab, setSubTab] = useState<'weight' | 'cult' | 'photos'>(initialSubTab);
  const [trendMetric, setTrendMetric] = useState<TrendChartMetric>('weight');

  const sortedWeights = useMemo(
    () => [...weightEntries].sort((a, b) => a.date.localeCompare(b.date)),
    [weightEntries]
  );
  const latest = sortedWeights[sortedWeights.length - 1];
  const previousWeight = sortedWeights.length >= 2 ? sortedWeights[sortedWeights.length - 2] : undefined;
  const activeAnalysis = cultAnalyses[0] ?? null;

  const bodyComp = useMemo(
    () => extractBodyComposition(latest, activeAnalysis, profile.currentWeightKg),
    [latest, activeAnalysis, profile.currentWeightKg]
  );

  // Weight Management Goal Planner state
  const [fitnessGoalInput, setFitnessGoalInput] = useState<FitnessGoal>(() =>
    resolveFitnessGoal(profile)
  );
  const [goalWeightInput, setGoalWeightInput] = useState(String(profile.goalWeightKg));
  const [weeklyPaceInput, setWeeklyPaceInput] = useState<number>(profile.weeklyPaceKg);
  const [planSavedMsg, setPlanSavedMsg] = useState<string | null>(null);
  const [planSaveError, setPlanSaveError] = useState<string | null>(null);

  // Manual Measurement Entry (Option B - No Cult Scale)
  const [entryDateInput, setEntryDateInput] = useState(selectedDate);
  const [weightInput, setWeightInput] = useState(
    String(latest?.weightKg ?? profile.currentWeightKg)
  );
  const [bodyFatInput, setBodyFatInput] = useState(
    latest?.bodyFatPercent != null ? String(latest.bodyFatPercent) : ''
  );
  const [muscleInput, setMuscleInput] = useState(
    latest?.muscleMassKg != null ? String(latest.muscleMassKg) : ''
  );
  const [skeletalMuscleInput, setSkeletalMuscleInput] = useState(
    latest?.skeletalMuscleKg != null ? String(latest.skeletalMuscleKg) : ''
  );
  const [leanMassInput, setLeanMassInput] = useState(
    latest?.leanBodyMassKg != null ? String(latest.leanBodyMassKg) : ''
  );
  const [visceralInput, setVisceralInput] = useState(
    latest?.visceralFat != null ? String(latest.visceralFat) : ''
  );
  const [waterInput, setWaterInput] = useState(
    latest?.bodyWaterPercent != null ? String(latest.bodyWaterPercent) : ''
  );
  const [boneInput, setBoneInput] = useState(
    latest?.boneMassKg != null ? String(latest.boneMassKg) : ''
  );
  const [bmrInput, setBmrInput] = useState(
    latest?.bmrKcal != null ? String(latest.bmrKcal) : ''
  );
  const [metabolicAgeInput, setMetabolicAgeInput] = useState(
    latest?.metabolicAge != null ? String(latest.metabolicAge) : ''
  );
  const [weightFeedback, setWeightFeedback] = useState<string | null>(null);
  const [weightError, setWeightError] = useState<string | null>(null);

  // Edit Weight History Entry modal state
  const [editingEntry, setEditingEntry] = useState<WeightEntry | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editWeightKg, setEditWeightKg] = useState('');
  const [editBodyFat, setEditBodyFat] = useState('');
  const [editMuscleKg, setEditMuscleKg] = useState('');
  const [editSkeletalKg, setEditSkeletalKg] = useState('');
  const [editVisceral, setEditVisceral] = useState('');
  const [editWaterPct, setEditWaterPct] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  // Option A: Cult Smart Scale PDF / Screenshot Upload + Verification Preview state
  const [reportFileName, setReportFileName] = useState<string | null>(null);
  const [reportFileBase64, setReportFileBase64] = useState<string | null>(null);
  const [reportFileMime, setReportFileMime] = useState<string | null>(null);
  const [reportPreviewUrl, setReportPreviewUrl] = useState<string | null>(null);
  const [reportRawText, setReportRawText] = useState('');
  const [analyzingCult, setAnalyzingCult] = useState(false);
  const [cultError, setCultError] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const [pendingCultPreview, setPendingCultPreview] = useState<CultAnalysisResult | null>(null);
  const [previewDraft, setPreviewDraft] = useState<CultExtractedMetrics | null>(null);
  const [previewSyncProfile, setPreviewSyncProfile] = useState(true);
  const [previewAllowManualOverwrite, setPreviewAllowManualOverwrite] = useState(false);
  const cultFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setEntryDateInput(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    setFitnessGoalInput(resolveFitnessGoal(profile));
    setGoalWeightInput(String(profile.goalWeightKg));
    setWeeklyPaceInput(profile.weeklyPaceKg);
  }, [profile]);

  useEffect(() => {
    if (latest?.weightKg) {
      setWeightInput(String(latest.weightKg));
    } else {
      setWeightInput(String(profile.currentWeightKg));
    }
  }, [latest?.weightKg, profile.currentWeightKg]);

  const mergedMetrics = useMemo(() => {
    const ext = activeAnalysis?.extractedMetrics;
    const weightKg = latest?.weightKg ?? ext?.weightKg ?? profile.currentWeightKg;
    const heightCm = ext?.heightCm && ext.heightCm > 100 ? ext.heightCm : profile.heightCm;
    const computedBmi = calculateBMI(weightKg, heightCm);
    const bmiVal = latest?.bmi ?? ext?.bmi ?? computedBmi.bmi;
    let bmiCategory: 'Low' | 'Standard' | 'High' | 'Obese' = 'Standard';
    if (bmiVal < 18.5) bmiCategory = 'Low';
    else if (bmiVal <= 25.0) bmiCategory = 'Standard';
    else if (bmiVal < 30.0) bmiCategory = 'High';
    else bmiCategory = 'Obese';

    return {
      weightKg,
      heightCm,
      bmi: round1(bmiVal),
      bmiCategory,
      healthScore: latest?.healthScore ?? ext?.healthScore,
      bodyType: latest?.bodyType ?? ext?.bodyType,
      healthEvaluation: latest?.healthEvaluation ?? ext?.healthEvaluation,
      bodyFatPercent: latest?.bodyFatPercent ?? ext?.bodyFatPercent,
      fatMassKg: latest?.fatMassKg ?? ext?.fatMassKg,
      muscleMassKg: latest?.muscleMassKg ?? ext?.muscleMassKg,
      skeletalMuscleKg: latest?.skeletalMuscleKg ?? ext?.skeletalMuscleKg,
      leanBodyMassKg: latest?.leanBodyMassKg ?? ext?.leanBodyMassKg,
      boneMassKg: latest?.boneMassKg ?? ext?.boneMassKg,
      visceralFat: latest?.visceralFat ?? ext?.visceralFat,
      subcutaneousFatKg: latest?.subcutaneousFatKg ?? ext?.subcutaneousFatKg,
      subcutaneousFatPercent: ext?.subcutaneousFatPercent,
      bodyWaterPercent: latest?.bodyWaterPercent ?? ext?.bodyWaterPercent,
      bodyWaterKg: latest?.bodyWaterKg ?? ext?.bodyWaterKg,
      proteinPercent: latest?.proteinPercent ?? ext?.proteinPercent,
      proteinKg: latest?.proteinKg ?? ext?.proteinKg,
      othersKg: latest?.othersKg ?? ext?.othersKg,
      bmrKcal: latest?.bmrKcal ?? ext?.bmrKcal,
      metabolicAge: latest?.metabolicAge ?? ext?.metabolicAge,
      idealWeightKg: latest?.idealWeightKg ?? ext?.idealWeightKg,
      weightControlKg: latest?.weightControlKg ?? ext?.weightControlKg,
      fatControlKg: latest?.fatControlKg ?? ext?.fatControlKg,
      muscleControlKg: latest?.muscleControlKg ?? ext?.muscleControlKg,
    };
  }, [latest, activeAnalysis, profile.currentWeightKg, profile.heightCm]);

  const currentKg = mergedMetrics.weightKg;
  const firstKg = sortedWeights[0]?.weightKg ?? currentKg;
  const periodChange = round1(currentKg - firstKg);
  const remainingToGoal = round1(currentKg - profile.goalWeightKg);

  const rollingAvg7Kg = useMemo(() => {
    if (sortedWeights.length === 0) return currentKg;
    const last7 = sortedWeights.slice(-7);
    const sum = last7.reduce((acc, item) => acc + item.weightKg, 0);
    return round1(sum / last7.length);
  }, [sortedWeights, currentKg]);

  const previewProfile = useMemo<UserProfile>(() => {
    const parsedGoal = Number(goalWeightInput);
    const safeGoalWeight =
      Number.isFinite(parsedGoal) && parsedGoal >= 25 && parsedGoal <= 250
        ? round1(parsedGoal)
        : profile.goalWeightKg;
    return {
      ...profile,
      currentWeightKg: profile.currentWeightKg,
      goalWeightKg: safeGoalWeight,
      fitnessGoal: fitnessGoalInput,
      weeklyPaceKg: normalizeWeeklyPaceForGoal(
        safeGoalWeight,
        profile.currentWeightKg,
        weeklyPaceInput,
        fitnessGoalInput
      ),
    };
  }, [profile, goalWeightInput, weeklyPaceInput, fitnessGoalInput]);

  const planTargets = useMemo(
    () => calculateDailyTargets(previewProfile, bodyComp),
    [previewProfile, bodyComp]
  );

  const todayCaloriesConsumed = useMemo(
    () => foodLogs.filter((f) => f.date === selectedDate).reduce((s, f) => s + f.calories, 0),
    [foodLogs, selectedDate]
  );
  const remainingCaloriesToday = planTargets.targetCalories - todayCaloriesConsumed;

  const projectedTargetDate = useMemo(() => {
    if (planTargets.estimatedWeeksToGoal === 0) return 'At Goal';
    if (planTargets.estimatedWeeksToGoal === null) return 'Set weekly pace';
    const d = new Date();
    d.setDate(d.getDate() + planTargets.estimatedWeeksToGoal * 7);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }, [planTargets.estimatedWeeksToGoal]);

  const handleGoalChange = (nextGoal: FitnessGoal) => {
    setFitnessGoalInput(nextGoal);
    setPlanSavedMsg(null);
    setPlanSaveError(null);
    if (nextGoal === 'maintenance') {
      setWeeklyPaceInput(0);
      setGoalWeightInput(String(currentKg));
    } else if (nextGoal === 'weight_loss') {
      if (weeklyPaceInput >= 0) setWeeklyPaceInput(-0.5);
    } else if (nextGoal === 'muscle_gain') {
      if (weeklyPaceInput <= 0) setWeeklyPaceInput(0.25);
    }
  };

  const handleSaveWeightPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedGoal = Number(goalWeightInput);
    if (!Number.isFinite(parsedGoal) || parsedGoal < 25 || parsedGoal > 250) {
      setPlanSavedMsg(null);
      setPlanSaveError('Enter a goal weight between 25 and 250 kg.');
      return;
    }
    setPlanSaveError(null);
    const normalizedPace = normalizeWeeklyPaceForGoal(
      parsedGoal,
      profile.currentWeightKg,
      weeklyPaceInput,
      fitnessGoalInput
    );
    try {
      await onUpdateProfile({
        goalWeightKg: round1(parsedGoal),
        fitnessGoal: fitnessGoalInput,
        weeklyPaceKg: normalizedPace,
      });
      setPlanSavedMsg(
        `Weight plan saved: ${fitnessGoalInput.replace('_', ' ')} toward ${round1(parsedGoal)} kg at ${
          normalizedPace > 0 ? `+${normalizedPace}` : normalizedPace
        } kg/wk (${planTargets.targetCalories.toLocaleString()} kcal/day).`
      );
    } catch (err) {
      setPlanSaveError(err instanceof Error ? err.message : 'Could not save the weight plan.');
    }
  };

  const handleLogWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    setWeightError(null);
    const kg = Number(weightInput);
    if (!Number.isFinite(kg) || kg < 20 || kg > 350) {
      setWeightError('Enter a valid weight between 20 and 350 kg.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDateInput)) {
      setWeightError('Choose a valid measurement date.');
      return;
    }

    const bf = bodyFatInput.trim() ? round1(Number(bodyFatInput)) : undefined;
    const lbm =
      leanMassInput.trim()
        ? round1(Number(leanMassInput))
        : bf !== undefined && bf > 3 && bf < 70
        ? round1(kg * (1 - bf / 100))
        : undefined;

    const bmiCalc = calculateBMI(kg, profile.heightCm);
    const entry: WeightEntry = {
      id: `weight-${entryDateInput}`,
      date: entryDateInput,
      weightKg: round1(kg),
      bmi: bmiCalc.bmi,
      bodyFatPercent: bf,
      muscleMassKg: muscleInput.trim() ? round1(Number(muscleInput)) : undefined,
      skeletalMuscleKg: skeletalMuscleInput.trim() ? round1(Number(skeletalMuscleInput)) : undefined,
      leanBodyMassKg: lbm,
      visceralFat: visceralInput.trim() ? round1(Number(visceralInput)) : undefined,
      bodyWaterPercent: waterInput.trim() ? round1(Number(waterInput)) : undefined,
      boneMassKg: boneInput.trim() ? round1(Number(boneInput)) : undefined,
      bmrKcal: bmrInput.trim() ? Math.round(Number(bmrInput)) : undefined,
      metabolicAge: metabolicAgeInput.trim() ? Math.round(Number(metabolicAgeInput)) : undefined,
      manualOverride: true,
      source: 'manual',
    };
    try {
      await onAddWeightEntry(entry, { allowOverwriteManual: true });
      setWeightFeedback(
        `Saved ${entry.weightKg} kg (BMI ${bmiCalc.bmi}) for ${entryDateInput} and recalculated daily calorie & protein targets.`
      );
    } catch (err) {
      setWeightError(err instanceof Error ? err.message : 'Failed to save measurement.');
    }
  };

  const openEditWeightModal = (entry: WeightEntry) => {
    setEditingEntry(entry);
    setEditDate(entry.date);
    setEditWeightKg(String(entry.weightKg));
    setEditBodyFat(entry.bodyFatPercent != null ? String(entry.bodyFatPercent) : '');
    setEditMuscleKg(entry.muscleMassKg != null ? String(entry.muscleMassKg) : '');
    setEditSkeletalKg(entry.skeletalMuscleKg != null ? String(entry.skeletalMuscleKg) : '');
    setEditVisceral(entry.visceralFat != null ? String(entry.visceralFat) : '');
    setEditWaterPct(entry.bodyWaterPercent != null ? String(entry.bodyWaterPercent) : '');
    setEditNotes(entry.notes ?? '');
    setEditError(null);
  };

  const handleSaveEditedWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    const kg = Number(editWeightKg);
    if (!Number.isFinite(kg) || kg < 20 || kg > 350) {
      setEditError('Enter a valid weight between 20 and 350 kg.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(editDate)) {
      setEditError('Pick a valid date.');
      return;
    }

    const bmiCalc = calculateBMI(kg, profile.heightCm);
    const updated: WeightEntry = {
      ...editingEntry,
      id: `weight-${editDate}`,
      date: editDate,
      weightKg: round1(kg),
      bmi: bmiCalc.bmi,
      bodyFatPercent: editBodyFat.trim() ? round1(Number(editBodyFat)) : undefined,
      muscleMassKg: editMuscleKg.trim() ? round1(Number(editMuscleKg)) : undefined,
      skeletalMuscleKg: editSkeletalKg.trim() ? round1(Number(editSkeletalKg)) : undefined,
      visceralFat: editVisceral.trim() ? Number(editVisceral) : undefined,
      bodyWaterPercent: editWaterPct.trim() ? round1(Number(editWaterPct)) : undefined,
      manualOverride: true,
      notes: editNotes.trim() || undefined,
    };

    try {
      if (editingEntry.date !== editDate) {
        onDeleteWeightEntry(editingEntry.id);
      }
      await onAddWeightEntry(updated, { allowOverwriteManual: true });
      setWeightFeedback(
        `Updated ${updated.weightKg} kg (BMI ${bmiCalc.bmi}) for ${editDate} (marked as manually verified).`
      );
      setEditingEntry(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update entry.');
    }
  };

  const handleReportFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCultError(null);
    setAppliedBanner(null);
    setPendingCultPreview(null);
    setPreviewDraft(null);
    setReportFileName(file.name);

    const lowerName = file.name.toLowerCase();
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
    const resolvedMime = isPdf
      ? 'application/pdf'
      : file.type && file.type !== 'application/octet-stream'
      ? file.type
      : lowerName.endsWith('.webp')
      ? 'image/webp'
      : lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')
      ? 'image/jpeg'
      : 'image/png';

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setReportFileBase64(base64);
      setReportFileMime(resolvedMime);
      setReportPreviewUrl(!isPdf && resolvedMime.startsWith('image/') ? dataUrl : null);
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzeCultReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportFileBase64 && !reportRawText.trim()) {
      setCultError('Upload your Cult Smart Scale PDF/screenshot or paste your scale values.');
      return;
    }
    setAnalyzingCult(true);
    setCultError(null);
    setAppliedBanner(null);
    setPendingCultPreview(null);
    setPreviewDraft(null);
    setPreviewAllowManualOverwrite(false);

    try {
      const res = await fetch('/api/ai/analyze-cult-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileDataBase64: reportFileBase64,
          mimeType: reportFileMime,
          fileName: reportFileName,
          rawText: reportRawText.trim(),
          profile,
        }),
      });
      const data = await readApiResponse<Partial<CultAnalysisResult>>(res, 'Cult report analysis');
      const extracted = data.extractedMetrics ?? ({} as CultExtractedMetrics);

      if (!extracted.weightKg && !extracted.bmi && !extracted.bodyFatPercent) {
        throw new Error(
          'Could not extract valid Cult Smart Scale measurements from this file. Please upload a clear Cult.fit report PDF or enter measurements manually.'
        );
      }

      const result: CultAnalysisResult = {
        id: `cult-${Date.now()}`,
        analyzedAt: new Date().toISOString(),
        fileName: reportFileName || 'Cult Smart Scale Report',
        reportFingerprint: data.reportFingerprint ?? extracted.reportFingerprint,
        verified: false,
        extractedMetrics: extracted,
        summary: typeof data.summary === 'string' ? data.summary : '',
        goalRoadmap: data.goalRoadmap ?? {
          targetWeightKg: profile.goalWeightKg,
          weightDeltaKg: round1(profile.goalWeightKg - (extracted.weightKg ?? profile.currentWeightKg)),
          estimatedWeeks: 12,
          recommendedDailyCalories: planTargets.targetCalories,
          recommendedProteinG: planTargets.proteinG,
          recommendedCarbsG: planTargets.carbsG,
          recommendedFatG: planTargets.fatG,
          recommendedDailySteps: profile.dailyStepGoal,
          weeklyPaceKg: profile.weeklyPaceKg,
        },
        metricAssessments: Array.isArray(data.metricAssessments) ? data.metricAssessments : [],
        actionPlan: {
          nutritionTips: data.actionPlan?.nutritionTips ?? [],
          workoutFocus: data.actionPlan?.workoutFocus ?? [],
          recoveryAndHabits: data.actionPlan?.recoveryAndHabits ?? [],
        },
      };

      // Stage in Extraction Preview so user can verify & edit before saving!
      setPendingCultPreview(result);
      setPreviewDraft({
        ...extracted,
        reportDate: extracted.reportDate || selectedDate,
      });
    } catch (err) {
      setCultError(err instanceof Error ? err.message : 'Failed to analyze Cult report.');
    } finally {
      setAnalyzingCult(false);
    }
  };

  const duplicateReportMatch = useMemo(() => {
    if (!previewDraft) return null;
    const fp = pendingCultPreview?.reportFingerprint ?? previewDraft.reportFingerprint;
    if (fp) {
      const byFp =
        weightEntries.find((w) => w.reportFingerprint === fp) ??
        cultAnalyses.find((c) => c.reportFingerprint === fp);
      if (byFp) return byFp;
    }
    if (previewDraft.reportDate && previewDraft.weightKg) {
      return weightEntries.find(
        (w) =>
          w.date === previewDraft.reportDate &&
          Math.abs(w.weightKg - previewDraft.weightKg!) < 0.05 &&
          w.source === 'cult_scale'
      );
    }
    return null;
  }, [previewDraft, pendingCultPreview, weightEntries, cultAnalyses]);

  const manualConflictForPreviewDate = useMemo(() => {
    if (!previewDraft?.reportDate) return null;
    return weightEntries.find((w) => w.date === previewDraft.reportDate && w.manualOverride === true) ?? null;
  }, [previewDraft?.reportDate, weightEntries]);

  const updatePreviewField = <K extends keyof CultExtractedMetrics>(
    field: K,
    raw: string,
    isNumeric: boolean
  ) => {
    setPreviewDraft((prev) => {
      if (!prev) return prev;
      if (!isNumeric) {
        return { ...prev, [field]: raw || undefined };
      }
      if (!raw.trim()) {
        return { ...prev, [field]: undefined };
      }
      const num = Number(raw);
      return Number.isFinite(num) ? { ...prev, [field]: num } : prev;
    });
  };

  const handleConfirmAndSyncCultPreview = async () => {
    if (!pendingCultPreview || !previewDraft) return;
    setCultError(null);

    const reportDate =
      previewDraft.reportDate && /^\d{4}-\d{2}-\d{2}$/.test(previewDraft.reportDate)
        ? previewDraft.reportDate
        : selectedDate;
    const kg = previewDraft.weightKg;
    if (!kg || !Number.isFinite(kg) || kg < 20 || kg > 350) {
      setCultError('Verified weight must be between 20 and 350 kg before saving.');
      return;
    }
    if (manualConflictForPreviewDate && !previewAllowManualOverwrite) {
      setCultError(
        `Entry on ${reportDate} was manually corrected. Check "Allow replacing manually corrected entry" to overwrite it.`
      );
      return;
    }

    const hCm =
      previewDraft.heightCm && previewDraft.heightCm >= 80 && previewDraft.heightCm <= 250
        ? previewDraft.heightCm
        : profile.heightCm;
    const bmiVal =
      previewDraft.bmi && previewDraft.bmi >= 8 && previewDraft.bmi <= 80
        ? round1(previewDraft.bmi)
        : calculateBMI(kg, hCm).bmi;

    const bodyWaterPct =
      previewDraft.bodyWaterPercent ??
      (previewDraft.bodyWaterKg ? round1((previewDraft.bodyWaterKg / kg) * 100) : undefined);
    const proteinPct =
      previewDraft.proteinPercent ??
      (previewDraft.proteinKg ? round1((previewDraft.proteinKg / kg) * 100) : undefined);

    try {
      const verifiedAnalysis: CultAnalysisResult = {
        ...pendingCultPreview,
        verified: true,
        extractedMetrics: {
          ...previewDraft,
          reportDate,
          weightKg: kg,
          bmi: bmiVal,
          bodyWaterPercent: bodyWaterPct,
          proteinPercent: proteinPct,
        },
      };

      const weightEntry: WeightEntry = {
        id: `weight-${reportDate}`,
        date: reportDate,
        weightKg: kg,
        bmi: bmiVal,
        healthScore: previewDraft.healthScore,
        bodyType: previewDraft.bodyType,
        healthEvaluation: previewDraft.healthEvaluation,
        bodyFatPercent: previewDraft.bodyFatPercent,
        fatMassKg: previewDraft.fatMassKg,
        muscleMassKg: previewDraft.muscleMassKg,
        skeletalMuscleKg: previewDraft.skeletalMuscleKg,
        leanBodyMassKg: previewDraft.leanBodyMassKg,
        boneMassKg: previewDraft.boneMassKg,
        visceralFat: previewDraft.visceralFat,
        subcutaneousFatKg: previewDraft.subcutaneousFatKg,
        bodyWaterKg: previewDraft.bodyWaterKg,
        bodyWaterPercent: bodyWaterPct,
        proteinKg: previewDraft.proteinKg,
        proteinPercent: proteinPct,
        othersKg: previewDraft.othersKg,
        bmrKcal: previewDraft.bmrKcal,
        metabolicAge: previewDraft.metabolicAge,
        idealWeightKg: previewDraft.idealWeightKg,
        weightControlKg: previewDraft.weightControlKg,
        fatControlKg: previewDraft.fatControlKg,
        muscleControlKg: previewDraft.muscleControlKg,
        reportTimestamp: previewDraft.reportTimestamp,
        reportFingerprint: pendingCultPreview.reportFingerprint,
        manualOverride: false,
        source: 'cult_scale',
        notes: `Cult Smart Scale (${pendingCultPreview.fileName || 'PDF Report'})`,
      };

      await onAddCultAnalysis(verifiedAnalysis);
      await onAddWeightEntry(weightEntry, { allowOverwriteManual: previewAllowManualOverwrite });

      if (previewSyncProfile) {
        const latestDate = sortedWeights[sortedWeights.length - 1]?.date ?? '';
        const isLatestOrNewer = !latestDate || reportDate >= latestDate;
        const patch: Partial<UserProfile> = {};
        if (isLatestOrNewer) patch.currentWeightKg = kg;
        if (previewDraft.heightCm && previewDraft.heightCm >= 80 && previewDraft.heightCm <= 250) {
          patch.heightCm = round1(previewDraft.heightCm);
        }
        if (previewDraft.age && previewDraft.age >= 10 && previewDraft.age <= 115) {
          patch.age = Math.round(previewDraft.age);
        }
        if (
          previewDraft.gender === 'male' ||
          previewDraft.gender === 'female' ||
          previewDraft.gender === 'other'
        ) {
          patch.gender = previewDraft.gender;
        }
        if (Object.keys(patch).length > 0) {
          await onUpdateProfile(patch);
        }
      }

      setWeightInput(String(kg));
      setPendingCultPreview(null);
      setPreviewDraft(null);
      setAppliedBanner(
        `Verified & synced Cult Smart Scale report for ${reportDate} (${kg} kg · BMI ${bmiVal}). All calorie, protein, and dashboard metrics updated automatically.`
      );
    } catch (err) {
      setCultError(err instanceof Error ? err.message : 'Could not save extracted report.');
    }
  };

  const bmiGaugePct = Math.min(97, Math.max(3, ((mergedMetrics.bmi - 14) / (38 - 14)) * 100));

  // Historical chart datasets (Requirement 11)
  const historicalWeightChartData = useMemo(() => {
    return sortedWeights.map((w) => {
      const comp = extractBodyComposition(w, null, w.weightKg);
      const t = calculateDailyTargets(
        { ...profile, currentWeightKg: w.weightKg },
        comp
      );
      const bmiVal = w.bmi ?? calculateBMI(w.weightKg, profile.heightCm).bmi;
      return {
        date: w.date.slice(5),
        fullDate: w.date,
        weight: w.weightKg,
        bodyFat: w.bodyFatPercent ?? null,
        muscle: w.muscleMassKg ?? null,
        bmi: bmiVal,
        maintenance: t.maintenanceCalories,
      };
    });
  }, [sortedWeights, profile]);

  const historicalNutritionChartData = useMemo(() => {
    const dates = getRecentDates(14);
    return dates.map((d) => {
      const dayItems = foodLogs.filter((f) => f.date === d);
      return {
        date: d.slice(5),
        calories: dayItems.reduce((s, f) => s + f.calories, 0),
        protein: round1(dayItems.reduce((s, f) => s + f.protein, 0)),
      };
    });
  }, [foodLogs]);

  // Previous vs Latest Scale Report Comparison (Requirement 11)
  const reportComparisonRows = useMemo(() => {
    if (!previousWeight || !latest) return [];
    const rows: Array<{
      label: string;
      prev: string;
      curr: string;
      delta: string;
      positiveIsGood?: boolean;
      deltaNum: number;
    }> = [];

    const pushRow = (
      label: string,
      p: number | undefined,
      c: number | undefined,
      unit: string,
      positiveIsGood = false
    ) => {
      if (p === undefined || c === undefined) return;
      const d = round2(c - p);
      rows.push({
        label,
        prev: `${p}${unit}`,
        curr: `${c}${unit}`,
        delta: `${d > 0 ? '+' : ''}${d}${unit}`,
        positiveIsGood,
        deltaNum: d,
      });
    };

    pushRow('Weight', previousWeight.weightKg, latest.weightKg, ' kg', false);
    pushRow('BMI', previousWeight.bmi, latest.bmi, '', false);
    pushRow('Body Fat %', previousWeight.bodyFatPercent, latest.bodyFatPercent, '%', false);
    pushRow('Fat Mass', previousWeight.fatMassKg, latest.fatMassKg, ' kg', false);
    pushRow('Muscle Mass', previousWeight.muscleMassKg, latest.muscleMassKg, ' kg', true);
    pushRow('Skeletal Muscle', previousWeight.skeletalMuscleKg, latest.skeletalMuscleKg, ' kg', true);
    pushRow('Lean Body Mass', previousWeight.leanBodyMassKg, latest.leanBodyMassKg, ' kg', true);
    pushRow('Visceral Fat', previousWeight.visceralFat, latest.visceralFat, '', false);
    pushRow('Subcutaneous Fat', previousWeight.subcutaneousFatKg, latest.subcutaneousFatKg, ' kg', false);
    pushRow('Body Water', previousWeight.bodyWaterKg, latest.bodyWaterKg, ' kg', true);
    pushRow('BMR', previousWeight.bmrKcal, latest.bmrKcal, ' kcal', true);
    return rows;
  }, [previousWeight, latest]);

  const statusTextColor = (status: string) => {
    const s = status.toLowerCase();
    if (s.includes('optimal') || s.includes('good') || s.includes('healthy') || s.includes('standard') || s.includes('excellent')) {
      return 'text-emerald-400 font-semibold';
    }
    if (s.includes('high') || s.includes('low') || s.includes('obese')) {
      return 'text-red-400 font-semibold';
    }
    return 'text-amber-400 font-semibold';
  };

  const biometricTiles = [
    { label: 'Body Fat %', value: mergedMetrics.bodyFatPercent != null ? `${mergedMetrics.bodyFatPercent}%` : null, sub: mergedMetrics.fatMassKg != null ? `Fat mass: ${mergedMetrics.fatMassKg} kg` : undefined },
    { label: 'Visceral Fat', value: mergedMetrics.visceralFat != null ? `${mergedMetrics.visceralFat}` : null, sub: 'Index' },
    { label: 'Muscle Mass', value: mergedMetrics.muscleMassKg != null ? `${mergedMetrics.muscleMassKg} kg` : null, sub: 'Total' },
    { label: 'Skeletal Muscle', value: mergedMetrics.skeletalMuscleKg != null ? `${mergedMetrics.skeletalMuscleKg} kg` : null, sub: 'Active' },
    { label: 'Lean Body Mass', value: mergedMetrics.leanBodyMassKg != null ? `${mergedMetrics.leanBodyMassKg} kg` : null, sub: 'Fat-free' },
    { label: 'Total Body Water', value: mergedMetrics.bodyWaterKg != null ? `${mergedMetrics.bodyWaterKg} kg` : mergedMetrics.bodyWaterPercent != null ? `${mergedMetrics.bodyWaterPercent}%` : null, sub: mergedMetrics.bodyWaterPercent != null ? `${mergedMetrics.bodyWaterPercent}% of weight` : undefined },
    { label: 'Protein Mass', value: mergedMetrics.proteinKg != null ? `${mergedMetrics.proteinKg} kg` : mergedMetrics.proteinPercent != null ? `${mergedMetrics.proteinPercent}%` : null, sub: mergedMetrics.proteinPercent != null ? `${mergedMetrics.proteinPercent}% of weight` : undefined },
    { label: 'Bone Mass', value: mergedMetrics.boneMassKg != null ? `${mergedMetrics.boneMassKg} kg` : null, sub: 'Mineral' },
    { label: 'Subcutaneous Fat', value: mergedMetrics.subcutaneousFatKg != null ? `${mergedMetrics.subcutaneousFatKg} kg` : mergedMetrics.subcutaneousFatPercent != null ? `${mergedMetrics.subcutaneousFatPercent}%` : null, sub: 'Surface fat' },
    { label: 'Others / Salt', value: mergedMetrics.othersKg != null ? `${mergedMetrics.othersKg} kg` : null, sub: 'Inorganic salt' },
    { label: 'Scale BMR', value: mergedMetrics.bmrKcal != null ? `${mergedMetrics.bmrKcal} kcal` : null, sub: 'Report basal' },
    { label: 'Body / Metabolic Age', value: mergedMetrics.metabolicAge != null ? `${mergedMetrics.metabolicAge} yrs` : null, sub: mergedMetrics.healthEvaluation || 'Metabolic' },
    { label: 'Standard Weight', value: mergedMetrics.idealWeightKg != null ? `${mergedMetrics.idealWeightKg} kg` : null, sub: mergedMetrics.weightControlKg != null ? `Control: ${mergedMetrics.weightControlKg} kg` : undefined },
  ].filter((t) => t.value !== null);

  const dailyDeltaKcal = planTargets.dailyDeltaKcal;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Dedicated Weight Management 3-Tab Switcher */}
      <div
        className="flex items-center gap-1.5 p-1 bg-[#121216] border border-white/[0.08] rounded-2xl overflow-x-auto no-scrollbar"
        role="tablist"
        aria-label="Weight management sections"
      >
        <button
          id="tab-weight-manager"
          type="button"
          role="tab"
          aria-selected={subTab === 'weight'}
          onClick={() => setSubTab('weight')}
          className={`flex-1 min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 border-b-2 ${
            subTab === 'weight'
              ? 'bg-red-600/20 text-white border-red-500'
              : 'text-zinc-400 hover:text-white border-transparent'
          }`}
        >
          <Scale className="w-4 h-4 shrink-0" />
          Weight &amp; Manual Entry
        </button>
        <button
          id="tab-cult-scale"
          type="button"
          role="tab"
          aria-selected={subTab === 'cult'}
          onClick={() => setSubTab('cult')}
          className={`flex-1 min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 border-b-2 ${
            subTab === 'cult'
              ? 'bg-red-600/20 text-white border-red-500'
              : 'text-zinc-400 hover:text-white border-transparent'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          Cult.fit Smart Scale PDF
        </button>
        <button
          id="tab-transformations"
          type="button"
          role="tab"
          aria-selected={subTab === 'photos'}
          onClick={() => setSubTab('photos')}
          className={`flex-1 min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 border-b-2 ${
            subTab === 'photos'
              ? 'bg-red-600/20 text-white border-red-500'
              : 'text-zinc-400 hover:text-white border-transparent'
          }`}
        >
          <Camera className="w-4 h-4 shrink-0" />
          Photos ({transformationPhotos.length})
        </button>
      </div>

      {subTab === 'photos' && (
        <div role="tabpanel" aria-labelledby="tab-transformations">
          <TransformationGallery
            selectedDate={selectedDate}
            currentWeightKg={currentKg}
            photos={transformationPhotos}
            onUploadPhoto={onUploadTransformationPhoto}
            onDeletePhoto={onDeleteTransformationPhoto}
          />
        </div>
      )}

      {subTab === 'weight' && (
        <div role="tabpanel" aria-labelledby="tab-weight-manager" className="space-y-4 sm:space-y-5">
          {/* Option B: Manual Measurement Entry (and shortcut to Option A Cult Scale) */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white">
                  Manual Measurement Entry
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  No smart scale? Enter your weight and any available body metrics manually. Have a Cult.fit PDF?{' '}
                  <button
                    type="button"
                    onClick={() => setSubTab('cult')}
                    className="text-red-400 hover:text-red-300 font-semibold underline underline-offset-2"
                  >
                    Upload Cult Scale PDF
                  </button>
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-zinc-400">
                Latest: <strong className="text-white">{currentKg.toFixed(1)} kg</strong>
              </span>
            </div>

            <form onSubmit={handleLogWeight} className="space-y-3" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-4">
                  <label htmlFor="manual-weight-date" className="block text-xs font-medium text-zinc-300 mb-1">
                    Measurement Date
                  </label>
                  <input
                    id="manual-weight-date"
                    type="date"
                    required
                    value={entryDateInput}
                    onChange={(e) => setEntryDateInput(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 py-2.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label htmlFor="daily-weight-kg" className="block text-xs font-medium text-zinc-300 mb-1">
                    Weight (kg) <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="daily-weight-kg"
                    type="number"
                    step="0.1"
                    min="20"
                    max="350"
                    required
                    aria-invalid={weightError ? 'true' : 'false'}
                    value={weightInput}
                    onChange={(e) => {
                      setWeightInput(e.target.value);
                      setWeightError(null);
                      setWeightFeedback(null);
                    }}
                    className="w-full min-h-[48px] px-3.5 py-2.5 text-base font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>

                <div className="sm:col-span-3">
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="submit"
                    className="w-full min-h-[48px] py-3 px-4 text-sm font-bold bg-red-600 text-white rounded-2xl hover:bg-red-500 transition-colors flex items-center justify-center gap-2"
                  >
                    <Scale className="w-4 h-4" />
                    Save Measurement
                  </motion.button>
                </div>
              </div>

              <details className="group rounded-2xl bg-[#18181E]/70 border border-white/[0.06] px-3.5 py-2.5">
                <summary className="text-xs font-medium text-zinc-400 hover:text-white cursor-pointer select-none">
                  Optional body composition metrics (Body Fat %, Muscle, Skeletal Muscle, Lean Mass, Visceral, Water, Bone, BMR)
                </summary>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3">
                  <div>
                    <label htmlFor="daily-bf" className="block text-xs font-medium text-zinc-400 mb-1">
                      Body Fat %
                    </label>
                    <input
                      id="daily-bf"
                      type="number"
                      step="0.1"
                      placeholder="25.5"
                      value={bodyFatInput}
                      onChange={(e) => setBodyFatInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="daily-muscle" className="block text-xs font-medium text-zinc-400 mb-1">
                      Muscle Mass (kg)
                    </label>
                    <input
                      id="daily-muscle"
                      type="number"
                      step="0.1"
                      placeholder="61.0"
                      value={muscleInput}
                      onChange={(e) => setMuscleInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="daily-skel" className="block text-xs font-medium text-zinc-400 mb-1">
                      Skeletal Muscle (kg)
                    </label>
                    <input
                      id="daily-skel"
                      type="number"
                      step="0.1"
                      placeholder="35.2"
                      value={skeletalMuscleInput}
                      onChange={(e) => setSkeletalMuscleInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="daily-lbm" className="block text-xs font-medium text-zinc-400 mb-1">
                      Lean Body Mass (kg)
                    </label>
                    <input
                      id="daily-lbm"
                      type="number"
                      step="0.1"
                      placeholder="67.8"
                      value={leanMassInput}
                      onChange={(e) => setLeanMassInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="daily-visceral" className="block text-xs font-medium text-zinc-400 mb-1">
                      Visceral Fat
                    </label>
                    <input
                      id="daily-visceral"
                      type="number"
                      step="0.1"
                      placeholder="11.0"
                      value={visceralInput}
                      onChange={(e) => setVisceralInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="daily-water" className="block text-xs font-medium text-zinc-400 mb-1">
                      Body Water %
                    </label>
                    <input
                      id="daily-water"
                      type="number"
                      step="0.1"
                      placeholder="50.2"
                      value={waterInput}
                      onChange={(e) => setWaterInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="daily-bone" className="block text-xs font-medium text-zinc-400 mb-1">
                      Bone Mass (kg)
                    </label>
                    <input
                      id="daily-bone"
                      type="number"
                      step="0.1"
                      placeholder="3.2"
                      value={boneInput}
                      onChange={(e) => setBoneInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="daily-bmr" className="block text-xs font-medium text-zinc-400 mb-1">
                      Scale BMR (kcal)
                    </label>
                    <input
                      id="daily-bmr"
                      type="number"
                      step="1"
                      placeholder="1890"
                      value={bmrInput}
                      onChange={(e) => setBmrInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="daily-met-age" className="block text-xs font-medium text-zinc-400 mb-1">
                      Metabolic Age (yrs)
                    </label>
                    <input
                      id="daily-met-age"
                      type="number"
                      step="1"
                      placeholder="30"
                      value={metabolicAgeInput}
                      onChange={(e) => setMetabolicAgeInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                </div>
              </details>

              {weightError && (
                <p className="text-xs text-red-400" role="alert">
                  {weightError}
                </p>
              )}

              {weightFeedback && (
                <p role="status" aria-live="polite" className="text-xs text-emerald-200 bg-emerald-950/40 border border-emerald-500/30 rounded-2xl px-3.5 py-2">
                  {weightFeedback}
                </p>
              )}
            </form>
          </section>

          {/* Dedicated Weight Management & Personalized Calorie / Deficit Planner */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
              <div>
                <h2 className="text-lg font-bold text-white">Personalized Goal &amp; Calorie Planner</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Calorie and nutrition targets update as your weight changes.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#18181E] border border-white/10 text-xs font-mono tabular-nums text-zinc-200">
                <Calendar className="w-3.5 h-3.5 text-red-400" />
                Est. Goal: {projectedTargetDate}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
              <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Maintenance Calories</p>
                <p className="text-base sm:text-xl lg:text-2xl font-bold font-mono tabular-nums text-white mt-1 leading-tight">
                  {planTargets.maintenanceCalories.toLocaleString()}{' '}
                  <span className="text-xs font-normal text-zinc-400">kcal</span>
                </p>
                <p className="text-[10px] sm:text-[11px] font-mono tabular-nums text-zinc-400 mt-1 leading-snug">
                  BMR: {planTargets.bmr.toLocaleString()} kcal ({planTargets.bmrMethod.split(' ')[0]})
                </p>
              </div>

              <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Target Daily Calories</p>
                <p className="text-base sm:text-xl lg:text-2xl font-bold font-mono tabular-nums text-white mt-1 leading-tight">
                  {planTargets.targetCalories.toLocaleString()}{' '}
                  <span className="text-xs font-normal text-zinc-400">kcal</span>
                </p>
                <p className="text-[10px] sm:text-[11px] font-mono tabular-nums text-emerald-400 mt-1 leading-snug">
                  {dailyDeltaKcal < 0
                    ? `${Math.abs(dailyDeltaKcal)} kcal daily deficit`
                    : dailyDeltaKcal > 0
                    ? `+${dailyDeltaKcal} kcal daily surplus`
                    : 'At maintenance'}
                </p>
              </div>

              <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Today Consumed / Remaining</p>
                <p className="text-base sm:text-xl lg:text-2xl font-bold font-mono tabular-nums text-white mt-1 leading-tight">
                  {todayCaloriesConsumed.toLocaleString()}{' '}
                  <span className="text-xs font-normal text-zinc-400">kcal</span>
                </p>
                <p className="text-[10px] sm:text-[11px] font-mono tabular-nums text-red-400 mt-1 leading-snug">
                  {remainingCaloriesToday >= 0
                    ? `${remainingCaloriesToday.toLocaleString()} kcal remaining`
                    : `${Math.abs(remainingCaloriesToday).toLocaleString()} kcal over target`}
                </p>
              </div>

              <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Expected Weekly Change</p>
                <p className="text-base sm:text-xl lg:text-2xl font-bold font-mono tabular-nums text-white mt-1 leading-tight">
                  {planTargets.expectedWeeklyChangeKg > 0
                    ? `+${planTargets.expectedWeeklyChangeKg}`
                    : planTargets.expectedWeeklyChangeKg}{' '}
                  <span className="text-xs font-normal text-zinc-400">kg/wk</span>
                </p>
                <p className="text-[10px] sm:text-[11px] font-mono tabular-nums text-zinc-400 mt-1 leading-snug">
                  {planTargets.estimatedWeeksToGoal === 0
                    ? 'At goal weight'
                    : planTargets.estimatedWeeksToGoal === null
                    ? 'Set pace'
                    : `~${planTargets.estimatedWeeksToGoal} wks to ${previewProfile.goalWeightKg} kg`}
                </p>
              </div>

              <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Current vs. 7-Day Avg</p>
                <p className="text-base sm:text-xl lg:text-2xl font-bold font-mono tabular-nums text-white mt-1 leading-tight" data-testid="latest-weight-display">
                  {currentKg.toFixed(1)} <span className="text-xs font-normal text-zinc-400">kg</span>
                </p>
                <div className="text-[10px] sm:text-[11px] font-mono tabular-nums text-zinc-400 mt-1 leading-snug space-y-0.5">
                  <p>7d avg {rollingAvg7Kg.toFixed(1)} kg</p>
                  <p className="flex items-center gap-1">
                    {periodChange <= 0 ? (
                      <TrendingDown className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <TrendingUp className="w-3 h-3 text-amber-400 shrink-0" />
                    )}
                    {periodChange > 0 ? `+${periodChange.toFixed(1)}` : periodChange.toFixed(1)} kg
                  </p>
                </div>
              </div>

              <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Protein &amp; Macros</p>
                <div className="grid grid-cols-3 gap-1 mt-2 text-center font-mono tabular-nums">
                  <div className="min-w-0">
                    <p className="text-[9px] sm:text-[10px] text-zinc-400">Protein</p>
                    <p className="whitespace-nowrap text-xs sm:text-sm font-bold text-red-400">{planTargets.proteinG}g</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[9px] sm:text-[10px] text-zinc-400">Carbs</p>
                    <p className="whitespace-nowrap text-xs sm:text-sm font-bold text-red-400">{planTargets.carbsG}g</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[9px] sm:text-[10px] text-zinc-400">Fat</p>
                    <p className="whitespace-nowrap text-xs sm:text-sm font-bold text-red-400">{planTargets.fatG}g</p>
                  </div>
                </div>
                <p className="text-[10px] text-zinc-400 mt-1.5 truncate" title={planTargets.proteinBasis}>
                  {planTargets.proteinBasis}
                </p>
              </div>
            </div>

            {planTargets.safetyCapped && planTargets.safetyNote && (
              <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-amber-950/40 border border-amber-500/35 text-xs text-amber-200">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Safety Deficit Limit Applied</p>
                  <p className="text-amber-200/85 mt-0.5">{planTargets.safetyNote}</p>
                </div>
              </div>
            )}

            {/* Interactive Fitness Goal, Goal Weight & Weekly Pace Form */}
            <form onSubmit={handleSaveWeightPlan} className="p-4 rounded-2xl bg-[#18181E] border border-white/[0.06] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="wm-fitness-goal" className="block text-xs font-medium text-zinc-300 mb-1">
                    Fitness Goal
                  </label>
                  <select
                    id="wm-fitness-goal"
                    value={fitnessGoalInput}
                    onChange={(e) => handleGoalChange(e.target.value as FitnessGoal)}
                    className="w-full min-h-[48px] px-3 py-2 text-sm bg-[#09090B] text-white border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  >
                    <option value="weight_loss">Weight Loss</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="muscle_gain">Muscle Gain</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="wm-goal-weight" className="block text-xs font-medium text-zinc-300 mb-1">
                    Target Weight (kg)
                  </label>
                  <input
                    id="wm-goal-weight"
                    type="number"
                    step="0.1"
                    min="25"
                    max="250"
                    required
                    value={goalWeightInput}
                    onChange={(e) => {
                      setGoalWeightInput(e.target.value);
                      setPlanSavedMsg(null);
                      setPlanSaveError(null);
                    }}
                    className="w-full min-h-[48px] px-3.5 py-2 text-base font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>

                <div>
                  <label htmlFor="wm-weekly-pace" className="block text-xs font-medium text-zinc-300 mb-1">
                    Weekly Target Pace
                  </label>
                  <select
                    id="wm-weekly-pace"
                    value={normalizeWeeklyPaceForGoal(
                      Number(goalWeightInput) || profile.goalWeightKg,
                      profile.currentWeightKg,
                      weeklyPaceInput,
                      fitnessGoalInput
                    )}
                    onChange={(e) => {
                      setWeeklyPaceInput(Number(e.target.value));
                      setPlanSavedMsg(null);
                      setPlanSaveError(null);
                    }}
                    className="w-full min-h-[48px] px-3 py-2 text-sm bg-[#09090B] text-white border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  >
                    {PACE_OPTIONS_BY_GOAL[fitnessGoalInput].map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  className="w-full min-h-[48px] px-4 py-2.5 text-sm font-bold bg-red-600 text-white rounded-xl hover:bg-red-500 transition-colors flex items-center justify-center gap-2"
                >
                  <Target className="w-4 h-4" />
                  Save Weight Plan
                </motion.button>
              </div>

              <div className="rounded-xl bg-[#09090B]/70 border border-white/[0.06] px-3 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-zinc-400">
                <span className="flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-red-400" />
                  BMR: {planTargets.bmr} kcal
                </span>
                <span>Maintenance: {planTargets.tdee} kcal</span>
                <span>Protein Range: {planTargets.proteinRangeMinG}–{planTargets.proteinRangeMaxG}g/day</span>
                <span>Fiber: {planTargets.fiberG}g/day</span>
              </div>

              {planSavedMsg && (
                <p role="status" aria-live="polite" className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-xl px-3 py-2">
                  {planSavedMsg}
                </p>
              )}
              {planSaveError && (
                <p role="alert" className="text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded-xl px-3 py-2">
                  {planSaveError}
                </p>
              )}
            </form>
          </section>

          {/* Multi-Metric Historical Trends & Analytics (Requirement 11) */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
              <div>
                <h2 className="text-lg font-bold text-white">Historical Trends &amp; Analytics</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Weight, body fat, muscle mass, BMI, maintenance calories, and 14-day nutrition intake
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'weight', label: 'Weight' },
                    { id: 'bodyFat', label: 'Body Fat %' },
                    { id: 'muscle', label: 'Muscle Mass' },
                    { id: 'bmi', label: 'BMI' },
                    { id: 'maintenance', label: 'Maintenance kcal' },
                    { id: 'nutrition', label: 'Calories & Protein' },
                  ] as Array<{ id: TrendChartMetric; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTrendMetric(tab.id)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold border transition-colors ${
                      trendMetric === tab.id
                        ? 'bg-red-600/20 text-white border-red-500'
                        : 'bg-[#18181E] text-zinc-400 border-white/10 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {trendMetric === 'nutrition' ? (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={historicalNutritionChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#18181E',
                        borderRadius: 14,
                        border: '1px solid rgba(255,255,255,0.1)',
                        color: '#F4F4F5',
                        fontSize: 12,
                      }}
                    />
                    <ReferenceLine y={planTargets.targetCalories} stroke="#EF4444" strokeDasharray="4 4" />
                    <Bar dataKey="calories" name="Calories (kcal)" fill="#E4E4E7" radius={[5, 5, 0, 0]} maxBarSize={20} isAnimationActive={false} />
                    <Bar dataKey="protein" name="Protein (g)" fill="#EF4444" radius={[5, 5, 0, 0]} maxBarSize={20} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : historicalWeightChartData.length === 0 ? (
              <div className="h-52 flex flex-col items-center justify-center text-center bg-[#18181E]/70 border border-dashed border-white/10 rounded-2xl p-4 space-y-1.5">
                <p className="text-sm font-semibold text-white">No measurement records yet</p>
                <p className="text-xs text-zinc-400 max-w-xs">
                  Add a manual measurement above or upload a Cult Smart Scale PDF to start tracking trends.
                </p>
              </div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={historicalWeightChartData} margin={{ top: 8, right: 14, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                    <YAxis
                      domain={['auto', 'auto']}
                      tick={{ fontSize: 11, fill: '#A1A1AA' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#18181E',
                        borderRadius: 14,
                        border: '1px solid rgba(255,255,255,0.1)',
                        color: '#F4F4F5',
                        fontSize: 12,
                      }}
                    />
                    {trendMetric === 'weight' && (
                      <ReferenceLine
                        y={profile.goalWeightKg}
                        stroke="#10B981"
                        strokeDasharray="4 4"
                        label={{ value: `Goal ${profile.goalWeightKg}kg`, position: 'insideTopRight', fontSize: 11, fill: '#34D399' }}
                      />
                    )}
                    <Line
                      type="monotone"
                      connectNulls
                      dataKey={trendMetric}
                      name={
                        trendMetric === 'weight'
                          ? 'Weight (kg)'
                          : trendMetric === 'bodyFat'
                          ? 'Body Fat (%)'
                          : trendMetric === 'muscle'
                          ? 'Muscle Mass (kg)'
                          : trendMetric === 'bmi'
                          ? 'BMI'
                          : 'Maintenance (kcal)'
                      }
                      stroke={
                        trendMetric === 'muscle'
                          ? '#10B981'
                          : trendMetric === 'bodyFat'
                          ? '#F59E0B'
                          : trendMetric === 'maintenance'
                          ? '#38BDF8'
                          : '#EF4444'
                      }
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#EF4444', stroke: '#09090B', strokeWidth: 1.5 }}
                      activeDot={{ r: 6 }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* Compact BMI Range Gauge */}
            <div className="pt-3 border-t border-white/[0.06] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400 font-medium">BMI ({mergedMetrics.heightCm} cm)</span>
                <div className="flex items-center gap-2">
                  <span className="font-bold font-mono tabular-nums text-white" data-testid="body-bmi-value">
                    {mergedMetrics.bmi.toFixed(1)}
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${
                      mergedMetrics.bmiCategory === 'Standard'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : mergedMetrics.bmiCategory === 'Low'
                        ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                        : 'bg-red-600/20 text-red-300 border-red-500/40'
                    }`}
                  >
                    {mergedMetrics.bmiCategory}
                  </span>
                </div>
              </div>
              <div className="relative h-2.5 rounded-full overflow-hidden flex bg-zinc-900">
                <div className="h-full bg-sky-500/80" style={{ width: '18.75%' }} />
                <div className="h-full bg-emerald-500/85" style={{ width: '27.08%' }} />
                <div className="h-full bg-amber-500/85" style={{ width: '20.83%' }} />
                <div className="h-full bg-red-600/90 flex-1" />
                <motion.div
                  initial={false}
                  animate={{ left: `${bmiGaugePct}%` }}
                  transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                  className="absolute top-0 bottom-0 w-1.5 -ml-[3px] bg-white shadow-[0_0_8px_rgba(255,255,255,0.95)] rounded-full"
                />
              </div>
            </div>
          </section>

          {/* Side-by-Side Comparison Between Previous & Latest Scale Measurements (Requirement 11) */}
          {reportComparisonRows.length > 0 && previousWeight && latest && (
            <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-white">Previous vs. Latest Measurement Comparison</h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {previousWeight.date} ({previousWeight.source === 'cult_scale' ? 'Cult Scale' : 'Manual'}) →{' '}
                    {latest.date} ({latest.source === 'cult_scale' ? 'Cult Scale' : 'Manual'})
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="text-left text-zinc-400 border-b border-white/[0.08]">
                      <th className="pb-2 font-medium">Metric</th>
                      <th className="pb-2 font-medium">{previousWeight.date}</th>
                      <th className="pb-2 font-medium">{latest.date}</th>
                      <th className="pb-2 font-medium text-right">Change</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                    {reportComparisonRows.map((row) => {
                      const isGood = row.deltaNum === 0 ? null : row.positiveIsGood ? row.deltaNum > 0 : row.deltaNum < 0;
                      return (
                        <tr key={row.label}>
                          <td className="py-2 pr-3 font-sans font-medium text-zinc-200">{row.label}</td>
                          <td className="py-2 pr-3 text-zinc-400">{row.prev}</td>
                          <td className="py-2 pr-3 text-white font-semibold">{row.curr}</td>
                          <td
                            className={`py-2 text-right font-semibold ${
                              isGood === null
                                ? 'text-zinc-400'
                                : isGood
                                ? 'text-emerald-400'
                                : 'text-amber-400'
                            }`}
                          >
                            {row.delta}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Measurement History List */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-white">Measurement History</h3>
              <span className="text-xs font-mono tabular-nums text-zinc-400">
                {sortedWeights.length} records
              </span>
            </div>
            {sortedWeights.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">
                Your manual measurements and Cult Smart Scale reports will appear here chronologically.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {[...sortedWeights].reverse().map((w) => (
                  <div key={w.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2.5">
                        <span className="text-base font-bold font-mono tabular-nums text-white">
                          {w.weightKg} kg
                        </span>
                        {w.bmi != null && (
                          <span className="text-xs font-mono tabular-nums text-red-400 font-semibold">
                            BMI {w.bmi.toFixed(1)}
                          </span>
                        )}
                        <span className="text-xs font-mono tabular-nums text-zinc-400">{w.date}</span>
                        {w.manualOverride && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                            Verified Manual
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5 truncate">
                        {w.source === 'cult_scale' ? 'Cult Smart Scale' : 'Manual Entry'}
                        {w.bodyType ? ` · ${w.bodyType}` : ''}
                        {w.bodyFatPercent != null ? ` · BF ${w.bodyFatPercent}%` : ''}
                        {w.muscleMassKg != null ? ` · Muscle ${w.muscleMassKg}kg` : ''}
                        {w.visceralFat != null ? ` · VF ${w.visceralFat}` : ''}
                        {w.notes ? ` · ${w.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditWeightModal(w)}
                        aria-label={`Edit weight log for ${w.date}`}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-zinc-400 hover:text-white rounded-xl"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteWeightEntry(w.id)}
                        aria-label={`Delete weight log for ${w.date}`}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-xl"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Edit Weight Entry Modal */}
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
            aria-label={`Edit weight entry for ${editingEntry.date}`}
            className="relative z-10 w-full sm:max-w-md bg-[#121216] border border-white/10 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Edit Measurement</h3>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                aria-label="Close weight editor"
                className="w-9 h-9 rounded-xl bg-[#18181E] border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedWeight} className="space-y-3" noValidate>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="edit-weight-date" className="block text-xs text-zinc-400 mb-1">
                    Date
                  </label>
                  <input
                    id="edit-weight-date"
                    type="date"
                    required
                    value={editDate}
                    onChange={(e) => {
                      setEditDate(e.target.value);
                      setEditError(null);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-weight-kg" className="block text-xs text-zinc-400 mb-1">
                    Weight (kg) *
                  </label>
                  <input
                    id="edit-weight-kg"
                    type="number"
                    step="0.1"
                    min="20"
                    max="350"
                    required
                    value={editWeightKg}
                    onChange={(e) => {
                      setEditWeightKg(e.target.value);
                      setEditError(null);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 text-base font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="edit-weight-bf" className="block text-xs text-zinc-400 mb-1">
                    Body Fat %
                  </label>
                  <input
                    id="edit-weight-bf"
                    type="number"
                    step="0.1"
                    value={editBodyFat}
                    onChange={(e) => setEditBodyFat(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-weight-muscle" className="block text-xs text-zinc-400 mb-1">
                    Muscle (kg)
                  </label>
                  <input
                    id="edit-weight-muscle"
                    type="number"
                    step="0.1"
                    value={editMuscleKg}
                    onChange={(e) => setEditMuscleKg(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-weight-skel" className="block text-xs text-zinc-400 mb-1">
                    Skeletal Muscle (kg)
                  </label>
                  <input
                    id="edit-weight-skel"
                    type="number"
                    step="0.1"
                    value={editSkeletalKg}
                    onChange={(e) => setEditSkeletalKg(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-weight-visceral" className="block text-xs text-zinc-400 mb-1">
                    Visceral Fat
                  </label>
                  <input
                    id="edit-weight-visceral"
                    type="number"
                    step="0.1"
                    value={editVisceral}
                    onChange={(e) => setEditVisceral(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="edit-weight-water" className="block text-xs text-zinc-400 mb-1">
                    Body Water %
                  </label>
                  <input
                    id="edit-weight-water"
                    type="number"
                    step="0.1"
                    value={editWaterPct}
                    onChange={(e) => setEditWaterPct(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="edit-weight-notes" className="block text-xs text-zinc-400 mb-1">
                  Notes
                </label>
                <input
                  id="edit-weight-notes"
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-1.5 text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
                />
              </div>

              {editError && (
                <p role="alert" className="text-xs text-red-400">
                  {editError}
                </p>
              )}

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

      {subTab === 'cult' && (
        <div role="tabpanel" aria-labelledby="tab-cult-scale" className="space-y-4 sm:space-y-5">
          {/* Cult Smart Scale Biometrics Dashboard */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">
                  Latest Body Composition Biometrics
                </p>
                <div className="flex flex-wrap items-baseline gap-2.5 mt-0.5">
                  <span className="text-3xl font-extrabold font-mono tabular-nums text-white">
                    {mergedMetrics.weightKg} kg
                  </span>
                  <span className="text-sm font-bold font-mono tabular-nums text-red-400">
                    BMI {mergedMetrics.bmi.toFixed(1)} ({mergedMetrics.bmiCategory})
                  </span>
                  {mergedMetrics.bodyType && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                      {mergedMetrics.bodyType}
                    </span>
                  )}
                </div>
              </div>

              {mergedMetrics.healthScore != null && (
                <div className="px-3.5 py-2 rounded-2xl bg-[#18181E] border border-emerald-500/30 text-right">
                  <p className="text-[10px] text-zinc-400">Cult Health Score</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-emerald-400">
                    {mergedMetrics.healthScore.toFixed(1)} <span className="text-xs text-zinc-500">/ 100</span>
                  </p>
                </div>
              )}
            </div>

            {biometricTiles.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 pt-1">
                {biometricTiles.map((tile) => (
                  <div
                    key={tile.label}
                    className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3"
                  >
                    <p className="text-[11px] text-zinc-400">{tile.label}</p>
                    <p className="text-base font-bold font-mono tabular-nums text-white mt-0.5">
                      {tile.value}
                    </p>
                    {tile.sub && (
                      <p className="text-[10px] text-zinc-500 font-mono tabular-nums mt-0.5">{tile.sub}</p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-400 bg-[#18181E] border border-dashed border-white/10 rounded-2xl px-4 py-3">
                Upload your Cult Smart Scale PDF or screenshot below to automatically extract Weight, BMI, Body Fat, Fat Mass, Muscle Mass, Skeletal Muscle, Visceral Fat, Subcutaneous Fat, Body Water, Protein, Bone Mass, BMR, and Body Age.
              </p>
            )}
          </section>

          {/* Option A: Cult Smart Scale PDF Report Upload + Extraction Preview */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="pb-4 border-b border-white/[0.06]">
              <h2 className="text-lg font-bold text-white">Cult.fit Smart Scale PDF Extractor</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Upload your Cult.fit Smart Scale PDF report (or screenshot) to extract all body composition metrics, verify them in the preview, and sync automatically to your profile &amp; history.
              </p>
            </div>

            <form onSubmit={handleAnalyzeCultReport} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-2.5">
                <div className="flex flex-col items-center justify-center gap-2 border border-dashed border-zinc-700 bg-[#18181E] rounded-2xl p-4 min-h-[120px]">
                  {reportPreviewUrl ? (
                    <img
                      src={reportPreviewUrl}
                      alt="Cult Smart Scale report preview"
                      className="max-h-36 object-contain rounded-xl"
                    />
                  ) : reportFileName && reportFileMime === 'application/pdf' ? (
                    <>
                      <div className="w-12 h-12 rounded-2xl bg-red-600/20 border border-red-500/40 flex items-center justify-center">
                        <FileText className="w-6 h-6 text-red-400" />
                      </div>
                      <span className="text-sm font-semibold text-white text-center break-all px-2">
                        {reportFileName}
                      </span>
                      <span className="text-xs text-emerald-400 font-medium">
                        PDF Ready · Tap Extract Report Below
                      </span>
                    </>
                  ) : (
                    <>
                      <FileUp className="w-6 h-6 text-red-500" />
                      <span className="text-xs text-zinc-400 text-center">
                        Cult.fit PDF report, PNG, or JPG screenshot
                      </span>
                    </>
                  )}
                </div>
                <input
                  ref={cultFileInputRef}
                  id="cult-report-upload"
                  type="file"
                  accept="application/pdf,.pdf,image/*"
                  aria-label="Upload Cult Smart Scale PDF or Image"
                  onChange={(e) => {
                    handleReportFileSelect(e);
                    e.target.value = '';
                  }}
                  className="block w-full text-xs text-zinc-300 bg-[#09090B] border border-white/15 rounded-xl p-1.5 cursor-pointer file:mr-3 file:min-h-[40px] file:px-3.5 file:py-2 file:rounded-lg file:border-0 file:bg-red-600 file:hover:bg-red-500 file:text-white file:text-xs file:font-bold file:cursor-pointer"
                />
                {reportFileName && (
                  <button
                    type="button"
                    onClick={() => {
                      setReportFileName(null);
                      setReportFileBase64(null);
                      setReportFileMime(null);
                      setReportPreviewUrl(null);
                      setPendingCultPreview(null);
                      setPreviewDraft(null);
                    }}
                    className="text-xs text-zinc-400 hover:text-red-400"
                  >
                    Clear uploaded file
                  </button>
                )}
              </div>

              <div className="lg:col-span-7 flex flex-col justify-between space-y-3">
                <div>
                  <label htmlFor="cult-report-text" className="block text-xs font-medium text-zinc-300 mb-1">
                    Optional: Paste Cult report text
                  </label>
                  <textarea
                    id="cult-report-text"
                    rows={4}
                    placeholder="Or paste values from Cult app (Weight, BMI, Body Fat %, Muscle Mass, Visceral Fat, BMR, Body Age)..."
                    value={reportRawText}
                    onChange={(e) => setReportRawText(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-base sm:text-sm font-mono bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>

                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  disabled={analyzingCult}
                  className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 text-sm font-bold bg-red-600 text-white rounded-2xl hover:bg-red-500 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4" />
                  {analyzingCult ? 'Extracting All PDF Metrics...' : 'Extract & Preview Cult Report'}
                </motion.button>
              </div>
            </form>

            {cultError && (
              <p role="alert" className="text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-2xl px-4 py-3">
                {cultError}
              </p>
            )}

            {appliedBanner && (
              <p role="status" aria-live="polite" className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-2xl px-4 py-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{appliedBanner}</span>
              </p>
            )}

            {/* Extraction Verification Preview (Editable before saving!) */}
            {pendingCultPreview && previewDraft && (
              <div className="p-4 sm:p-5 rounded-2xl bg-[#18181E] border border-red-500/40 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-white/[0.08]">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-red-400 font-semibold">
                      Extraction Preview · Verify &amp; Edit Before Saving
                    </p>
                    <h3 className="text-base font-bold text-white mt-0.5">
                      {pendingCultPreview.fileName} ({previewDraft.detectedFields?.length ?? 0} metrics detected)
                    </h3>
                    {previewDraft.reportTimestamp && (
                      <p className="text-xs font-mono text-zinc-400 mt-0.5">
                        Report Timestamp: {previewDraft.reportTimestamp}
                        {previewDraft.reportName ? ` · Name: ${previewDraft.reportName}` : ''}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingCultPreview(null);
                      setPreviewDraft(null);
                    }}
                    className="min-h-[36px] px-3 py-1 rounded-xl bg-[#09090B] border border-white/10 text-xs text-zinc-300 hover:text-white"
                  >
                    Discard
                  </button>
                </div>

                {duplicateReportMatch && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-950/50 border border-amber-500/40 text-xs text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Duplicate Report Detected</p>
                      <p className="text-amber-200/85 mt-0.5">
                        This exact Cult.fit report ({previewDraft.reportDate} · {previewDraft.weightKg} kg) is already saved in your history. Duplicate insertion is blocked unless you modify values.
                      </p>
                    </div>
                  </div>
                )}

                {manualConflictForPreviewDate && (
                  <div className="p-3 rounded-xl bg-sky-950/40 border border-sky-500/35 text-xs text-sky-200 space-y-2">
                    <p className="font-semibold">
                      Manually Corrected Entry Exists on {previewDraft.reportDate}
                    </p>
                    <p className="text-sky-200/85">
                      Unverified extracted reports never overwrite manually corrected measurements automatically.
                    </p>
                    <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-white">
                      <input
                        type="checkbox"
                        checked={previewAllowManualOverwrite}
                        onChange={(e) => setPreviewAllowManualOverwrite(e.target.checked)}
                        className="rounded border-white/20 bg-[#09090B]"
                      />
                      Allow replacing manually corrected entry for {previewDraft.reportDate}
                    </label>
                  </div>
                )}

                {previewDraft.validationWarnings && previewDraft.validationWarnings.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/30 text-xs text-amber-200 space-y-1">
                    {previewDraft.validationWarnings.map((w, i) => (
                      <p key={i}>• {w}</p>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Report Date *</label>
                    <input
                      type="date"
                      value={previewDraft.reportDate ?? ''}
                      onChange={(e) => updatePreviewField('reportDate', e.target.value, false)}
                      className="w-full min-h-[38px] px-2.5 py-1 text-xs font-mono bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  {(
                    [
                      { key: 'weightKg', label: 'Weight (kg) *', step: '0.01' },
                      { key: 'bmi', label: 'BMI (kg/m²)', step: '0.1' },
                      { key: 'bodyFatPercent', label: 'Fat Ratio (%)', step: '0.1' },
                      { key: 'fatMassKg', label: 'Fat Mass (kg)', step: '0.1' },
                      { key: 'muscleMassKg', label: 'Muscle Mass (kg)', step: '0.1' },
                      { key: 'skeletalMuscleKg', label: 'Skeletal Muscle (kg)', step: '0.1' },
                      { key: 'leanBodyMassKg', label: 'Lean Body Mass (kg)', step: '0.1' },
                      { key: 'visceralFat', label: 'Visceral Fat', step: '0.1' },
                      { key: 'subcutaneousFatKg', label: 'Subcutaneous Fat (kg)', step: '0.1' },
                      { key: 'bodyWaterKg', label: 'Body Water (kg)', step: '0.1' },
                      { key: 'proteinKg', label: 'Protein Mass (kg)', step: '0.1' },
                      { key: 'boneMassKg', label: 'Bone Mass (kg)', step: '0.1' },
                      { key: 'othersKg', label: 'Others / Salt (kg)', step: '0.1' },
                      { key: 'bmrKcal', label: 'Scale BMR (kcal)', step: '1' },
                      { key: 'metabolicAge', label: 'Body Age (yrs)', step: '1' },
                      { key: 'healthScore', label: 'Health Score', step: '0.1' },
                      { key: 'idealWeightKg', label: 'Standard Weight (kg)', step: '0.1' },
                      { key: 'weightControlKg', label: 'Weight Control (kg)', step: '0.1' },
                      { key: 'fatControlKg', label: 'Fat Control (kg)', step: '0.1' },
                      { key: 'muscleControlKg', label: 'Muscle Control (kg)', step: '0.1' },
                    ] as Array<{ key: keyof CultExtractedMetrics; label: string; step: string }>
                  ).map((field) => {
                    const val = previewDraft[field.key];
                    const orig = previewDraft.originalUnits?.[field.key as string];
                    return (
                      <div key={field.key}>
                        <label className="block text-[11px] text-zinc-400 mb-1 truncate" title={orig ? `Original: ${orig}` : field.label}>
                          {field.label}
                        </label>
                        <input
                          type="number"
                          step={field.step}
                          value={val !== undefined ? String(val) : ''}
                          placeholder="Not in report"
                          onChange={(e) => updatePreviewField(field.key, e.target.value, true)}
                          className="w-full min-h-[38px] px-2.5 py-1 text-xs font-mono bg-[#09090B] text-white border border-white/10 rounded-xl"
                        />
                      </div>
                    );
                  })}
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Body Type</label>
                    <input
                      type="text"
                      value={previewDraft.bodyType ?? ''}
                      placeholder="Not in report"
                      onChange={(e) => updatePreviewField('bodyType', e.target.value, false)}
                      className="w-full min-h-[38px] px-2.5 py-1 text-xs bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Health Evaluation</label>
                    <input
                      type="text"
                      value={previewDraft.healthEvaluation ?? ''}
                      placeholder="Not in report"
                      onChange={(e) => updatePreviewField('healthEvaluation', e.target.value, false)}
                      className="w-full min-h-[38px] px-2.5 py-1 text-xs bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={previewSyncProfile}
                      onChange={(e) => setPreviewSyncProfile(e.target.checked)}
                      className="rounded border-white/20 bg-[#09090B]"
                    />
                    Automatically sync weight, height, age &amp; gender to profile &amp; recalculate targets
                  </label>

                  <button
                    type="button"
                    disabled={Boolean(duplicateReportMatch)}
                    onClick={() => void handleConfirmAndSyncCultPreview()}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs sm:text-sm font-bold flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {duplicateReportMatch ? 'Duplicate Report Blocked' : `Verify & Save to ${previewDraft.reportDate}`}
                  </button>
                </div>
              </div>
            )}

            {activeAnalysis && (
              <div className="pt-5 border-t border-white/[0.08] space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-zinc-400">
                      Saved Scale Analysis · {activeAnalysis.fileName}
                      {activeAnalysis.extractedMetrics.reportDate
                        ? ` (${activeAnalysis.extractedMetrics.reportDate})`
                        : ''}
                    </p>
                    <h3 className="text-[15px] sm:text-base font-bold text-white mt-0.5">
                      Cult Metrics &amp; Personalized Calorie Roadmap
                    </h3>
                  </div>
                </div>

                <p className="text-[13px] sm:text-sm text-zinc-300 leading-relaxed">{activeAnalysis.summary}</p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                  <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                    <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Current Daily Target</p>
                    <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-white mt-1 leading-tight">
                      {planTargets.targetCalories.toLocaleString()} kcal
                    </p>
                  </div>
                  <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                    <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Protein / Carbs / Fat</p>
                    <div className="grid grid-cols-3 gap-1 mt-1.5 text-center font-mono tabular-nums">
                      <div><p className="text-[9px] text-zinc-400">P</p><p className="whitespace-nowrap text-[11px] sm:text-xs font-bold text-red-400">{planTargets.proteinG}g</p></div>
                      <div><p className="text-[9px] text-zinc-400">C</p><p className="whitespace-nowrap text-[11px] sm:text-xs font-bold text-red-400">{planTargets.carbsG}g</p></div>
                      <div><p className="text-[9px] text-zinc-400">F</p><p className="whitespace-nowrap text-[11px] sm:text-xs font-bold text-red-400">{planTargets.fatG}g</p></div>
                    </div>
                  </div>
                  <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                    <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Maintenance TDEE</p>
                    <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-white mt-1 leading-tight">
                      {planTargets.tdee.toLocaleString()} kcal
                    </p>
                  </div>
                  <div className="min-w-0 bg-[#18181E] border border-white/[0.06] rounded-2xl p-2.5 sm:p-3.5">
                    <p className="text-[10px] sm:text-[11px] leading-snug text-zinc-400">Step Target</p>
                    <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-white mt-1 leading-tight">
                      {profile.dailyStepGoal.toLocaleString()}
                    </p>
                  </div>
                </div>

                {activeAnalysis.metricAssessments.length > 0 && (
                  <div>
                    <div className="sm:hidden rounded-2xl border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden">
                      {activeAnalysis.metricAssessments.map((item, idx) => (
                        <div key={idx} className="p-3.5 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <p className="text-sm font-semibold text-white break-words">{item.metric}</p>
                            <span className={`text-xs font-medium shrink-0 ${statusTextColor(item.status)}`}>
                              {item.status}
                            </span>
                          </div>
                          <p className="text-xs font-mono tabular-nums text-zinc-300 break-words">
                            Measured: {item.value}
                          </p>
                          <p className="text-xs text-zinc-400 leading-relaxed break-words">
                            {item.advice}
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs text-zinc-400 border-b border-white/[0.08]">
                          <th scope="col" className="pb-2 font-medium">Metric</th>
                          <th scope="col" className="pb-2 font-medium">Measured</th>
                          <th scope="col" className="pb-2 font-medium">Status</th>
                          <th scope="col" className="pb-2 font-medium">Guidance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {activeAnalysis.metricAssessments.map((item, idx) => (
                          <tr key={idx}>
                            <td className="py-2.5 pr-3 font-medium text-white whitespace-nowrap">{item.metric}</td>
                            <td className="py-2.5 pr-3 font-mono tabular-nums text-zinc-200 whitespace-nowrap">{item.value}</td>
                            <td className={`py-2.5 pr-3 text-xs whitespace-nowrap ${statusTextColor(item.status)}`}>
                              {item.status}
                            </td>
                            <td className="py-2.5 text-xs text-zinc-400">{item.advice}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                  <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-4 space-y-2">
                    <h4 className="text-xs font-bold text-red-400">Nutrition Plan</h4>
                    <ul className="space-y-1.5 text-xs text-zinc-300 list-disc pl-4">
                      {activeAnalysis.actionPlan.nutritionTips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-4 space-y-2">
                    <h4 className="text-xs font-bold text-white">Gym &amp; Cardio Focus</h4>
                    <ul className="space-y-1.5 text-xs text-zinc-300 list-disc pl-4">
                      {activeAnalysis.actionPlan.workoutFocus.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-4 space-y-2">
                    <h4 className="text-xs font-bold text-zinc-200">Recovery &amp; Habits</h4>
                    <ul className="space-y-1.5 text-xs text-zinc-300 list-disc pl-4">
                      {activeAnalysis.actionPlan.recoveryAndHabits.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
