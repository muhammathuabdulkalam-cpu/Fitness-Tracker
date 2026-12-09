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
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Path } from 'react-native-svg';

const STORAGE_KEY = 'afzyfit_food_logs';

interface FoodEntry {
  id: string;
  date: string;
  meal: 'breakfast' | 'lunch' | 'evening_snack' | 'dinner';
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  timestamp: string;
}

const MEALS = [
  { id: 'breakfast', label: 'Breakfast', color: '#FBBF24' },
  { id: 'lunch', label: 'Lunch', color: '#EF4444' },
  { id: 'evening_snack', label: 'Snacks', color: '#A78BFA' },
  { id: 'dinner', label: 'Dinner', color: '#34D399' },
] as const;

export function FoodTrackerScreen() {
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedMeal, setSelectedMeal] = useState<'breakfast' | 'lunch' | 'evening_snack' | 'dinner'>('breakfast');
  const [foodLogs, setFoodLogs] = useState<Record<string, FoodEntry[]>>({});
  const [inputMode, setInputMode] = useState<'manual' | 'search'>('manual');
  const [searchQuery, setSearchQuery] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualCalories, setManualCalories] = useState('');
  const [manualProtein, setManualProtein] = useState('');
  const [manualCarbs, setManualCarbs] = useState('');
  const [manualFat, setManualFat] = useState('');
  const [manualFiber, setManualFiber] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    loadFoodLogs();
  }, []);

  const loadFoodLogs = async () => {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      if (data) setFoodLogs(JSON.parse(data));
    } catch (e) {
      console.error('Failed to load food logs:', e);
    }
  };

  const saveFoodLogs = async (logs: Record<string, FoodEntry[]>) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(logs));
      setFoodLogs(logs);
    } catch (e) {
      console.error('Failed to save food logs:', e);
    }
  };

  const dayLogs = foodLogs[selectedDate] || [];
  const mealLogs = dayLogs.filter(l => l.meal === selectedMeal);
  const mealCalories = mealLogs.reduce((sum, l) => sum + l.calories, 0);
  const dayCalories = dayLogs.reduce((sum, l) => sum + l.calories, 0);

  const handleAddFood = () => {
    const calories = Number(manualCalories);
    const protein = Number(manualProtein) || 0;
    const carbs = Number(manualCarbs) || 0;
    const fat = Number(manualFat) || 0;
    const fiber = Number(manualFiber) || 0;

    if (!manualName.trim()) {
      Alert.alert('Error', 'Enter food name');
      return;
    }
    if (!calories || calories < 0) {
      Alert.alert('Error', 'Enter valid calories');
      return;
    }

    const entry: FoodEntry = {
      id: `food-${Date.now()}`,
      date: selectedDate,
      meal: selectedMeal,
      name: manualName.trim(),
      calories,
      protein,
      carbs,
      fat,
      fiber,
      timestamp: new Date().toISOString(),
    };

    const newLogs = { ...foodLogs };
    newLogs[selectedDate] = [...(newLogs[selectedDate] || []), entry];
    saveFoodLogs(newLogs);

    setManualName('');
    setManualCalories('');
    setManualProtein('');
    setManualCarbs('');
    setManualFat('');
    setManualFiber('');
    setMessage(`Added ${entry.name} (${calories} kcal) to ${MEALS.find(m => m.id === selectedMeal)?.label}`);
  };

  const handleDelete = (id: string) => {
    const newLogs = { ...foodLogs };
    newLogs[selectedDate] = dayLogs.filter(l => l.id !== id);
    saveFoodLogs(newLogs);
    setMessage('Food entry deleted');
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.dateText}>{formatDate(selectedDate)}</Text>
            <Text style={styles.title}>Log Food</Text>
          </View>
          <Text style={styles.dayCalories}>{dayCalories.toLocaleString()} kcal</Text>
        </View>

        {/* Meal Tabs */}
        <View style={styles.mealTabs}>
          {MEALS.map(meal => (
            <TouchableOpacity
              key={meal.id}
              style={[
                styles.mealTab,
                selectedMeal === meal.id && { backgroundColor: meal.color, borderColor: meal.color }
              ]}
              onPress={() => setSelectedMeal(meal.id)}
            >
              <Text style={[
                styles.mealTabText,
                selectedMeal === meal.id && { color: '#121216' }
              ]}>
                {meal.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Meal Summary */}
        <View style={styles.mealSummary}>
          <Text style={styles.mealCalories}>{mealCalories} kcal</Text>
          <Text style={styles.mealLabel}>{MEALS.find(m => m.id === selectedMeal)?.label}</Text>
        </View>

        {/* Input Method Tabs */}
        <View style={styles.inputTabs}>
          <TouchableOpacity
            style={[styles.inputTab, inputMode === 'manual' && styles.inputTabActive]}
            onPress={() => setInputMode('manual')}
          >
            <Text style={[styles.inputTabText, inputMode === 'manual' && styles.inputTabTextActive]}>
              Manual Entry
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.inputTab, inputMode === 'search' && styles.inputTabActive]}
            onPress={() => setInputMode('search')}
          >
            <Text style={[styles.inputTabText, inputMode === 'search' && styles.inputTabTextActive]}>
              Search Foods
            </Text>
          </TouchableOpacity>
        </View>

        {/* Manual Entry Form */}
        {inputMode === 'manual' && (
          <View style={styles.formCard}>
            <Text style={styles.formTitle}>Add Custom Food</Text>
            
            <InputField
              label="Food Name"
              placeholder="e.g. Paneer Bhurji, Oats, Boiled Eggs"
              value={manualName}
              onChangeText={setManualName}
            />
            
            <View style={styles.macroGrid}>
              <InputField
                label="Calories (kcal)"
                placeholder="250"
                value={manualCalories}
                onChangeText={setManualCalories}
                keyboardType="numeric"
              />
              <InputField
                label="Protein (g)"
                placeholder="0"
                value={manualProtein}
                onChangeText={setManualProtein}
                keyboardType="numeric"
              />
              <InputField
                label="Carbs (g)"
                placeholder="0"
                value={manualCarbs}
                onChangeText={setManualCarbs}
                keyboardType="numeric"
              />
              <InputField
                label="Fat (g)"
                placeholder="0"
                value={manualFat}
                onChangeText={setManualFat}
                keyboardType="numeric"
              />
              <InputField
                label="Fiber (g)"
                placeholder="0"
                value={manualFiber}
                onChangeText={setManualFiber}
                keyboardType="numeric"
              />
            </View>

            <TouchableOpacity style={styles.addButton} onPress={handleAddFood} activeOpacity={0.8}>
              <Text style={styles.addButtonText}>Add to {MEALS.find(m => m.id === selectedMeal)?.label}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Search Mode */}
        {inputMode === 'search' && (
          <View style={styles.formCard}>
            <Text style={styles.formTitle}>Search Food Database</Text>
            <InputField
              label="Search"
              placeholder="Search dosa, poori, idli, chicken..."
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            <Text style={styles.searchHint}>Food database with 60+ Indian & global foods coming soon...</Text>
          </View>
        )}

        {/* Food List */}
        <View style={styles.listCard}>
          <Text style={styles.listTitle}>{MEALS.find(m => m.id === selectedMeal)?.label} · {mealLogs.length} items</Text>
          
          {mealLogs.length === 0 ? (
            <Text style={styles.emptyText}>No foods logged. Add your first entry above.</Text>
          ) : (
            mealLogs.map(entry => (
              <View key={entry.id} style={styles.foodRow}>
                <View style={styles.foodInfo}>
                  <Text style={styles.foodName}>{entry.name}</Text>
                  <Text style={styles.foodMacros}>
                    P {entry.protein}g · C {entry.carbs}g · F {entry.fat}g
                  </Text>
                </View>
                <View style={styles.foodActions}>
                  <Text style={styles.foodCalories}>{entry.calories} kcal</Text>
                  <TouchableOpacity onPress={() => handleDelete(entry.id)} style={styles.deleteBtn}>
                    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#71717A" strokeWidth={2}>
                      <Path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    </Svg>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>

        {message && <View style={styles.toast}><Text style={styles.toastText}>{message}</Text></View>}
      </ScrollView>
    </SafeAreaView>
  );
}

function InputField({ label, placeholder, value, onChangeText, keyboardType = 'default' }: {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad';
}) {
  return (
    <View style={styles.inputGroup}>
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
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
  dayCalories: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#EF4444',
    fontFamily: 'monospace',
  },
  mealTabs: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  mealTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#27272A',
    alignItems: 'center',
  },
  mealTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#E4E4E7',
  },
  mealSummary: {
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    marginBottom: 16,
  },
  mealCalories: {
    fontSize: 36,
    fontWeight: 'bold',
    color: '#fff',
    fontFamily: 'monospace',
  },
  mealLabel: {
    fontSize: 12,
    color: '#71717A',
    marginTop: 4,
  },
  inputTabs: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  inputTab: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    alignItems: 'center',
  },
  inputTabActive: {
    backgroundColor: '#EF4444',
    borderColor: '#EF4444',
  },
  inputTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#E4E4E7',
  },
  inputTabTextActive: {
    color: '#fff',
  },
  formCard: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
  },
  formTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 16,
  },
  macroGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 8,
  },
  inputGroup: {
    flex: 1,
    minWidth: '45%',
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
  addButton: {
    backgroundColor: '#EF4444',
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    minHeight: 50,
  },
  addButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: 'bold',
  },
  searchHint: {
    fontSize: 12,
    color: '#71717A',
    marginTop: 12,
    textAlign: 'center',
  },
  listCard: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 16,
  },
  listTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#E4E4E7',
    marginBottom: 12,
  },
  emptyText: {
    textAlign: 'center',
    color: '#71717A',
    paddingVertical: 24,
    fontSize: 13,
  },
  foodRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#27272A',
  },
  foodInfo: {
    flex: 1,
  },
  foodName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#fff',
  },
  foodMacros: {
    fontSize: 11,
    color: '#71717A',
    marginTop: 2,
    fontFamily: 'monospace',
  },
  foodActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  foodCalories: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#EF4444',
    fontFamily: 'monospace',
  },
  deleteBtn: {
    padding: 4,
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