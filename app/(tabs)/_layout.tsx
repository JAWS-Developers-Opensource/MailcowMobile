import { Tabs } from 'expo-router';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../components/ui';
import { Fonts } from '../../constants/Colors';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useI18n, type Key } from '../../i18n';

const TABS: { name: string; title: Key; icon: IconName }[] = [
  { name: 'index', title: 'mail', icon: 'mail' },
  { name: 'calendar', title: 'calendar', icon: 'calendar' },
  { name: 'tasks', title: 'tasks', icon: 'check-square' },
  { name: 'contacts', title: 'contacts', icon: 'users' },
  { name: 'settings', title: 'settings', icon: 'settings' },
];

export default function TabLayout() {
  const colors = useThemeColors();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.railText,
        tabBarStyle: { backgroundColor: colors.rail, borderTopWidth: 0, elevation: 0, height: 62 + insets.bottom, paddingTop: 5 },
        tabBarLabelStyle: { fontFamily: Fonts.medium, fontSize: 11 },
      }}
    >
      {TABS.map(({ name, title, icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: t(title),
            tabBarIcon: ({ focused }) => (
              <View style={[styles.icon, focused && { backgroundColor: colors.accent }]}>
                <Icon name={icon} size={19} color={focused ? colors.onAccent : colors.railText} />
              </View>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  icon: { width: 48, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
