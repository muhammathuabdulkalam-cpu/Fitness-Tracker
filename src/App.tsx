import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Dumbbell,
  Footprints,
  LayoutDashboard,
  Scale,
  User,
  Utensils,
} from 'lucide-react';
import { AfzyFitLogo } from './components/AfzyFitLogo';
import { AuthGate } from './components/AuthGate';
import { CalendarDatePicker } from './components/CalendarDatePicker';
import { FitnessChatbot } from './components/FitnessChatbot';
import { FoodTrackerView } from './components/FoodTrackerView';
import { OverviewView } from './components/OverviewView';
import { ProfileView } from './components/ProfileView';
import { StepCounterView } from './components/StepCounterView';
import { WeightCultView } from './components/WeightCultView';
import { WorkoutTrackerView } from './components/WorkoutTrackerView';
import { useFitnessStore } from './store/useFitnessStore';
import type { AppTab } from './types/fitness';
import {
  calculateDailyTargets,
  calculateStepMetrics,
  calculateWorkoutTotals,
  extractBodyComposition,
  formatDateISO,
  getRecentDates,
  round1,
} from './utils/fitnessMath';

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'steps', label: 'Step Counter', shortLabel: 'Steps', icon: Footprints },
  { id: 'food', label: 'Food Tracker', shortLabel: 'Food', icon: Utensils },
  { id: 'workout', label: 'Gym Workout', shortLabel: 'Gym', icon: Dumbbell },
  { id: 'weight', label: 'Weight Management', shortLabel: 'Weight', icon: Scale },
  { id: 'profile', label: 'Profile & Goals', shortLabel: 'Profile', icon: User },
];

const VIEW_TITLES: Record<AppTab, string> = {
  overview: 'Daily Overview',
  steps: 'Step Counter',
  food: 'Food & Calories',
  workout: 'Gym Workout',
  weight: 'Weight Management',
  profile: 'Profile & Goals',
};

export default function App() {
  const store = useFitnessStore();
  const todayISO = useMemo(() => formatDateISO(new Date()), []);

  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [hasVisitedSteps, setHasVisitedSteps] = useState(false);
  const [weightInitialSubTab, setWeightInitialSubTab] = useState<'weight' | 'cult' | 'photos'>('weight');
  const [selectedDate, setSelectedDate] = useState<string>(todayISO);
  const dateStripRef = useRef<HTMLDivElement | null>(null);
  const activeDateBtnRef = useRef<HTMLButtonElement | null>(null);

  // Collect all dates that contain saved user logs for Calendar Picker red indicators
  const activeDates = useMemo(() => {
    const set = new Set<string>();
    for (const [iso, rec] of Object.entries(store.state.stepsByDate)) {
      if (rec.totalSteps > 0) set.add(iso);
    }
    for (const f of store.state.foodLogs) {
      if (f.date) set.add(f.date);
    }
    for (const [iso, w] of Object.entries(store.state.workoutsByDate)) {
      if (w.exercises.length > 0) set.add(iso);
    }
    for (const wt of store.state.weightEntries) {
      if (wt.date) set.add(wt.date);
    }
    for (const p of store.state.transformationPhotos) {
      if (p.date) set.add(p.date);
    }
    return set;
  }, [
    store.state.stepsByDate,
    store.state.foodLogs,
    store.state.workoutsByDate,
    store.state.weightEntries,
    store.state.transformationPhotos,
  ]);

  // Dynamic 7-day strip: shows the latest 7 days normally, or shifts to include any historical calendar date chosen
  const stripDates = useMemo(() => {
    const defaultWeek = getRecentDates(7);
    if (defaultWeek.includes(selectedDate)) return defaultWeek;
    const [y, m, d] = selectedDate.split('-').map(Number);
    const anchor = new Date(y || new Date().getFullYear(), (m || 1) - 1, d || 1);
    return getRecentDates(7, anchor);
  }, [selectedDate]);

  // Keep active / current date visible in the horizontal date strip instead of starting scrolled far left
  useLayoutEffect(() => {
    const syncDateStripScroll = () => {
      const container = dateStripRef.current;
      const activeBtn = activeDateBtnRef.current;
      if (!container || !activeBtn) return;
      const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
      const desiredLeft = activeBtn.offsetLeft + activeBtn.offsetWidth - container.clientWidth + 6;
      container.scrollLeft = Math.max(0, Math.min(maxScroll, desiredLeft));
    };
    syncDateStripScroll();
    window.addEventListener('resize', syncDateStripScroll);
    return () => window.removeEventListener('resize', syncDateStripScroll);
  }, [selectedDate, stripDates, store.authReady, store.user]);

  const latestBody = useMemo(() => {
    const sorted = [...store.state.weightEntries].sort((a, b) => a.date.localeCompare(b.date));
    const onOrBefore = sorted.filter((w) => w.date <= selectedDate);
    return onOrBefore[onOrBefore.length - 1] ?? sorted[sorted.length - 1];
  }, [store.state.weightEntries, selectedDate]);

  const latestCult = store.state.cultAnalyses[0] ?? null;
  const effectiveWeightKg = latestBody?.weightKg ?? store.state.profile.currentWeightKg;

  const bodyComp = useMemo(
    () => extractBodyComposition(latestBody, latestCult, effectiveWeightKg),
    [latestBody, latestCult, effectiveWeightKg]
  );

  // Live selected-date context for AfzyFIt AI Coach Chatbot
  const chatContext = useMemo(() => {
    const profile = { ...store.state.profile, currentWeightKg: effectiveWeightKg };
    const targets = calculateDailyTargets(profile, bodyComp);
    const daySteps = store.state.stepsByDate[selectedDate]?.totalSteps ?? 0;
    const stepMetrics = calculateStepMetrics(
      daySteps,
      profile.currentWeightKg,
      profile.heightCm,
      profile.gender
    );
    const workout = store.state.workoutsByDate[selectedDate];
    const workoutTotals = workout
      ? calculateWorkoutTotals(workout.exercises, profile.currentWeightKg)
      : { completedSets: 0, caloriesBurned: 0 };

    const dayFood = store.state.foodLogs.filter((f) => f.date === selectedDate);
    const foodTotals = dayFood.reduce(
      (acc, item) => ({
        calories: acc.calories + item.calories,
        protein: round1(acc.protein + item.protein),
        carbs: round1(acc.carbs + item.carbs),
        fat: round1(acc.fat + item.fat),
      }),
      { calories: 0, protein: 0, carbs: 0, fat: 0 }
    );

    return {
      date: selectedDate,
      steps: daySteps,
      stepDistanceKm: stepMetrics.distanceKm,
      stepCalories: stepMetrics.caloriesBurned,
      gymCalories: workoutTotals.caloriesBurned,
      completedSets: workoutTotals.completedSets,
      combinedBurn: stepMetrics.caloriesBurned + workoutTotals.caloriesBurned,
      caloriesEaten: foodTotals.calories,
      proteinG: foodTotals.protein,
      carbsG: foodTotals.carbs,
      fatG: foodTotals.fat,
      targetIntakeKcal: targets.targetCalories,
    };
  }, [
    selectedDate,
    store.state.profile,
    bodyComp,
    store.state.stepsByDate,
    store.state.workoutsByDate,
    store.state.foodLogs,
  ]);

  const handleNavigate = (tab: AppTab) => {
    if (tab === 'steps') {
      setHasVisitedSteps(true);
    }
    if (tab === 'weight') {
      setWeightInitialSubTab('weight');
    }
    setActiveTab(tab);
  };

  const handleOpenTransformations = () => {
    setWeightInitialSubTab('photos');
    setActiveTab('weight');
  };

  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify(store.state, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `afzyfit-backup-${todayISO}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatShortDay = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const wd = dt.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 1);
    return { wd, day: d };
  };

  // Bootstrapping Firebase Auth state
  if (!store.authReady) {
    return (
      <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col items-center justify-center gap-4 p-6">
        <AfzyFitLogo size="lg" />
        <p className="text-xs font-medium text-zinc-400">Syncing real-time workspace...</p>
      </div>
    );
  }

  // Require real Google account so every step, meal, workout, and photo syncs privately to Firebase
  if (!store.user) {
    return (
      <AuthGate
        onSignIn={store.signInWithGoogle}
        signingIn={store.signingIn}
        error={store.authError}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar Rail (240px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-[#0D0D10] border-r border-white/[0.08] z-30">
        <div className="h-16 px-5 flex items-center border-b border-white/[0.06]">
          <AfzyFitLogo size="md" />
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative isolate w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-semibold rounded-2xl transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'text-white'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="desktop-nav-active"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 bg-red-600/20 border border-red-500/40 rounded-2xl -z-10"
                  />
                )}
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-red-500' : 'text-zinc-500'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={() => handleNavigate('profile')}
            className="w-full text-left px-3 py-2.5 rounded-2xl bg-[#141419] border border-white/[0.06] hover:border-red-500/40 transition-colors flex items-center gap-2.5"
          >
            <div className="w-9 h-9 rounded-xl overflow-hidden bg-[#18181E] border border-red-500/40 flex items-center justify-center shrink-0">
              {store.state.profile.photoUrl ? (
                <img
                  src={store.state.profile.photoUrl}
                  alt={store.state.profile.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-4 h-4 text-zinc-400" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{store.state.profile.name}</p>
              <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5">
                {store.state.profile.currentWeightKg} kg →{' '}
                <span className="text-red-400">{store.state.profile.goalWeightKg} kg</span>
              </p>
            </div>
          </button>
        </div>
      </aside>

      {/* Mobile Compact Sticky Top Bar (52px height) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] bg-[#09090B]/92 backdrop-blur-xl border-b border-white/[0.08] px-3.5 flex items-center justify-between gap-2">
        <AfzyFitLogo size="sm" />
        <span className="text-xs font-medium text-zinc-400 truncate">
          {VIEW_TITLES[activeTab]}
        </span>
        <motion.button
          whileTap={{ scale: 0.92 }}
          type="button"
          onClick={() => handleNavigate('profile')}
          aria-label="Open Profile and Goals"
          className={`min-w-[44px] min-h-[44px] flex items-center justify-end gap-2 text-xs font-semibold ${
            activeTab === 'profile' ? 'text-red-400' : 'text-zinc-200'
          }`}
        >
          <span className="truncate max-w-[68px]">{store.state.profile.name}</span>
          <span className="w-7 h-7 rounded-full overflow-hidden bg-[#18181E] border border-red-500/60 flex items-center justify-center shrink-0">
            {store.state.profile.photoUrl ? (
              <img
                src={store.state.profile.photoUrl}
                alt={store.state.profile.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <User className="w-3.5 h-3.5 text-zinc-300" />
            )}
          </span>
        </motion.button>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Calendar Picker + Horizontal 7-Day Date Strip */}
        <div className="bg-[#0D0D10] border-b border-white/[0.06] px-3.5 sm:px-6 lg:px-8 py-2.5">
          <div className="max-w-6xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
            <div className="hidden lg:flex items-baseline gap-3 min-w-0">
              <h1 className="text-xl font-bold tracking-tight text-white truncate">
                {VIEW_TITLES[activeTab]}
              </h1>
              <span className="text-xs font-mono tabular-nums text-zinc-400 whitespace-nowrap shrink-0">
                {selectedDate === todayISO ? `Today · ${selectedDate}` : selectedDate}
              </span>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <CalendarDatePicker
                selectedDate={selectedDate}
                todayISO={todayISO}
                activeDates={activeDates}
                onSelectDate={setSelectedDate}
              />

              <div
                ref={dateStripRef}
                className="flex-1 flex items-center justify-start gap-1 overflow-x-auto no-scrollbar"
                role="group"
                aria-label="Select date"
              >
                {stripDates.map((iso) => {
                  const { wd, day } = formatShortDay(iso);
                  const active = selectedDate === iso;
                  const hasData = activeDates.has(iso);
                  return (
                    <button
                      key={iso}
                      ref={active ? activeDateBtnRef : undefined}
                      type="button"
                      onClick={() => setSelectedDate(iso)}
                      aria-label={`Select date ${iso}`}
                      aria-pressed={active}
                      className={`relative isolate min-h-[40px] min-w-[38px] sm:min-w-[42px] px-1.5 sm:px-2 py-1 text-xs font-mono tabular-nums rounded-2xl transition-colors whitespace-nowrap shrink-0 flex flex-col items-center justify-center ${
                        active ? 'text-white font-bold' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="active-date-bg"
                          transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                          className="absolute inset-0 bg-red-600 rounded-2xl -z-10"
                        />
                      )}
                      <span className="text-[10px] leading-none opacity-85">{wd}</span>
                      <span className="text-xs leading-tight mt-0.5">{day}</span>
                      {hasData && (
                        <span
                          className={`w-1 h-1 rounded-full mt-0.5 ${
                            active ? 'bg-white' : 'bg-red-500'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedDate !== todayISO && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayISO)}
                  className="min-h-[36px] px-2.5 py-1 rounded-xl bg-red-600/15 border border-red-500/40 text-[11px] font-semibold text-red-300 hover:bg-red-600/25 whitespace-nowrap shrink-0"
                >
                  Today
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Animated View Container */}
        <main className="flex-1 px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 lg:pb-10">
          <div className="max-w-6xl mx-auto">
            {hasVisitedSteps && (
              <div hidden={activeTab !== 'steps'} aria-hidden={activeTab !== 'steps'}>
                <StepCounterView
                  accountId={store.user.uid}
                  selectedDate={selectedDate}
                  profile={store.state.profile}
                  stepsByDate={store.state.stepsByDate}
                  onAddSession={store.addStepsSession}
                  onDeleteSession={store.deleteStepsSession}
                  onCreatePairCode={store.createStepTrackerPairing}
                  isVisible={activeTab === 'steps'}
                />
              </div>
            )}

            {activeTab !== 'steps' && (
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                >
                  {activeTab === 'overview' && (
                    <OverviewView
                      selectedDate={selectedDate}
                      profile={store.state.profile}
                      stepsByDate={store.state.stepsByDate}
                      foodLogs={store.state.foodLogs}
                      workoutsByDate={store.state.workoutsByDate}
                      weightEntries={store.state.weightEntries}
                      cultAnalyses={store.state.cultAnalyses}
                      dailySummary={store.state.dailySummaries[selectedDate]}
                      onSaveDailySummary={store.saveDailySummary}
                      onNavigate={handleNavigate}
                    />
                  )}

                  {activeTab === 'food' && (
                    <FoodTrackerView
                      selectedDate={selectedDate}
                      profile={store.state.profile}
                      bodyComp={bodyComp}
                      allFoods={store.allFoods}
                      foodLogs={store.state.foodLogs}
                      onAddFoodLog={store.addFoodLog}
                      onUpdateFoodLog={store.updateFoodLog}
                      onDeleteFoodLog={store.deleteFoodLog}
                      onAddCustomFood={store.addCustomFood}
                    />
                  )}

                  {activeTab === 'workout' && (
                    <WorkoutTrackerView
                      selectedDate={selectedDate}
                      profile={store.state.profile}
                      allExercises={store.allExercises}
                      routines={store.state.routines}
                      workoutsByDate={store.state.workoutsByDate}
                      workoutForDate={store.state.workoutsByDate[selectedDate]}
                      onSaveWorkout={store.saveWorkoutForDate}
                      onSaveRoutine={store.saveRoutine}
                      onDeleteRoutine={store.deleteRoutine}
                      onAddCustomExercise={store.addCustomExercise}
                    />
                  )}

                  {activeTab === 'weight' && (
                    <WeightCultView
                      key={weightInitialSubTab}
                      selectedDate={selectedDate}
                      profile={store.state.profile}
                      weightEntries={store.state.weightEntries}
                      cultAnalyses={store.state.cultAnalyses}
                      foodLogs={store.state.foodLogs}
                      transformationPhotos={store.state.transformationPhotos}
                      onAddWeightEntry={store.addWeightEntry}
                      onDeleteWeightEntry={store.deleteWeightEntry}
                      onAddCultAnalysis={store.addCultAnalysis}
                      onUpdateProfile={store.updateProfile}
                      onUploadTransformationPhoto={store.addTransformationPhoto}
                      onDeleteTransformationPhoto={store.deleteTransformationPhoto}
                      initialSubTab={weightInitialSubTab}
                    />
                  )}

                  {activeTab === 'profile' && (
                    <ProfileView
                      profile={store.state.profile}
                      bodyComp={bodyComp}
                      userEmail={store.user.email}
                      transformationCount={store.state.transformationPhotos.length}
                      onUpdateProfile={store.updateProfile}
                      onUploadProfilePhoto={store.uploadProfilePhoto}
                      onOpenTransformations={handleOpenTransformations}
                      onSignOut={store.signOutUser}
                      onExportBackup={handleExportBackup}
                      onResetAllData={store.resetAllData}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </main>
      </div>

      {/* Floating AfzyFIt AI Coach Chatbot */}
      <FitnessChatbot
        profile={store.state.profile}
        selectedDate={selectedDate}
        todayContext={chatContext}
        latestBody={latestBody}
      />

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar (62px -> total mobile sticky 114px / 844px = 13.5% < 15%) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[62px] bg-[#09090B]/95 backdrop-blur-xl border-t border-white/[0.08] grid grid-cols-5 items-center px-1"
      >
        {NAV_ITEMS.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <motion.button
              whileTap={{ scale: 0.9 }}
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                isActive ? 'text-red-500' : 'text-zinc-500'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="mobile-tab-top-bar"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute -top-[7px] w-8 h-[2.5px] bg-red-500 rounded-full"
                />
              )}
              <Icon className="w-5 h-5" />
              <span className={`text-[10px] tracking-tight ${isActive ? 'font-bold text-white' : 'font-medium'}`}>
                {item.shortLabel}
              </span>
            </motion.button>
          );
        })}
      </nav>
    </div>
  );
}
