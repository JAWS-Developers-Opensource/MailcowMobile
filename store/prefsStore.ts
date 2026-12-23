import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type ThemePreference = 'system' | 'light' | 'dark';
export type LanguagePreference = 'system' | 'en' | 'it' | 'de';

interface Preferences {
  theme: ThemePreference;
  language: LanguagePreference;
  signature: string;
  calendarReminders: boolean;
  /** Lead time for events without their own alarm. */
  leadMinutes: number;
}

interface PrefsState extends Preferences {
  update: (changes: Partial<Preferences>) => void;
}

function applyTheme(theme: ThemePreference) {
  Appearance.setColorScheme?.(theme === 'system' ? 'unspecified' : theme);
}

export const usePrefsStore = create<PrefsState>()(
  persist(
    (set) => ({
      theme: 'system',
      language: 'system',
      signature: '',
      calendarReminders: false,
      leadMinutes: 15,
      update: (changes) => {
        set(changes);
        if (changes.theme) applyTheme(changes.theme);
      },
    }),
    {
      name: 'mailcow-preferences',
      storage: createJSONStorage(() => AsyncStorage),
      onRehydrateStorage: () => (state) => {
        if (state && state.theme !== 'system') applyTheme(state.theme);
      },
    },
  ),
);
