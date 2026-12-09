import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  Switch,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Path } from 'react-native-svg';

const STORAGE_KEY = 'afzyfit_user_profile';

interface UserProfile {
  name: string;
  age: number;
  gender: 'male' | 'female';
  heightCm: number;
  currentWeightKg: number;
  goalWeightKg: number;
  dailyStepGoal: number;
  activityLevel: 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
  weeklyWorkoutGoal: number;
  notificationsEnabled: boolean;
  units: 'metric' | 'imperial';
}

const DEFAULT_PROFILE: UserProfile = {
  name: 'User',
  age: 25,
  gender: 'male',
  heightCm: 175,
  currentWeightKg: 70,
  goalWeightKg: 65,
  dailyStepGoal: 10000,
  activityLevel: 'moderate',
  weeklyWorkoutGoal: 4,
  notificationsEnabled: true,
  units: 'metric',
};

const ACTIVITY_LEVELS = [
  { value: 'sedentary', label: 'Sedentary (little/no exercise)' },
  { value: 'light', label: 'Light (1-3 days/week)' },
  { value: 'moderate', label: 'Moderate (3-5 days/week)' },
  { value: 'active', label: 'Active (6-7 days/week)' },
  { value: 'very_active', label: 'Very Active (2x/day, intense)' },
];

function calculateBMR(profile: UserProfile): number {
  const { gender, currentWeightKg, heightCm, age } = profile;
  if (gender === 'male') {
    return Math.round(10 * currentWeightKg + 6.25 * heightCm - 5 * age + 5);
  } else {
    return Math.round(10 * currentWeightKg + 6.25 * heightCm - 5 * age - 161);
  }
}

function calculateTDEE(profile: UserProfile): number {
  const bmr = calculateBMR(profile);
  const multipliers = {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
    very_active: 1.9,
  };
  return Math.round(bmr * multipliers[profile.activityLevel]);
}

function calculateTargetCalories(profile: UserProfile): number {
  const tdee = calculateTDEE(profile);
  const weightDiff = profile.currentWeightKg - profile.goalWeightKg;
  // ~7700 kcal per kg of fat
  const weeklyDeficit = weightDiff > 0 ? 7700 / 4 : 0; // 0.25 kg/week
  return Math.max(1200, Math.round(tdee - weeklyDeficit));
}

export function ProfileScreen() {
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    loadProfile();
  }, []);

  const loadProfile = async () => {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      if (data) {
        setProfile({ ...DEFAULT_PROFILE, ...JSON.parse(data) });
      }
    } catch (e) {
      console.error('Failed to load profile:', e);
    }
  };

  const saveProfile = async (p: UserProfile) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(p));
      setProfile(p);
      setEditing(false);
      setMessage('Profile saved successfully');
      setTimeout(() => setMessage(null), 2000);
    } catch (e) {
      console.error('Failed to save profile:', e);
      Alert.alert('Error', 'Failed to save profile');
    }
  };

  const handleChange = (field: string, value: any) => {
    setProfile(prev => ({ ...prev, [field]: value }));
  };

  const bmr = calculateBMR(profile);
  const tdee = calculateTDEE(profile);
  const targetCalories = calculateTargetCalories(profile);
  const proteinTarget = Math.round(profile.currentWeightKg * 1.8); // 1.8g/kg
  const fatTarget = Math.round((targetCalories * 0.25) / 9);
  const carbTarget = Math.round((targetCalories - proteinTarget * 4 - fatTarget * 9) / 4);

  const weightDiff = profile.currentWeightKg - profile.goalWeightKg;
  const weightDiffText = weightDiff > 0 
    ? `Lose ${weightDiff.toFixed(1)} kg` 
    : weightDiff < 0 
      ? `Gain ${Math.abs(weightDiff).toFixed(1)} kg` 
      : 'Maintain weight';

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{profile.name.charAt(0).toUpperCase()}</Text>
          </View>
          <View style={styles.headerInfo}>
            <Text style={styles.name}>{editing ? '' : profile.name}</Text>
            <Text style={styles.subtitle}>{profile.age} yrs · {profile.gender} · {profile.heightCm} cm</Text>
          </View>
          <TouchableOpacity 
            style={styles.editBtn} 
            onPress={() => setEditing(!editing)}
            activeOpacity={0.8}
          >
            <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth={2}>
              <Path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
              <Path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </Svg>
          </TouchableOpacity>
        </View>

        {/* Editing Name Input */}
        {editing && (
          <View style={styles.editNameRow}>
            <TextInput
              style={styles.nameInput}
              value={profile.name}
              onChangeText={v => handleChange('name', v)}
              placeholder="Your name"
              autoCapitalize="words"
            />
          </View>
        )}

        {/* Weight Progress */}
        <View style={styles.weightCard}>
          <Text style={styles.cardTitle}>Weight Progress</Text>
          <View style={styles.weightRow}>
            <View style={styles.weightItem}>
              <Text style={styles.weightLabel}>Current</Text>
              <Text style={styles.weightValue}>{profile.currentWeightKg.toFixed(1)} kg</Text>
            </View>
            <View style={styles.weightDivider} />
            <View style={styles.weightItem}>
              <Text style={styles.weightLabel}>Goal</Text>
              <Text style={styles.weightValue}>{profile.goalWeightKg.toFixed(1)} kg</Text>
            </View>
            <View style={styles.weightDivider} />
            <View style={styles.weightItem}>
              <Text style={styles.weightLabel}>Target</Text>
              <Text style={[styles.weightValue, { color: weightDiff > 0 ? '#EF4444' : '#34D399' }]}>
                {weightDiff > 0 ? `-${weightDiff.toFixed(1)}` : weightDiff < 0 ? `+${Math.abs(weightDiff).toFixed(1)}` : '0.0'} kg
              </Text>
            </View>
          </View>
          <Text style={styles.weightGoalText}>{weightDiffText}</Text>
        </View>

        {/* Calorie Targets */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Daily Nutrition Targets</Text>
          <View style={styles.macroGrid}>
            <MacroCard label="Calories" value={`${targetCalories} kcal`} color="#EF4444" subtitle={`Maint: ${tdee} kcal`} />
            <MacroCard label="Protein" value={`${proteinTarget} g`} color="#FBBF24" subtitle={`${Math.round(proteinTarget/profile.currentWeightKg*10)/10}g/kg`} />
            <MacroCard label="Carbs" value={`${Math.max(0, carbTarget)} g`} color="#34D399" subtitle={`${Math.round(Math.max(0, carbTarget)/profile.currentWeightKg*10)/10}g/kg`} />
            <MacroCard label="Fat" value={`${fatTarget} g`} color="#A78BFA" subtitle={`${Math.round(fatTarget/profile.currentWeightKg*10)/10}g/kg`} />
          </View>
        </View>

        {/* Goals */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Activity Goals</Text>
          
          <SettingRow>
            <SettingLabel>
              <Text>Daily Steps</Text>
              <Text style={styles.settingValue}>{profile.dailyStepGoal.toLocaleString()}</Text>
            </SettingLabel>
            {editing && (
              <TextInput
                style={styles.numberInput}
                value={String(profile.dailyStepGoal)}
                onChangeText={v => handleChange('dailyStepGoal', Math.max(1000, Number(v) || 1000))}
                keyboardType="numeric"
              />
            )}
          </SettingRow>

          <SettingRow>
            <SettingLabel>
              <Text>Weekly Workouts</Text>
              <Text style={styles.settingValue}>{profile.weeklyWorkoutGoal} sessions</Text>
            </SettingLabel>
            {editing && (
              <TextInput
                style={styles.numberInput}
                value={String(profile.weeklyWorkoutGoal)}
                onChangeText={v => handleChange('weeklyWorkoutGoal', Math.max(1, Number(v) || 1))}
                keyboardType="numeric"
              />
            )}
          </SettingRow>

          <SettingRow>
            <SettingLabel>
              <Text>Activity Level</Text>
              <Text style={styles.settingValue}>
                {ACTIVITY_LEVELS.find(a => a.value === profile.activityLevel)?.label}
              </Text>
            </SettingLabel>
            {editing && (
              <Picker
                selectedValue={profile.activityLevel}
                onValueChange={(v: string) => handleChange('activityLevel', v as any)}
                style={styles.picker}
                mode="dropdown"
              >
                {ACTIVITY_LEVELS.map(a => (
                  <Picker.Item key={a.value} label={a.label} value={a.value} />
                ))}
              </Picker>
            )}
          </SettingRow>
        </View>

        {/* Body Metrics */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Body Metrics</Text>
          
          <SettingRow>
            <SettingLabel>
              <Text>Age</Text>
              <Text style={styles.settingValue}>{profile.age} years</Text>
            </SettingLabel>
            {editing && (
              <TextInput
                style={styles.numberInput}
                value={String(profile.age)}
                onChangeText={v => handleChange('age', Math.max(13, Math.min(100, Number(v) || 13)))}
                keyboardType="numeric"
              />
            )}
          </SettingRow>

          <SettingRow>
            <SettingLabel>
              <Text>Height</Text>
              <Text style={styles.settingValue}>{profile.heightCm} cm</Text>
            </SettingLabel>
            {editing && (
              <TextInput
                style={styles.numberInput}
                value={String(profile.heightCm)}
                onChangeText={v => handleChange('heightCm', Math.max(100, Math.min(250, Number(v) || 100)))}
                keyboardType="numeric"
              />
            )}
          </SettingRow>

          <SettingRow>
            <SettingLabel>
              <Text>Gender</Text>
              <Text style={styles.settingValue}>{profile.gender === 'male' ? 'Male' : 'Female'}</Text>
            </SettingLabel>
            {editing && (
              <Picker
                selectedValue={profile.gender}
                onValueChange={(v: string) => handleChange('gender', v as any)}
                style={styles.picker}
                mode="dropdown"
              >
                <Picker.Item label="Male" value="male" />
                <Picker.Item label="Female" value="female" />
              </Picker>
            )}
          </SettingRow>

          <SettingRow>
            <SettingLabel>
              <Text>Current Weight</Text>
              <Text style={styles.settingValue}>{profile.currentWeightKg.toFixed(1)} kg</Text>
            </SettingLabel>
            {editing && (
              <TextInput
                style={styles.numberInput}
                value={String(profile.currentWeightKg)}
                onChangeText={v => handleChange('currentWeightKg', Math.max(30, Math.min(300, Number(v) || 30)))}
                keyboardType="decimal-pad"
              />
            )}
          </SettingRow>

          <SettingRow>
            <SettingLabel>
              <Text>Goal Weight</Text>
              <Text style={styles.settingValue}>{profile.goalWeightKg.toFixed(1)} kg</Text>
            </SettingLabel>
            {editing && (
              <TextInput
                style={styles.numberInput}
                value={String(profile.goalWeightKg)}
                onChangeText={v => handleChange('goalWeightKg', Math.max(30, Math.min(300, Number(v) || 30)))}
                keyboardType="decimal-pad"
              />
            )}
          </SettingRow>

          {/* Calculated Metrics */}
          <View style={styles.calculatedMetrics}>
            <CalculatedMetric label="BMR" value={`${bmr} kcal`} desc="Basal Metabolic Rate" />
            <CalculatedMetric label="TDEE" value={`${tdee} kcal`} desc="Total Daily Energy Expenditure" />
            <CalculatedMetric label="BMI" value={calculateBMI(profile).toFixed(1)} desc="Body Mass Index" />
          </View>
        </View>

        {/* Preferences */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Preferences</Text>
          
          <ToggleSetting
            label="Push Notifications"
            desc="Receive workout reminders & daily summaries"
            value={profile.notificationsEnabled}
            onChange={v => handleChange('notificationsEnabled', v)}
            disabled={!editing}
          />
          
          <SettingRow>
            <SettingLabel>
              <Text>Units</Text>
              <Text style={styles.settingValue}>{profile.units === 'metric' ? 'Metric (kg, cm)' : 'Imperial (lbs, ft)'}</Text>
            </SettingLabel>
            {editing && (
              <Picker
                selectedValue={profile.units}
                onValueChange={(v: string) => handleChange('units', v as any)}
                style={styles.picker}
                mode="dropdown"
              >
                <Picker.Item label="Metric (kg, cm)" value="metric" />
                <Picker.Item label="Imperial (lbs, ft)" value="imperial" />
              </Picker>
            )}
          </SettingRow>
        </View>

        {/* Save Button */}
        {editing && (
          <TouchableOpacity style={styles.saveBtn} onPress={() => saveProfile(profile)} activeOpacity={0.8}>
            <Text style={styles.saveBtnText}>Save Profile</Text>
          </TouchableOpacity>
        )}

        {/* BMR Formula Info */}
        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>How your targets are calculated</Text>
          <Text style={styles.infoText}>
            • BMR: Mifflin-St Jeor equation (most accurate for healthy adults)
            • TDEE: BMR × Activity Level multiplier
            • Target: TDEE - deficit for weight loss (0.25 kg/week ≈ 7700 kcal/kg)
            • Protein: 1.8g per kg bodyweight (optimal for muscle retention)
            • Fat: 25% of target calories
            • Carbs: Remaining calories
          </Text>
        </View>

        {message && <View style={styles.toast}><Text style={styles.toastText}>{message}</Text></View>}
      </ScrollView>
    </SafeAreaView>
  );
}

function calculateBMI(profile: UserProfile): number {
  const heightM = profile.heightCm / 100;
  return profile.currentWeightKg / (heightM * heightM);
}

function MacroCard({ label, value, color, subtitle }: { label: string; value: string; color: string; subtitle: string }) {
  return (
    <View style={[styles.macroCard, { borderColor: color }]}>
      <Text style={styles.macroLabel}>{label}</Text>
      <Text style={[styles.macroValue, { color }]}>{value}</Text>
      <Text style={styles.macroSubtitle}>{subtitle}</Text>
    </View>
  );
}

function SettingRow({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.settingRow}>
      {children}
    </View>
  );
}

function SettingLabel({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.settingLabel}>
      {children}
    </View>
  );
}

function ToggleSetting({ label, desc, value, onChange, disabled }: { 
  label: string; 
  desc: string; 
  value: boolean; 
  onChange: (v: boolean) => void; 
  disabled?: boolean;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleInfo}>
        <Text style={styles.toggleLabel}>{label}</Text>
        <Text style={styles.toggleDesc}>{desc}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={disabled ? undefined : onChange}
        disabled={disabled}
        trackColor={{ false: '#27272A', true: '#EF4444' }}
        thumbColor={value ? '#fff' : '#71717A'}
      />
    </View>
  );
}

function CalculatedMetric({ label, value, desc }: { label: string; value: string; desc: string }) {
  return (
    <View style={styles.calculatedItem}>
      <Text style={styles.calculatedLabel}>{label}</Text>
      <Text style={styles.calculatedValue}>{value}</Text>
      <Text style={styles.calculatedDesc}>{desc}</Text>
    </View>
  );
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 24,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
  },
  headerInfo: {
    flex: 1,
  },
  name: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#fff',
  },
  subtitle: {
    fontSize: 12,
    color: '#71717A',
    marginTop: 2,
  },
  editBtn: {
    padding: 8,
    backgroundColor: 'rgba(239,68,68,0.1)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.3)',
  },
  editNameRow: {
    marginBottom: 16,
  },
  nameInput: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#EF4444',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
    textAlign: 'center',
  },
  weightCard: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
  },
  card: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 16,
  },
  weightRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  weightItem: {
    flex: 1,
    alignItems: 'center',
  },
  weightLabel: {
    fontSize: 11,
    color: '#71717A',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  weightValue: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#fff',
    fontFamily: 'monospace',
    marginTop: 4,
  },
  weightDivider: {
    width: 1,
    height: 40,
    backgroundColor: '#27272A',
  },
  weightGoalText: {
    textAlign: 'center',
    color: '#FBBF24',
    fontWeight: '600',
    marginTop: 12,
  },
  macroGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  macroCard: {
    flex: 1,
    minWidth: '45%',
    padding: 16,
    backgroundColor: '#121216',
    borderWidth: 1,
    borderRadius: 16,
    alignItems: 'center',
  },
  macroLabel: {
    fontSize: 10,
    color: '#71717A',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  macroValue: {
    fontSize: 20,
    fontWeight: 'bold',
    fontFamily: 'monospace',
    marginTop: 4,
  },
  macroSubtitle: {
    fontSize: 10,
    color: '#71717A',
    marginTop: 4,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#27272A',
  },
  settingLabel: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  settingValue: {
    fontSize: 14,
    color: '#71717A',
    fontFamily: 'monospace',
  },
  numberInput: {
    width: 100,
    backgroundColor: '#0A0A0B',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    color: '#fff',
    textAlign: 'center',
  },
  picker: {
    width: 180,
    height: 44,
    backgroundColor: '#0A0A0B',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 10,
    color: '#fff',
  },
  calculatedMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#27272A',
  },
  calculatedItem: {
    flex: 1,
    minWidth: '30%',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#121216',
    borderRadius: 12,
  },
  calculatedLabel: {
    fontSize: 10,
    color: '#71717A',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  calculatedValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#EF4444',
    fontFamily: 'monospace',
    marginTop: 4,
  },
  calculatedDesc: {
    fontSize: 9,
    color: '#71717A',
    textAlign: 'center',
    marginTop: 2,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#27272A',
  },
  toggleInfo: {
    flex: 1,
  },
  toggleLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: '#fff',
  },
  toggleDesc: {
    fontSize: 11,
    color: '#71717A',
    marginTop: 2,
  },
  saveBtn: {
    backgroundColor: '#EF4444',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 24,
  },
  saveBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  infoCard: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
  },
  infoTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 12,
  },
  infoText: {
    fontSize: 12,
    color: '#71717A',
    lineHeight: 20,
  },
  toast: {
    position: 'absolute',
    bottom: 20,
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