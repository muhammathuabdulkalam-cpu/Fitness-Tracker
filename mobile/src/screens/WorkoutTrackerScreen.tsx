import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Line, Path } from 'react-native-svg';

const STORAGE_KEY = 'afzyfit_workout_logs';

interface WorkoutExercise {
  id: string;
  name: string;
  muscleGroup: string;
  category: 'strength' | 'cardio' | 'core' | 'hiit';
  sets: ExerciseSet[];
  completedAt: string;
}

interface ExerciseSet {
  id?: string;
  reps: number;
  weightKg: number;
  rpe?: number;
  completed: boolean;
}

interface WorkoutSession {
  id: string;
  date: string;
  name: string;
  exercises: WorkoutExercise[];
  totalVolumeKg: number;
  durationMinutes: number;
  caloriesBurned: number;
  completedAt: string;
}

const MUSCLE_GROUPS = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Cardio'];
const EXERCISE_DB = [
  { name: 'Bench Press', muscleGroup: 'Chest', category: 'strength' as const },
  { name: 'Incline Dumbbell Press', muscleGroup: 'Chest', category: 'strength' as const },
  { name: 'Push-ups', muscleGroup: 'Chest', category: 'strength' as const },
  { name: 'Pull-ups', muscleGroup: 'Back', category: 'strength' as const },
  { name: 'Bent Over Row', muscleGroup: 'Back', category: 'strength' as const },
  { name: 'Lat Pulldown', muscleGroup: 'Back', category: 'strength' as const },
  { name: 'Squat', muscleGroup: 'Legs', category: 'strength' as const },
  { name: 'Deadlift', muscleGroup: 'Legs', category: 'strength' as const },
  { name: 'Leg Press', muscleGroup: 'Legs', category: 'strength' as const },
  { name: 'Lunges', muscleGroup: 'Legs', category: 'strength' as const },
  { name: 'Overhead Press', muscleGroup: 'Shoulders', category: 'strength' as const },
  { name: 'Lateral Raise', muscleGroup: 'Shoulders', category: 'strength' as const },
  { name: 'Bicep Curl', muscleGroup: 'Arms', category: 'strength' as const },
  { name: 'Tricep Pushdown', muscleGroup: 'Arms', category: 'strength' as const },
  { name: 'Plank', muscleGroup: 'Core', category: 'core' as const },
  { name: 'Hanging Leg Raise', muscleGroup: 'Core', category: 'core' as const },
  { name: 'Running', muscleGroup: 'Cardio', category: 'cardio' as const },
  { name: 'Cycling', muscleGroup: 'Cardio', category: 'cardio' as const },
];

export function WorkoutTrackerScreen() {
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [showNewWorkout, setShowNewWorkout] = useState(false);
  const [workoutName, setWorkoutName] = useState('');
  const [exercises, setExercises] = useState<WorkoutExercise[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    loadWorkouts();
  }, []);

  const loadWorkouts = async () => {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      if (data) setSessions(JSON.parse(data));
    } catch (e) {
      console.error('Failed to load workouts:', e);
    }
  };

  const saveWorkouts = async (workouts: WorkoutSession[]) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(workouts));
      setSessions(workouts);
    } catch (e) {
      console.error('Failed to save workouts:', e);
    }
  };

  const daySessions = sessions.filter(s => s.date === selectedDate);
  const totalVolumeKg = daySessions.reduce((sum, s) => sum + s.totalVolumeKg, 0);
  const totalCalories = daySessions.reduce((sum, s) => sum + s.caloriesBurned, 0);
  const totalSets = daySessions.reduce((sum, s) => sum + s.exercises.reduce((es, e) => es + e.sets.filter(se => se.completed).length, 0), 0);

  const addExercise = () => {
    setExercises(prev => [...prev, {
      id: `ex-${Date.now()}`,
      name: '',
      muscleGroup: 'Chest',
      category: 'strength',
      sets: [{ id: `set-${Date.now()}`, reps: 10, weightKg: 0, completed: false }],
      completedAt: new Date().toISOString(),
    }]);
  };

  const updateExercise = (exIndex: number, field: string, value: any) => {
    setExercises(prev => prev.map((ex, i) => i === exIndex ? { ...ex, [field]: value } : ex));
  };

  const updateSet = (exIndex: number, setIndex: number, field: string, value: any) => {
    setExercises(prev => prev.map((ex, i) => {
      if (i !== exIndex) return ex;
      return {
        ...ex,
        sets: ex.sets.map((s, si) => si === setIndex ? { ...s, [field]: value } : s),
      };
    }));
  };

  const addSet = (exIndex: number) => {
    setExercises(prev => prev.map((ex, i) => {
      if (i !== exIndex) return ex;
      return {
        ...ex,
        sets: [...ex.sets, { id: `set-${Date.now()}`, reps: 10, weightKg: 0, completed: false }],
      };
    }));
  };

  const removeSet = (exIndex: number, setIndex: number) => {
    setExercises(prev => prev.map((ex, i) => {
      if (i !== exIndex) return ex;
      if (ex.sets.length <= 1) return ex;
      return {
        ...ex,
        sets: ex.sets.filter((_, si) => si !== setIndex),
      };
    }));
  };

  const removeExercise = (exIndex: number) => {
    setExercises(prev => prev.filter((_, i) => i !== exIndex));
  };

  const calculateVolume = (exercise: WorkoutExercise) => {
    return exercise.sets
      .filter(s => s.completed)
      .reduce((sum, s) => sum + s.reps * s.weightKg, 0);
  };

  const calculateCalories = (session: WorkoutSession) => {
    // Rough estimate: ~0.1 kcal per kg of volume per minute, plus base
    return Math.round(session.totalVolumeKg * 0.08 + session.durationMinutes * 5);
  };

  const saveWorkout = () => {
    if (!workoutName.trim()) {
      Alert.alert('Error', 'Enter workout name');
      return;
    }
    if (exercises.length === 0) {
      Alert.alert('Error', 'Add at least one exercise');
      return;
    }

    const totalVolumeKg = exercises.reduce((sum, ex) => sum + calculateVolume(ex), 0);
    const durationMinutes = Math.max(1, Math.round(totalVolumeKg / 500)); // rough estimate

    const session: WorkoutSession = {
      id: `workout-${Date.now()}`,
      date: selectedDate,
      name: workoutName.trim(),
      exercises: exercises.map(ex => ({
        ...ex,
        completedAt: new Date().toISOString(),
      })),
      totalVolumeKg,
      durationMinutes,
      caloriesBurned: calculateCalories({ totalVolumeKg, durationMinutes } as WorkoutSession),
      completedAt: new Date().toISOString(),
    };

    const newSessions = [...sessions, session];
    saveWorkouts(newSessions);
    setShowNewWorkout(false);
    setWorkoutName('');
    setExercises([]);
    setMessage(`Saved "${session.name}" — ${totalVolumeKg} kg volume, ${session.caloriesBurned} kcal`);
  };

  const deleteSession = (id: string) => {
    saveWorkouts(sessions.filter(s => s.id !== id));
    setMessage('Workout deleted');
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.dateText}>{formatDate(selectedDate)}</Text>
            <Text style={styles.title}>Workout Tracker</Text>
          </View>
        </View>

        {/* Summary Cards */}
        <View style={styles.summaryRow}>
          <SummaryCard label="Sessions" value={daySessions.length} color="#EF4444" />
          <SummaryCard label="Sets" value={totalSets} color="#FBBF24" />
          <SummaryCard label="Volume" value={`${totalVolumeKg} kg`} color="#34D399" />
          <SummaryCard label="Calories" value={`${totalCalories} kcal`} color="#A78BFA" />
        </View>

        {/* New Workout Form */}
        {showNewWorkout && (
          <View style={styles.formCard}>
            <View style={styles.formHeader}>
              <Text style={styles.formTitle}>New Workout</Text>
              <TouchableOpacity onPress={() => { setShowNewWorkout(false); setWorkoutName(''); setExercises([]); }} style={styles.closeBtn}>
                <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="#71717A" strokeWidth={2}>
                  <Line x1="18" y1="6" x2="6" y2="18" />
                  <Line x1="6" y1="6" x2="18" y2="18" />
                </Svg>
              </TouchableOpacity>
            </View>

            <InputField
              label="Workout Name"
              placeholder="e.g. Push Day, Leg Day, Full Body"
              value={workoutName}
              onChangeText={setWorkoutName}
            />

            {exercises.map((exercise, exIndex) => (
              <View key={exercise.id} style={styles.exerciseCard}>
                <View style={styles.exerciseHeader}>
                  <InputField
                    label="Exercise"
                    placeholder="Select or type exercise"
                    value={exercise.name}
                    onChangeText={(v) => updateExercise(exIndex, 'name', v)}
                    style={styles.exerciseNameInput}
                  />
                  <TouchableOpacity onPress={() => removeExercise(exIndex)} style={styles.removeBtn}>
                    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#71717A" strokeWidth={2}>
                      <Line x1="18" y1="6" x2="6" y2="18" />
                      <Line x1="6" y1="6" x2="18" y2="18" />
                    </Svg>
                  </TouchableOpacity>
                </View>

                {exercise.sets.map((set, setIndex) => (
                  <View key={set.id || setIndex} style={styles.setRow}>
                    <InputField
                      label="Reps"
                      placeholder="10"
                      value={String(set.reps)}
                      onChangeText={(v) => updateSet(exIndex, setIndex, 'reps', Number(v) || 0)}
                      keyboardType="numeric"
                      style={styles.smallInput}
                    />
                    <InputField
                      label="Weight (kg)"
                      placeholder="0"
                      value={String(set.weightKg)}
                      onChangeText={(v) => updateSet(exIndex, setIndex, 'weightKg', Number(v) || 0)}
                      keyboardType="numeric"
                      style={styles.smallInput}
                    />
                    <TouchableOpacity
                      style={[styles.setCompleteBtn, set.completed && styles.setCompleteBtnActive]}
                      onPress={() => updateSet(exIndex, setIndex, 'completed', !set.completed)}
                    >
                      <Text style={[styles.setCompleteText, set.completed && styles.setCompleteTextActive]}>
                        {set.completed ? '✓' : '○'}
                      </Text>
                    </TouchableOpacity>
                    {exercise.sets.length > 1 && (
                      <TouchableOpacity onPress={() => removeSet(exIndex, setIndex)} style={styles.removeBtn}>
                        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#71717A" strokeWidth={2}>
                          <Line x1="18" y1="6" x2="6" y2="18" />
                          <Line x1="6" y1="6" x2="18" y2="18" />
                        </Svg>
                      </TouchableOpacity>
                    )}
                  </View>
                ))}

                <TouchableOpacity onPress={() => addSet(exIndex)} style={styles.addSetBtn}>
                  <Text style={styles.addSetText}>+ Add Set</Text>
                </TouchableOpacity>

                <Text style={styles.exerciseVolume}>
                  Volume: {calculateVolume(exercise)} kg
                </Text>
              </View>
            ))}

            {exercises.length === 0 && (
              <View style={styles.emptyExercise}>
                <Text style={styles.emptyExerciseText}>No exercises added yet</Text>
                <TouchableOpacity onPress={addExercise} style={styles.addExerciseBtn}>
                  <Text style={styles.addExerciseText}>Add First Exercise</Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity onPress={addExercise} style={styles.addExerciseBtn}>
              <Text style={styles.addExerciseText}>+ Add Another Exercise</Text>
            </TouchableOpacity>

            <View style={styles.formActions}>
              <TouchableOpacity onPress={() => { setShowNewWorkout(false); setWorkoutName(''); setExercises([]); }} style={styles.cancelBtn}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={saveWorkout} style={styles.saveBtn}>
                <Text style={styles.saveText}>Save Workout</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {!showNewWorkout && daySessions.length === 0 && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>No workouts logged</Text>
            <TouchableOpacity onPress={() => { setShowNewWorkout(true); }} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>+ Log Workout</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Sessions List */}
        {daySessions.map(session => (
          <View key={session.id} style={styles.sessionCard}>
            <View style={styles.sessionHeader}>
              <View style={styles.sessionTitleRow}>
                <Text style={styles.sessionName}>{session.name}</Text>
                <Text style={styles.sessionTime}>
                  {session.durationMinutes} min · {session.caloriesBurned} kcal
                </Text>
              </View>
              <TouchableOpacity onPress={() => deleteSession(session.id)} style={styles.deleteBtn}>
                <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#71717A" strokeWidth={2}>
                  <Line x1="18" y1="6" x2="6" y2="18" />
                  <Line x1="6" y1="6" x2="18" y2="18" />
                </Svg>
              </TouchableOpacity>
            </View>

            <Text style={stats.sessionMeta}>
              {session.exercises.length} exercises · {session.totalVolumeKg} kg volume
            </Text>

            <View style={styles.exerciseList}>
              {session.exercises.map(ex => (
                <View key={ex.id} style={styles.sessionExerciseRow}>
                  <View style={styles.sessionExerciseInfo}>
                    <Text style={styles.sessionExerciseName}>{ex.name}</Text>
                    <Text style={styles.sessionExerciseSets}>
                      {ex.sets.filter(s => s.completed).length}/{ex.sets.length} sets · {calculateVolume(ex)} kg
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ))}

        {message && <View style={styles.toast}><Text style={styles.toastText}>{message}</Text></View>}
      </ScrollView>

      {!showNewWorkout && (
        <TouchableOpacity style={styles.fab} onPress={() => setShowNewWorkout(true)} activeOpacity={0.8}>
          <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.5}>
            <Line x1="12" y1="5" x2="12" y2="19" />
            <Line x1="5" y1="12" x2="19" y2="12" />
          </Svg>
        </TouchableOpacity>
      )}
    </SafeAreaView>
  );
}

function SummaryCard({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <View style={[styles.summaryCard, { borderColor: color }]}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={[styles.summaryValue, { color }]}>{value}</Text>
    </View>
  );
}

function InputField({ label, placeholder, value, onChangeText, keyboardType = 'default', style }: {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad';
  style?: any;
}) {
  return (
    <View style={[styles.inputGroup, style]}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        style={styles.textInput}
        placeholder={placeholder}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
      />
    </View>
  );
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#121216',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 100,
  },
  header: {
    marginBottom: 20,
  },
  dateText: {
    fontSize: 12,
    color: '#71717A',
    fontWeight: '600',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#fff',
    marginTop: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 20,
  },
  summaryCard: {
    flex: 1,
    minWidth: '42%',
    padding: 16,
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderRadius: 16,
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 10,
    color: '#71717A',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  summaryValue: {
    fontSize: 18,
    fontWeight: 'bold',
    fontFamily: 'monospace',
    marginTop: 4,
  },
  formCard: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
  },
  formHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  formTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  closeBtn: {
    padding: 4,
  },
  exerciseCard: {
    backgroundColor: '#121216',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  exerciseHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginBottom: 12,
  },
  exerciseNameInput: {
    flex: 1,
  },
  removeBtn: {
    padding: 8,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#27272A',
  },
  smallInput: {
    flex: 1,
    minWidth: 80,
  },
  setCompleteBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#27272A',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#121216',
  },
  setCompleteBtnActive: {
    backgroundColor: '#34D399',
    borderColor: '#34D399',
  },
  setCompleteText: {
    fontSize: 16,
    color: '#71717A',
  },
  setCompleteTextActive: {
    color: '#fff',
  },
  exerciseVolume: {
    fontSize: 12,
    color: '#FBBF24',
    fontWeight: '600',
    fontFamily: 'monospace',
    marginTop: 8,
  },
  addSetBtn: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  addSetText: {
    fontSize: 13,
    color: '#EF4444',
    fontWeight: '600',
  },
  emptyExercise: {
    alignItems: 'center',
    padding: 24,
  },
  emptyExerciseText: {
    color: '#71717A',
    marginBottom: 12,
  },
  addExerciseBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#EF4444',
    borderRadius: 12,
    backgroundColor: 'rgba(239,68,68,0.1)',
  },
  addExerciseText: {
    color: '#EF4444',
    fontWeight: '600',
  },
  formActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#27272A',
    alignItems: 'center',
    backgroundColor: '#121216',
  },
  cancelText: {
    color: '#E4E4E7',
    fontWeight: 'bold',
  },
  saveBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: '#EF4444',
    alignItems: 'center',
  },
  saveText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  emptyState: {
    alignItems: 'center',
    padding: 40,
  },
  emptyTitle: {
    fontSize: 16,
    color: '#71717A',
    marginBottom: 16,
  },
  primaryBtn: {
    backgroundColor: '#EF4444',
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 16,
  },
  primaryBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 15,
  },
  sessionCard: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
  },
  sessionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sessionTitleRow: {
    flex: 1,
  },
  sessionName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#fff',
  },
  sessionTime: {
    fontSize: 12,
    color: '#71717A',
    marginTop: 2,
  },
  deleteBtn: {
    padding: 8,
  },
  sessionMeta: {
    fontSize: 12,
    color: '#71717A',
    marginBottom: 12,
  },
  exerciseList: {
    gap: 8,
  },
  sessionExerciseRow: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#121216',
    borderRadius: 12,
  },
  sessionExerciseInfo: {
    flex: 1,
  },
  sessionExerciseName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#E4E4E7',
  },
  sessionExerciseSets: {
    fontSize: 11,
    color: '#71717A',
    fontFamily: 'monospace',
    marginTop: 2,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 11,
    color: '#71717A',
    marginBottom: 6,
    fontWeight: '600',
  },
  textInput: {
    backgroundColor: '#0A0A0B',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: '#fff',
  },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  toast: {
    position: 'absolute',
    bottom: 90,
    left: 16,
    right: 16,
    backgroundColor: '#14532D',
    borderWidth: 1,
    borderColor: '#22C55E',
    borderRadius: 16,
    padding: 16,
    zIndex: 100,
  },
  toastText: {
    color: '#86EFAC',
    fontSize: 13,
    textAlign: 'center',
  },
});

const stats = StyleSheet.create({
  sessionMeta: {
    fontSize: 12,
    color: '#71717A',
    marginBottom: 12,
  },
});