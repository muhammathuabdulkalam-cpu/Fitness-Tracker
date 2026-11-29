import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Camera, Download, LogOut, RotateCcw, Save, User } from 'lucide-react';
import type { ActivityLevel, FitnessGoal, Gender, UserProfile } from '../types/fitness';
import {
  calculateBMI,
  calculateDailyTargets,
  normalizeWeeklyPaceForGoal,
  calculateStrideLengthMeters,
  resolveFitnessGoal,
  type BodyCompositionContext,
} from '../utils/fitnessMath';

interface ProfileViewProps {
  profile: UserProfile;
  bodyComp?: BodyCompositionContext;
  userEmail?: string | null;
  transformationCount: number;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void> | void;
  onUploadProfilePhoto: (
    file: File
  ) => Promise<{ photoUrl: string; storagePath?: string; mode: 'storage' | 'compact' } | null>;
  onOpenTransformations: () => void;
  onSignOut: () => Promise<void>;
  onExportBackup: () => void;
  onResetAllData: () => Promise<void> | void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  bodyComp,
  userEmail,
  transformationCount,
  onUpdateProfile,
  onUploadProfilePhoto,
  onOpenTransformations,
  onSignOut,
  onExportBackup,
  onResetAllData,
}) => {
  const [name, setName] = useState(profile.name);
  const [age, setAge] = useState(String(profile.age));
  const [gender, setGender] = useState<Gender>(profile.gender);
  const [heightCm, setHeightCm] = useState(String(profile.heightCm));
  const [currentWeightKg, setCurrentWeightKg] = useState(String(profile.currentWeightKg));
  const [goalWeightKg, setGoalWeightKg] = useState(String(profile.goalWeightKg));
  const [fitnessGoal, setFitnessGoal] = useState<FitnessGoal>(() => resolveFitnessGoal(profile));
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(profile.activityLevel);
  const [dailyStepGoal, setDailyStepGoal] = useState(String(profile.dailyStepGoal));
  const [weeklyPaceKg, setWeeklyPaceKg] = useState(String(profile.weeklyPaceKg));
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // Sync live Firestore profile updates into form fields
  useEffect(() => {
    setName(profile.name);
    setAge(String(profile.age));
    setGender(profile.gender);
    setHeightCm(String(profile.heightCm));
    setCurrentWeightKg(String(profile.currentWeightKg));
    setGoalWeightKg(String(profile.goalWeightKg));
    setFitnessGoal(resolveFitnessGoal(profile));
    setActivityLevel(profile.activityLevel);
    setDailyStepGoal(String(profile.dailyStepGoal));
    setWeeklyPaceKg(String(profile.weeklyPaceKg));
  }, [profile]);

  const previewProfile: UserProfile = {
    name: name.trim() || profile.name,
    email: profile.email,
    photoUrl: profile.photoUrl,
    age: Math.max(10, Math.min(110, Number(age) || profile.age)),
    gender,
    heightCm: Math.max(100, Math.min(250, Number(heightCm) || profile.heightCm)),
    currentWeightKg: Math.max(25, Math.min(300, Number(currentWeightKg) || profile.currentWeightKg)),
    goalWeightKg: Math.max(25, Math.min(300, Number(goalWeightKg) || profile.goalWeightKg)),
    fitnessGoal,
    activityLevel,
    dailyStepGoal: Math.max(1000, Math.min(100000, Number(dailyStepGoal) || profile.dailyStepGoal)),
    weeklyPaceKg: normalizeWeeklyPaceForGoal(
      Math.max(25, Math.min(300, Number(goalWeightKg) || profile.goalWeightKg)),
      Math.max(25, Math.min(300, Number(currentWeightKg) || profile.currentWeightKg)),
      Number.isFinite(Number(weeklyPaceKg)) ? Number(weeklyPaceKg) : profile.weeklyPaceKg,
      fitnessGoal
    ),
  };

  const targets = calculateDailyTargets(previewProfile, bodyComp);
  const bmi = calculateBMI(previewProfile.currentWeightKg, previewProfile.heightCm);
  const strideM = calculateStrideLengthMeters(previewProfile.heightCm, previewProfile.gender);

  const totalInches = previewProfile.heightCm / 2.54;
  const feet = Math.floor(totalInches / 12);
  const inches = Math.round(totalInches % 12);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isImage =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);
    if (file.type && !isImage) {
      setPhotoError('Please choose a JPG, PNG, or WebP photo.');
      return;
    }
    setPhotoUploading(true);
    setPhotoError(null);
    try {
      await onUploadProfilePhoto(file);
      setSavedNotice('Profile photo updated in real time.');
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Failed to upload profile photo.');
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateProfile(previewProfile);
    setSavedNotice(
      `Profile saved for ${previewProfile.name}. Daily target updated to ${targets.targetCalories.toLocaleString()} kcal.`
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
      {/* Profile Photo + Editable Details */}
      <section className="lg:col-span-7 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-5">
        {/* Profile Avatar Header */}
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-white/[0.06]">
          <div className="flex items-center gap-3.5 min-w-0">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              tabIndex={-1}
              aria-hidden="true"
              onChange={handlePhotoChange}
              style={{ position: 'fixed', left: '-9999px', top: 0, width: '1px', height: '1px', opacity: 0 }}
            />
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              aria-label="Change profile photo"
              className="relative w-16 h-16 rounded-2xl overflow-hidden bg-[#18181E] border-2 border-red-500/60 flex items-center justify-center cursor-pointer shrink-0 group"
            >
              {profile.photoUrl ? (
                <img
                  src={profile.photoUrl}
                  alt={profile.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-7 h-7 text-zinc-400" />
              )}
              <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <Camera className="w-5 h-5 text-white" />
              </span>
            </button>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-white truncate">{profile.name}</h2>
              {userEmail && <p className="text-xs text-zinc-400 truncate">{userEmail}</p>}
              <label
                htmlFor="profile-avatar-upload"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-400 hover:text-red-300 cursor-pointer mt-1"
              >
                <Camera className="w-3.5 h-3.5" />
                {photoUploading ? 'Uploading photo...' : 'Change Profile Photo'}
              </label>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenTransformations}
            className="min-h-[40px] px-3 py-2 text-xs font-semibold bg-[#18181E] border border-white/10 text-white rounded-2xl hover:border-red-500/40 whitespace-nowrap shrink-0"
          >
            Photos ({transformationCount})
          </button>
        </div>

        {photoError && (
          <p className="text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-2xl px-4 py-2.5">
            {photoError}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="profile-name" className="block text-xs font-medium text-zinc-300 mb-1">
                Full Name
              </label>
              <input
                id="profile-name"
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="profile-age" className="block text-xs font-medium text-zinc-300 mb-1">
                  Age
                </label>
                <input
                  id="profile-age"
                  type="number"
                  min="12"
                  max="100"
                  required
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl"
                />
              </div>
              <div>
                <label htmlFor="profile-gender" className="block text-xs font-medium text-zinc-300 mb-1">
                  Gender
                </label>
                <select
                  id="profile-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as Gender)}
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm bg-[#18181E] text-white border border-white/10 rounded-2xl"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label htmlFor="profile-height" className="block text-xs font-medium text-zinc-300 mb-1">
                Height (cm) · {feet}&apos;{inches}&quot;
              </label>
              <input
                id="profile-height"
                type="number"
                step="0.5"
                min="100"
                max="240"
                required
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl"
              />
            </div>
            <div>
              <label htmlFor="profile-weight" className="block text-xs font-medium text-zinc-300 mb-1">
                Current Weight (kg)
              </label>
              <input
                id="profile-weight"
                type="number"
                step="0.1"
                min="25"
                max="300"
                required
                value={currentWeightKg}
                onChange={(e) => setCurrentWeightKg(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl"
              />
            </div>
            <div>
              <label htmlFor="profile-goal-weight" className="block text-xs font-medium text-zinc-300 mb-1">
                Goal Weight (kg)
              </label>
              <input
                id="profile-goal-weight"
                type="number"
                step="0.1"
                min="25"
                max="300"
                required
                value={goalWeightKg}
                onChange={(e) => setGoalWeightKg(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label htmlFor="profile-fitness-goal" className="block text-xs font-medium text-zinc-300 mb-1">
                Fitness Goal
              </label>
              <select
                id="profile-fitness-goal"
                value={fitnessGoal}
                onChange={(e) => {
                  const next = e.target.value as FitnessGoal;
                  setFitnessGoal(next);
                  if (next === 'maintenance') setWeeklyPaceKg('0');
                  else if (next === 'weight_loss' && Number(weeklyPaceKg) >= 0) setWeeklyPaceKg('-0.5');
                  else if (next === 'muscle_gain' && Number(weeklyPaceKg) <= 0) setWeeklyPaceKg('0.25');
                }}
                className="w-full min-h-[44px] px-3 py-2.5 text-sm bg-[#18181E] text-white border border-white/10 rounded-2xl"
              >
                <option value="weight_loss">Weight Loss</option>
                <option value="maintenance">Maintenance</option>
                <option value="muscle_gain">Muscle Gain</option>
              </select>
            </div>

            <div>
              <label htmlFor="profile-activity" className="block text-xs font-medium text-zinc-300 mb-1">
                Activity Level
              </label>
              <select
                id="profile-activity"
                value={activityLevel}
                onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)}
                className="w-full min-h-[44px] px-3 py-2.5 text-sm bg-[#18181E] text-white border border-white/10 rounded-2xl"
              >
                <option value="sedentary">Sedentary</option>
                <option value="lightly_active">Lightly Active</option>
                <option value="moderately_active">Moderately Active</option>
                <option value="very_active">Very Active</option>
              </select>
            </div>

            <div>
              <label htmlFor="profile-pace" className="block text-xs font-medium text-zinc-300 mb-1">
                Weekly Goal Pace
              </label>
              <select
                id="profile-pace"
                value={String(previewProfile.weeklyPaceKg)}
                onChange={(e) => setWeeklyPaceKg(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2.5 text-sm bg-[#18181E] text-white border border-white/10 rounded-2xl"
              >
                <option value="-0.75">Fast Loss (-0.75 kg/wk)</option>
                <option value="-0.5">Steady Loss (-0.5 kg/wk)</option>
                <option value="-0.25">Mild Loss (-0.25 kg/wk)</option>
                <option value="0">Maintain (0 kg/wk)</option>
                <option value="0.25">Lean Gain (+0.25 kg/wk)</option>
                <option value="0.5">Bulk (+0.5 kg/wk)</option>
              </select>
            </div>

            <div>
              <label htmlFor="profile-step-goal" className="block text-xs font-medium text-zinc-300 mb-1">
                Daily Step Goal
              </label>
              <input
                id="profile-step-goal"
                type="number"
                step="500"
                min="1000"
                max="50000"
                required
                value={dailyStepGoal}
                onChange={(e) => setDailyStepGoal(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl"
              />
            </div>
          </div>

          <motion.button
            whileTap={{ scale: 0.97 }}
            type="submit"
            className="w-full sm:w-auto min-h-[48px] px-6 py-3 text-sm font-semibold bg-red-600 text-white rounded-2xl hover:bg-red-500 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            Save Profile &amp; Recalculate
          </motion.button>

          {savedNotice && (
            <p className="text-xs text-red-200 bg-red-950/50 border border-red-500/30 rounded-2xl px-4 py-2.5" data-testid="profile-saved-notice">
              {savedNotice}
            </p>
          )}
        </form>
      </section>

      {/* Live Metabolic Targets & Account Controls */}
      <aside className="lg:col-span-5 space-y-4">
        <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-3">
          <h3 className="text-base font-bold text-white">Calculated Targets</h3>
          <div className="divide-y divide-white/[0.06] text-sm">
            <div className="py-2.5 flex justify-between">
              <span className="text-zinc-400">BMI</span>
              <span className="font-mono tabular-nums font-semibold text-white" data-testid="profile-bmi">
                {bmi.bmi} ({bmi.category})
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-zinc-400">BMR ({targets.bmrMethod.split(' ')[0]})</span>
              <span className="font-mono tabular-nums font-semibold text-white" data-testid="profile-bmr">
                {targets.bmr.toLocaleString()} kcal
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-zinc-400">Maintenance (TDEE)</span>
              <span className="font-mono tabular-nums font-semibold text-white">
                {targets.maintenanceCalories.toLocaleString()} kcal
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-zinc-400">Daily Intake Goal</span>
              <span className="font-mono tabular-nums font-bold text-red-400" data-testid="profile-target-kcal">
                {targets.targetCalories.toLocaleString()} kcal
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-zinc-400">Daily Deficit / Surplus</span>
              <span className="font-mono tabular-nums text-emerald-400">
                {targets.dailyDeltaKcal < 0
                  ? `-${Math.abs(targets.dailyDeltaKcal)} kcal`
                  : targets.dailyDeltaKcal > 0
                  ? `+${targets.dailyDeltaKcal} kcal`
                  : '0 kcal'}
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-zinc-400">Macros (P/C/F/Fib)</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {targets.proteinG}g / {targets.carbsG}g / {targets.fatG}g / {targets.fiberG}g
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-zinc-400">Stride Length</span>
              <span className="font-mono tabular-nums text-zinc-200">{strideM} m</span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-zinc-400">Time to Goal</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {targets.estimatedWeeksToGoal === 0
                  ? 'At goal'
                  : targets.estimatedWeeksToGoal === null
                    ? 'No pace set'
                    : `~${targets.estimatedWeeksToGoal} wks`}
              </span>
            </div>
          </div>
        </section>

        <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-3">
          <h3 className="text-base font-bold text-white">Firebase Cloud Sync &amp; Account</h3>
          <p className="text-xs text-zinc-400">
            All steps, food logs, gym workouts, weight logs, Cult reports, and transformation photos sync live to your Firebase account.
          </p>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onExportBackup}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold bg-[#18181E] border border-white/10 text-white rounded-2xl hover:bg-zinc-800 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-red-500" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold bg-[#18181E] border border-white/10 text-zinc-200 rounded-2xl hover:bg-zinc-800 flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 text-zinc-400" />
              Sign Out
            </button>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="min-h-[42px] px-4 py-2 text-xs font-semibold text-red-400 border border-red-500/30 rounded-2xl hover:bg-red-950/40 flex items-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear Logs
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onResetAllData();
                    setConfirmReset(false);
                    setSavedNotice('All logged fitness history cleared.');
                  }}
                  className="min-h-[40px] px-3.5 py-2 text-xs font-semibold bg-red-600 text-white rounded-xl hover:bg-red-500 whitespace-nowrap"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[40px] px-2 text-xs text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>
      </aside>
    </div>
  );
};
