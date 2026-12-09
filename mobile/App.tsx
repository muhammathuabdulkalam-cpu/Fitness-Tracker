import 'react-native-gesture-handler';
import React from 'react';
import { StyleSheet, View, StatusBar } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import { useColorScheme } from 'react-native';
import Svg, { Circle, Path, Rect, Line, Text as SvgText, G } from 'react-native-svg';

// Screens
import { StepTrackerScreen } from './src/screens/StepTrackerScreen';
import { FoodTrackerScreen } from './src/screens/FoodTrackerScreen';
import { WorkoutTrackerScreen } from './src/screens/WorkoutTrackerScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';

const Tab = createBottomTabNavigator();
const Stack = createStackNavigator();

function HomeStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: '#121216' },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: 'bold' },
      }}
    >
      <Stack.Screen name="Steps" component={StepTrackerScreen} options={{ title: 'Steps' }} />
    </Stack.Navigator>
  );
}

function FoodStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: '#121216' },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: 'bold' },
      }}
    >
      <Stack.Screen name="Food" component={FoodTrackerScreen} options={{ title: 'Food' }} />
    </Stack.Navigator>
  );
}

function WorkoutStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: '#121216' },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: 'bold' },
      }}
    >
      <Stack.Screen name="Workout" component={WorkoutTrackerScreen} options={{ title: 'Workout' }} />
    </Stack.Navigator>
  );
}

function ProfileStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: '#121216' },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: 'bold' },
      }}
    >
      <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profile' }} />
    </Stack.Navigator>
  );
}

export default function App() {
  const colorScheme = useColorScheme();

  return (
    <>
      <StatusBar barStyle="light-content" />
      <NavigationContainer>
        <View style={[styles.container, { backgroundColor: '#121216' }]}>
          <Tab.Navigator
          screenOptions={{
            tabBarActiveTintColor: '#EF4444',
            tabBarInactiveTintColor: '#71717A',
            tabBarStyle: {
              backgroundColor: '#121216',
              borderTopWidth: 1,
              borderTopColor: '#27272A',
              height: 60,
            },
            tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
          }}
        >
          <Tab.Screen
            name="Steps"
            component={HomeStack}
            options={{
              tabBarIcon: ({ focused }) => (
                <TabIcon name="activity" focused={focused} />
              ),
            }}
          />
          <Tab.Screen
            name="Food"
            component={FoodStack}
            options={{
              tabBarIcon: ({ focused }) => (
                <TabIcon name="utensils" focused={focused} />
              ),
            }}
          />
          <Tab.Screen
            name="Workout"
            component={WorkoutStack}
            options={{
              tabBarIcon: ({ focused }) => (
                <TabIcon name="dumbbell" focused={focused} />
              ),
            }}
          />
          <Tab.Screen
            name="Profile"
            component={ProfileStack}
            options={{
              tabBarIcon: ({ focused }) => (
                <TabIcon name="user" focused={focused} />
              ),
            }}
          />
        </Tab.Navigator>
      </View>
    </NavigationContainer>
  </>
  );
}

function TabIcon({ name, focused }: { name: string; focused: boolean }) {
  const size = focused ? 26 : 24;
  const color = focused ? '#EF4444' : '#71717A';
  
  // Simple icon components
  const icons: Record<string, React.ReactElement> = {
    activity: (
      <View style={{ width: size, height: size }}>
        <SvgIcon name="activity" size={size} color={color} />
      </View>
    ),
    utensils: (
      <View style={{ width: size, height: size }}>
        <SvgIcon name="utensils" size={size} color={color} />
      </View>
    ),
    dumbbell: (
      <View style={{ width: size, height: size }}>
        <SvgIcon name="dumbbell" size={size} color={color} />
      </View>
    ),
    user: (
      <View style={{ width: size, height: size }}>
        <SvgIcon name="user" size={size} color={color} />
      </View>
    ),
  };
  
  return icons[name] || null;
}

function SvgIcon({ name, size, color }: { name: string; size: number; color: string }) {
  const icons: Record<string, React.ReactElement> = {
    activity: (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M22 12h-4l-3 9L9 3l-3 9H2" />
      </Svg>
    ),
    utensils: (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
        <Path d="M7 2v20" />
        <Path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
      </Svg>
    ),
    dumbbell: (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Rect x="5" y="8" width="14" height="8" rx="4" />
        <Rect x="5" y="1" width="2" height="7" />
        <Rect x="17" y="1" width="2" height="7" />
        <Rect x="5" y="16" width="2" height="7" />
        <Rect x="17" y="16" width="2" height="7" />
      </Svg>
    ),
    user: (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
        <Circle cx="12" cy="7" r="4" />
      </Svg>
    ),
  };
  
  return icons[name] || (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
      <Circle cx="12" cy="12" r="10" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});