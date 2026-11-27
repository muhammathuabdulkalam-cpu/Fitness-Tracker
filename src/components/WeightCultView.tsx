import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Camera, CheckCircle2, FileText, FileUp, Scale, Sparkles, Trash2 } from 'lucide-react';
import type {
  CultAnalysisResult,
  TransformationPhoto,
  UserProfile,
  WeightEntry,
} from '../types/fitness';
import { calculateBMI, round1 } from '../utils/fitnessMath';
import { readApiResponse } from '../utils/apiResponse';
import { TransformationGallery } from './TransformationGallery';

interface WeightCultViewProps {
  selectedDate: string;
  profile: UserProfile;
  weightEntries: WeightEntry[];
  cultAnalyses: CultAnalysisResult[];
  transformationPhotos: TransformationPhoto[];
  onAddWeightEntry: (entry: WeightEntry) => void;
  onDeleteWeightEntry: (id: string) => void;
  onAddCultAnalysis: (analysis: CultAnalysisResult) => void;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onUploadTransformationPhoto: (params: {
    date: string;
    file: File;
    weightKg?: number;
    note?: string;
  }) => Promise<{ photoUrl: string; storagePath?: string; mode: 'storage' | 'compact' } | null>;
  onDeleteTransformationPhoto: (photo: TransformationPhoto) => Promise<void>;
  initialSubTab?: 'weight' | 'photos';
}

export const WeightCultView: React.FC<WeightCultViewProps> = ({
  selectedDate,
  profile,
  weightEntries,
  cultAnalyses,
  transformationPhotos,
  onAddWeightEntry,
  onDeleteWeightEntry,
  onAddCultAnalysis,
  onUpdateProfile,
  onUploadTransformationPhoto,
  onDeleteTransformationPhoto,
  initialSubTab = 'weight',
}) => {
  const [subTab, setSubTab] = useState<'weight' | 'photos'>(initialSubTab);
  const latest = weightEntries[weightEntries.length - 1];
  const activeAnalysis = cultAnalyses[0] ?? null;

  const [weightInput, setWeightInput] = useState(
    String(latest?.weightKg ?? profile.currentWeightKg)
  );
  const [bodyFatInput, setBodyFatInput] = useState(
    latest?.bodyFatPercent ? String(latest.bodyFatPercent) : ''
  );
  const [muscleInput, setMuscleInput] = useState(
    latest?.muscleMassKg ? String(latest.muscleMassKg) : ''
  );
  const [visceralInput, setVisceralInput] = useState(
    latest?.visceralFat ? String(latest.visceralFat) : ''
  );
  const [waterInput, setWaterInput] = useState(
    latest?.bodyWaterPercent ? String(latest.bodyWaterPercent) : ''
  );
  const [notesInput, setNotesInput] = useState('');
  const [weightFeedback, setWeightFeedback] = useState<string | null>(null);

  // Cult Smart Scale AI Upload state (PDF + Image)
  const [reportFileName, setReportFileName] = useState<string | null>(null);
  const [reportFileBase64, setReportFileBase64] = useState<string | null>(null);
  const [reportFileMime, setReportFileMime] = useState<string | null>(null);
  const [reportPreviewUrl, setReportPreviewUrl] = useState<string | null>(null);
  const [reportRawText, setReportRawText] = useState('');
  const [analyzingCult, setAnalyzingCult] = useState(false);
  const [cultError, setCultError] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  // Merge latest saved weight entry + latest Cult AI analysis for comprehensive Body Biometrics display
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
      bodyFatPercent: latest?.bodyFatPercent ?? ext?.bodyFatPercent,
      fatMassKg: ext?.fatMassKg,
      muscleMassKg: latest?.muscleMassKg ?? ext?.muscleMassKg,
      skeletalMuscleKg: latest?.skeletalMuscleKg ?? ext?.skeletalMuscleKg,
      leanBodyMassKg: latest?.leanBodyMassKg ?? ext?.leanBodyMassKg,
      boneMassKg: latest?.boneMassKg ?? ext?.boneMassKg,
      visceralFat: latest?.visceralFat ?? ext?.visceralFat,
      subcutaneousFatKg: latest?.subcutaneousFatKg ?? ext?.subcutaneousFatKg,
      subcutaneousFatPercent: ext?.subcutaneousFatPercent,
      bodyWaterPercent: latest?.bodyWaterPercent ?? ext?.bodyWaterPercent,
      bodyWaterKg: ext?.bodyWaterKg,
      proteinPercent: latest?.proteinPercent ?? ext?.proteinPercent,
      proteinKg: ext?.proteinKg,
      bmrKcal: latest?.bmrKcal ?? ext?.bmrKcal,
      metabolicAge: latest?.metabolicAge ?? ext?.metabolicAge,
      idealWeightKg: latest?.idealWeightKg ?? ext?.idealWeightKg,
    };
  }, [latest, activeAnalysis, profile.currentWeightKg, profile.heightCm]);

  const handleLogWeight = (e: React.FormEvent) => {
    e.preventDefault();
    const kg = Number(weightInput);
    if (!Number.isFinite(kg) || kg < 20 || kg > 350) {
      setWeightFeedback('Enter a valid weight between 20 and 350 kg.');
      return;
    }
    const bmiCalc = calculateBMI(kg, profile.heightCm);
    const entry: WeightEntry = {
      id: `weight-${selectedDate}`,
      date: selectedDate,
      weightKg: round1(kg),
      bmi: bmiCalc.bmi,
      bodyFatPercent: bodyFatInput ? round1(Number(bodyFatInput)) : undefined,
      muscleMassKg: muscleInput ? round1(Number(muscleInput)) : undefined,
      visceralFat: visceralInput ? Number(visceralInput) : undefined,
      bodyWaterPercent: waterInput ? round1(Number(waterInput)) : undefined,
      source: 'manual',
      notes: notesInput.trim() || undefined,
    };
    onAddWeightEntry(entry);
    setNotesInput('');
    setWeightFeedback(`Saved ${entry.weightKg} kg (BMI ${bmiCalc.bmi}) for ${selectedDate}.`);
  };

  const handleReportFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCultError(null);
    setAppliedBanner(null);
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

      const result: CultAnalysisResult = {
        id: `cult-${Date.now()}`,
        analyzedAt: new Date().toISOString(),
        fileName: reportFileName || 'Cult Smart Scale Report',
        extractedMetrics: data.extractedMetrics ?? ({} as CultAnalysisResult['extractedMetrics']),
        summary: typeof data.summary === 'string' ? data.summary : '',
        goalRoadmap: data.goalRoadmap ?? {
          targetWeightKg: profile.goalWeightKg,
          weightDeltaKg: round1(profile.goalWeightKg - profile.currentWeightKg),
          estimatedWeeks: 12,
          recommendedDailyCalories: 2000,
          recommendedProteinG: 140,
          recommendedCarbsG: 200,
          recommendedFatG: 60,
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
      onAddCultAnalysis(result);
      if (result.extractedMetrics.weightKg && result.extractedMetrics.weightKg > 20) {
        setWeightInput(String(round1(result.extractedMetrics.weightKg)));
      }
      setAppliedBanner(
        `Cult report analyzed! BMI ${result.extractedMetrics.bmi ?? '—'} · ${
          result.extractedMetrics.weightKg ?? '—'
        } kg extracted. Tap "Save All Metrics" below to store to ${selectedDate}.`
      );
    } catch (err) {
      setCultError(err instanceof Error ? err.message : 'Failed to analyze Cult report.');
    } finally {
      setAnalyzingCult(false);
    }
  };

  const handleSaveExtractedToWeightLog = (analysis: CultAnalysisResult) => {
    const m = analysis.extractedMetrics;
    const kg = m.weightKg && m.weightKg > 20 ? round1(m.weightKg) : profile.currentWeightKg;
    const hCm = m.heightCm && m.heightCm > 100 ? m.heightCm : profile.heightCm;
    const bmiValue = m.bmi && m.bmi > 5 ? round1(m.bmi) : calculateBMI(kg, hCm).bmi;

    onAddWeightEntry({
      id: `cult-entry-${selectedDate}-${Date.now()}`,
      date: selectedDate,
      weightKg: kg,
      bmi: bmiValue,
      healthScore: m.healthScore || undefined,
      bodyType: m.bodyType || undefined,
      bodyFatPercent: m.bodyFatPercent || undefined,
      muscleMassKg: m.muscleMassKg || undefined,
      skeletalMuscleKg: m.skeletalMuscleKg || undefined,
      leanBodyMassKg: m.leanBodyMassKg || undefined,
      boneMassKg: m.boneMassKg || undefined,
      visceralFat: m.visceralFat || undefined,
      subcutaneousFatKg: m.subcutaneousFatKg || undefined,
      bodyWaterPercent: m.bodyWaterPercent || undefined,
      proteinPercent: m.proteinPercent || undefined,
      bmrKcal: m.bmrKcal || undefined,
      metabolicAge: m.metabolicAge || undefined,
      idealWeightKg: m.idealWeightKg || undefined,
      source: 'cult_scale',
      notes: `Cult Smart Scale (${analysis.fileName || 'AI PDF Scan'})`,
    });
    setWeightInput(String(kg));
    setAppliedBanner(`Saved all Cult Smart Scale metrics (${kg} kg · BMI ${bmiValue}) to ${selectedDate}.`);
  };

  const handleApplyRoadmapToProfile = (analysis: CultAnalysisResult) => {
    const r = analysis.goalRoadmap;
    const m = analysis.extractedMetrics;
    onUpdateProfile({
      currentWeightKg: m.weightKg && m.weightKg > 20 ? round1(m.weightKg) : profile.currentWeightKg,
      heightCm: m.heightCm && m.heightCm > 100 ? Math.round(m.heightCm) : profile.heightCm,
      age: m.age && m.age >= 12 && m.age <= 100 ? Math.round(m.age) : profile.age,
      goalWeightKg: r.targetWeightKg > 30 ? round1(r.targetWeightKg) : profile.goalWeightKg,
      dailyStepGoal: r.recommendedDailySteps >= 3000 ? Math.round(r.recommendedDailySteps) : profile.dailyStepGoal,
      weeklyPaceKg: Number.isFinite(r.weeklyPaceKg) ? round1(r.weeklyPaceKg) : profile.weeklyPaceKg,
    });
    setAppliedBanner('Synced Cult metrics, goal weight, pace, and daily step target to your profile.');
  };

  const currentKg = mergedMetrics.weightKg;
  const firstKg = weightEntries[0]?.weightKg ?? currentKg;
  const periodChange = round1(currentKg - firstKg);
  const remainingToGoal = round1(currentKg - profile.goalWeightKg);

  // Visual BMI gauge marker position (clamped across 14..38 BMI range)
  const bmiGaugePct = Math.min(97, Math.max(3, ((mergedMetrics.bmi - 14) / (38 - 14)) * 100));

  const chartData = weightEntries.map((w) => ({
    date: w.date.slice(5),
    weight: w.weightKg,
  }));

  const statusTextColor = (status: string) => {
    const s = status.toLowerCase();
    if (s.includes('optimal') || s.includes('good') || s.includes('healthy') || s.includes('standard')) {
      return 'text-emerald-400 font-semibold';
    }
    if (s.includes('high') || s.includes('low') || s.includes('obese')) {
      return 'text-red-400 font-semibold';
    }
    return 'text-amber-400 font-semibold';
  };

  const biometricTiles = [
    { label: 'Body Fat', value: mergedMetrics.bodyFatPercent != null ? `${mergedMetrics.bodyFatPercent}%` : null, sub: mergedMetrics.fatMassKg != null ? `${mergedMetrics.fatMassKg} kg` : undefined },
    { label: 'Visceral Fat', value: mergedMetrics.visceralFat != null ? `${mergedMetrics.visceralFat}` : null, sub: 'Index' },
    { label: 'Muscle Mass', value: mergedMetrics.muscleMassKg != null ? `${mergedMetrics.muscleMassKg} kg` : null, sub: 'Total' },
    { label: 'Skeletal Muscle', value: mergedMetrics.skeletalMuscleKg != null ? `${mergedMetrics.skeletalMuscleKg} kg` : null, sub: 'Active' },
    { label: 'Lean Body Mass', value: mergedMetrics.leanBodyMassKg != null ? `${mergedMetrics.leanBodyMassKg} kg` : null, sub: 'Fat-free' },
    { label: 'Body Water', value: mergedMetrics.bodyWaterPercent != null ? `${mergedMetrics.bodyWaterPercent}%` : null, sub: mergedMetrics.bodyWaterKg != null ? `${mergedMetrics.bodyWaterKg} kg` : undefined },
    { label: 'Protein', value: mergedMetrics.proteinPercent != null ? `${mergedMetrics.proteinPercent}%` : null, sub: mergedMetrics.proteinKg != null ? `${mergedMetrics.proteinKg} kg` : undefined },
    { label: 'Bone Mass', value: mergedMetrics.boneMassKg != null ? `${mergedMetrics.boneMassKg} kg` : null, sub: 'Mineral' },
    { label: 'Subcutaneous Fat', value: mergedMetrics.subcutaneousFatKg != null ? `${mergedMetrics.subcutaneousFatKg} kg` : mergedMetrics.subcutaneousFatPercent != null ? `${mergedMetrics.subcutaneousFatPercent}%` : null, sub: 'Surface' },
    { label: 'BMR', value: mergedMetrics.bmrKcal != null ? `${mergedMetrics.bmrKcal} kcal` : null, sub: 'Basal/day' },
    { label: 'Body Age', value: mergedMetrics.metabolicAge != null ? `${mergedMetrics.metabolicAge} yrs` : null, sub: 'Metabolic' },
    { label: 'Standard Weight', value: mergedMetrics.idealWeightKg != null ? `${mergedMetrics.idealWeightKg} kg` : null, sub: 'Ideal ref' },
  ].filter((t) => t.value !== null);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Mobile-First Body Sub-Tab Switcher: Weight & Cult AI vs. Transformation Photos */}
      <div
        className="grid grid-cols-2 gap-1.5 p-1 bg-[#121216] border border-white/[0.08] rounded-2xl"
        role="tablist"
        aria-label="Body tracking sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'weight'}
          onClick={() => setSubTab('weight')}
          className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
            subTab === 'weight'
              ? 'bg-red-600 text-white'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          <Scale className="w-4 h-4 shrink-0" />
          Body &amp; Cult AI
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'photos'}
          onClick={() => setSubTab('photos')}
          className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
            subTab === 'photos'
              ? 'bg-red-600 text-white'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          <Camera className="w-4 h-4 shrink-0" />
          Transformations ({transformationPhotos.length})
        </button>
      </div>

      {subTab === 'photos' ? (
        <TransformationGallery
          selectedDate={selectedDate}
          currentWeightKg={currentKg}
          photos={transformationPhotos}
          onUploadPhoto={onUploadTransformationPhoto}
          onDeletePhoto={onDeleteTransformationPhoto}
        />
      ) : (
        <>
          {/* Visual BMI Range Gauge & Full Cult Smart Scale Biometrics Dashboard */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">Body Mass Index &amp; Composition</p>
                <div className="flex items-baseline gap-2.5 mt-0.5">
                  <span className="text-3xl font-extrabold font-mono tabular-nums text-white" data-testid="body-bmi-value">
                    {mergedMetrics.bmi.toFixed(1)}
                  </span>
                  <span
                    className={`text-xs font-bold px-2.5 py-0.5 rounded-lg border ${
                      mergedMetrics.bmiCategory === 'Standard'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : mergedMetrics.bmiCategory === 'Low'
                        ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                        : 'bg-red-600/20 text-red-300 border-red-500/40'
                    }`}
                  >
                    {mergedMetrics.bmiCategory}
                  </span>
                  {mergedMetrics.bodyType && (
                    <span className="text-xs font-semibold text-zinc-300">
                      · {mergedMetrics.bodyType}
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

            {/* Color-Coded BMI Range Bar */}
            <div className="space-y-1.5 pt-1">
              <div className="relative h-3 rounded-full overflow-hidden flex bg-zinc-900">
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
              <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-400">
                <span>Low &lt;18.5</span>
                <span>Standard 18.5–25.0</span>
                <span>High 25–30</span>
                <span>Obese &gt;30</span>
              </div>
            </div>

            {/* Full Cult Biometric Grid */}
            {biometricTiles.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 pt-2">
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
                Upload your Cult Smart Scale PDF or screenshot below to unlock Body Fat, Muscle Mass, Visceral Fat, Skeletal Muscle, BMR, Body Water, Protein, and Body Age here.
              </p>
            )}
          </section>

          {/* Cult Smart Scale PDF / Screenshot AI Report Analyzer */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="pb-4 border-b border-white/[0.06]">
              <h2 className="text-lg font-bold text-white">Cult Smart Scale PDF &amp; Report AI Analyzer</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Upload your Cult.fit Smart Scale PDF report or screenshot — Gemini extracts every body composition metric and builds your Goal Weight roadmap
              </p>
            </div>

            <form onSubmit={handleAnalyzeCultReport} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-2">
                <label
                  htmlFor="cult-report-upload"
                  className="flex flex-col items-center justify-center gap-2 border border-dashed border-zinc-700 bg-[#18181E] rounded-2xl p-5 cursor-pointer hover:border-red-500 transition-colors min-h-[156px]"
                >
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
                        PDF Ready · Tap Analyze Below
                      </span>
                    </>
                  ) : (
                    <>
                      <FileUp className="w-6 h-6 text-red-500" />
                      <span className="text-sm font-semibold text-white text-center">
                        {reportFileName ? reportFileName : 'Upload Cult Smart Scale PDF or Image'}
                      </span>
                      <span className="text-xs text-zinc-400 text-center">
                        PDF report, PNG, or JPG screenshot from Cult app
                      </span>
                    </>
                  )}
                </label>
                <input
                  id="cult-report-upload"
                  type="file"
                  accept="application/pdf,.pdf,image/*"
                  onChange={handleReportFileSelect}
                  className="sr-only"
                />
                {reportFileName && (
                  <button
                    type="button"
                    onClick={() => {
                      setReportFileName(null);
                      setReportFileBase64(null);
                      setReportFileMime(null);
                      setReportPreviewUrl(null);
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
                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-mono bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>

                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  disabled={analyzingCult}
                  className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 text-sm font-bold bg-red-600 text-white rounded-2xl hover:bg-red-500 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4" />
                  {analyzingCult ? 'Extracting PDF & Analyzing...' : 'Analyze Cult Smart Scale Report'}
                </motion.button>
              </div>
            </form>

            {cultError && (
              <p className="text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-2xl px-4 py-3">
                {cultError}
              </p>
            )}

            {appliedBanner && (
              <p className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-2xl px-4 py-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{appliedBanner}</span>
              </p>
            )}

            {activeAnalysis && (
              <div className="pt-5 border-t border-white/[0.08] space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-zinc-400">Latest AI Analysis · {activeAnalysis.fileName}</p>
                    <h3 className="text-base font-bold text-white mt-0.5">
                      Cult Metrics &amp; Goal Weight Roadmap
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSaveExtractedToWeightLog(activeAnalysis)}
                      className="min-h-[40px] px-3.5 py-2 text-xs font-semibold bg-red-600 text-white rounded-xl hover:bg-red-500 whitespace-nowrap"
                    >
                      Save All Metrics to {selectedDate}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyRoadmapToProfile(activeAnalysis)}
                      className="min-h-[40px] px-3.5 py-2 text-xs font-semibold bg-[#18181E] border border-white/10 text-white rounded-xl hover:bg-zinc-800 whitespace-nowrap"
                    >
                      Sync to Profile
                    </button>
                  </div>
                </div>

                <p className="text-sm text-zinc-300 leading-relaxed">{activeAnalysis.summary}</p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3.5">
                    <p className="text-[11px] text-zinc-400">Daily Intake</p>
                    <p className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
                      {activeAnalysis.goalRoadmap.recommendedDailyCalories.toLocaleString()} kcal
                    </p>
                  </div>
                  <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3.5">
                    <p className="text-[11px] text-zinc-400">P / C / F</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-red-400 mt-1">
                      {activeAnalysis.goalRoadmap.recommendedProteinG}g / {activeAnalysis.goalRoadmap.recommendedCarbsG}g / {activeAnalysis.goalRoadmap.recommendedFatG}g
                    </p>
                  </div>
                  <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3.5">
                    <p className="text-[11px] text-zinc-400">Timeline to {activeAnalysis.goalRoadmap.targetWeightKg} kg</p>
                    <p className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
                      ~{activeAnalysis.goalRoadmap.estimatedWeeks} wks
                    </p>
                  </div>
                  <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3.5">
                    <p className="text-[11px] text-zinc-400">Step Target</p>
                    <p className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
                      {activeAnalysis.goalRoadmap.recommendedDailySteps.toLocaleString()}
                    </p>
                  </div>
                </div>

                {activeAnalysis.metricAssessments.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs text-zinc-400 border-b border-white/[0.08]">
                          <th className="pb-2 font-medium">Metric</th>
                          <th className="pb-2 font-medium">Measured</th>
                          <th className="pb-2 font-medium">Status</th>
                          <th className="pb-2 font-medium">Guidance</th>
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

          {/* Weight Trend Chart & Manual Daily Log */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
            <section className="lg:col-span-7 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-white/[0.06]">
                <div>
                  <h2 className="text-lg font-bold text-white">Daily Weight Trend</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Goal {profile.goalWeightKg} kg ·{' '}
                    {remainingToGoal > 0
                      ? `${remainingToGoal.toFixed(1)} kg to lose`
                      : remainingToGoal < 0
                      ? `${Math.abs(remainingToGoal).toFixed(1)} kg to gain`
                      : 'At goal'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-bold font-mono tabular-nums text-white" data-testid="latest-weight-display">
                    {currentKg.toFixed(1)} kg
                  </p>
                  <p className="text-xs font-mono tabular-nums text-red-400">
                    {periodChange <= 0 ? `${periodChange.toFixed(1)} kg` : `+${periodChange.toFixed(1)} kg`} ({weightEntries.length} logs)
                  </p>
                </div>
              </div>

              {chartData.length === 0 ? (
                <div className="h-52 flex flex-col items-center justify-center text-center bg-[#18181E]/70 border border-dashed border-white/10 rounded-2xl p-4 space-y-1.5">
                  <p className="text-sm font-semibold text-white">No weight records yet</p>
                  <p className="text-xs text-zinc-400 max-w-xs">
                    Log your morning weight or save your analyzed Cult Smart Scale report above.
                  </p>
                </div>
              ) : (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 8, right: 14, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                      <YAxis
                        domain={['dataMin - 1.5', 'dataMax + 1.5']}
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
                      <ReferenceLine
                        y={profile.goalWeightKg}
                        stroke="#10B981"
                        strokeDasharray="4 4"
                        label={{ value: `Goal ${profile.goalWeightKg}kg`, position: 'insideTopRight', fontSize: 11, fill: '#34D399' }}
                      />
                      <Line
                        type="monotone"
                        dataKey="weight"
                        name="Weight (kg)"
                        stroke="#EF4444"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#EF4444', stroke: '#09090B', strokeWidth: 1.5 }}
                        activeDot={{ r: 6, fill: '#F87171' }}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* Daily Weigh-In Entry Form */}
            <section className="lg:col-span-5 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-4">
              <div>
                <h3 className="text-base font-bold text-white">Log Weight ({selectedDate})</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Fasted morning weigh-ins give the cleanest trend line
                </p>
              </div>

              <form onSubmit={handleLogWeight} className="space-y-3">
                <div>
                  <label htmlFor="daily-weight-kg" className="block text-xs font-medium text-zinc-300 mb-1">
                    Weight (kg) *
                  </label>
                  <input
                    id="daily-weight-kg"
                    type="number"
                    step="0.1"
                    min="20"
                    max="350"
                    required
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value)}
                    className="w-full min-h-[46px] px-3.5 py-2.5 text-base font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="daily-bf" className="block text-xs font-medium text-zinc-400 mb-1">
                      Body Fat %
                    </label>
                    <input
                      id="daily-bf"
                      type="number"
                      step="0.1"
                      placeholder="25.6"
                      value={bodyFatInput}
                      onChange={(e) => setBodyFatInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="daily-muscle" className="block text-xs font-medium text-zinc-400 mb-1">
                      Muscle kg
                    </label>
                    <input
                      id="daily-muscle"
                      type="number"
                      step="0.1"
                      placeholder="61.1"
                      value={muscleInput}
                      onChange={(e) => setMuscleInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl"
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
                      placeholder="11"
                      value={visceralInput}
                      onChange={(e) => setVisceralInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl"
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
                      placeholder="50.1"
                      value={waterInput}
                      onChange={(e) => setWaterInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="daily-weight-notes" className="block text-xs font-medium text-zinc-400 mb-1">
                    Notes
                  </label>
                  <input
                    id="daily-weight-notes"
                    type="text"
                    placeholder="Morning fasted weigh-in"
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl"
                  />
                </div>

                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  className="w-full min-h-[48px] py-3 px-4 text-sm font-semibold bg-zinc-100 text-zinc-950 rounded-2xl hover:bg-white transition-colors flex items-center justify-center gap-2"
                >
                  <Scale className="w-4 h-4" />
                  Save Daily Weight
                </motion.button>

                {weightFeedback && (
                  <p className="text-xs text-red-200 bg-red-950/50 border border-red-500/30 rounded-2xl px-3.5 py-2">
                    {weightFeedback}
                  </p>
                )}
              </form>
            </section>
          </div>

          {/* Weight History List */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-white">Weight &amp; Cult History</h3>
              <span className="text-xs font-mono tabular-nums text-zinc-400">
                {weightEntries.length} logs
              </span>
            </div>
            {weightEntries.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">
                Your logged weigh-ins and Cult Smart Scale imports will appear here in real time.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {[...weightEntries].reverse().map((w) => (
                  <div key={w.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2.5">
                        <span className="text-base font-bold font-mono tabular-nums text-white">
                          {w.weightKg.toFixed(1)} kg
                        </span>
                        {w.bmi && (
                          <span className="text-xs font-mono tabular-nums text-red-400 font-semibold">
                            BMI {w.bmi.toFixed(1)}
                          </span>
                        )}
                        <span className="text-xs font-mono tabular-nums text-zinc-400">{w.date}</span>
                      </div>
                      <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5 truncate">
                        {w.source === 'cult_scale' ? 'Cult Smart Scale' : 'Manual'}
                        {w.bodyType ? ` · ${w.bodyType}` : ''}
                        {w.bodyFatPercent ? ` · BF ${w.bodyFatPercent}%` : ''}
                        {w.muscleMassKg ? ` · Muscle ${w.muscleMassKg}kg` : ''}
                        {w.bmrKcal ? ` · BMR ${w.bmrKcal}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteWeightEntry(w.id)}
                      aria-label={`Delete weight log for ${w.date}`}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-xl shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
