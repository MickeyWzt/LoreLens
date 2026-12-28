import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { AppTheme, AppFontSize, AppLanguage, AppAccentColor } from '../types';
import { appLanguageSchema } from '../domain/model';
import { normalizePaletteId } from '../utils/palettes';

export const SETTINGS_KEY = 'lorelens_settings_v2';
const LEGACY_SETTINGS_KEY = 'context_lens_settings_zustand';

export function migrateSettingsState(persistedState: unknown): Record<string, unknown> {
  const old = (persistedState || {}) as Record<string, unknown>;
  const { highResAudio: _legacyAudio, ...rest } = old;
  return {
    ...rest,
    readAloudEnabled: Boolean(old.readAloudEnabled ?? old.highResAudio ?? false),
    locationEnabled: old.locationEnabled !== false,
    accentColor: normalizePaletteId(old.accentColor),
  };
}

const settingsStorage = () => {
  if (typeof localStorage === 'undefined') {
    return {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    };
  }
  return {
    getItem: (name: string) => {
      const current = localStorage.getItem(name);
      if (current) return current;
      const legacy = localStorage.getItem(LEGACY_SETTINGS_KEY);
      if (legacy) {
        localStorage.setItem(name, legacy);
        localStorage.removeItem(LEGACY_SETTINGS_KEY);
      }
      return legacy;
    },
    setItem: (name: string, value: string) => localStorage.setItem(name, value),
    removeItem: (name: string) => localStorage.removeItem(name),
  };
};

interface SettingsState {
  cover?: 'original' | 'hall' | 'pagoda';
  setCover: (cover: NonNullable<SettingsState['cover']>) => void;
  saveToGallery: boolean;
  readAloudEnabled: boolean;
  voices: Partial<Record<AppLanguage, string>>;
  speechRate: number;
  setVoice: (language: AppLanguage, voice: string) => void;
  setSpeechRate: (rate: number) => void;
  theme: AppTheme;
  fontSize: AppFontSize;
  language: AppLanguage;
  accentColor: AppAccentColor;
  reduceMotion: boolean;
  locationEnabled: boolean;
  
  setSaveToGallery: (val: boolean) => void;
  setReadAloudEnabled: (val: boolean) => void;
  setTheme: (theme: AppTheme) => void;
  setFontSize: (size: AppFontSize) => void;
  setLanguage: (lang: AppLanguage) => void;
  setAccentColor: (color: AppAccentColor) => void;
  setReduceMotion: (reduce: boolean) => void;
  setLocationEnabled: (enabled: boolean) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      setCover: cover => set({ cover }),
      saveToGallery: false,
      readAloudEnabled: true,
      voices: {},
      speechRate: 1,
      setVoice: (lang, voice) => set(state => ({ voices: { ...state.voices, [lang]: voice } })),
      setSpeechRate: (speechRate) => set({ speechRate }),
      theme: 'dark',
      fontSize: 'medium',
      language: appLanguageSchema.safeParse(globalThis.navigator?.language?.split('-')[0]).data || 'en',
      accentColor: 'archive',
      reduceMotion: false,
      locationEnabled: true,
      
      setSaveToGallery: (saveToGallery) => set({ saveToGallery }),
      setReadAloudEnabled: (readAloudEnabled) => set({ readAloudEnabled }),
      setTheme: (theme) => set({ theme }),
      setFontSize: (fontSize) => set({ fontSize }),
      setLanguage: (language) => set({ language }),
      setAccentColor: (accentColor) => set({ accentColor }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      setLocationEnabled: (locationEnabled) => set({ locationEnabled }),
    }),
    {
      name: SETTINGS_KEY,
      version: 3,
      storage: createJSONStorage(settingsStorage),
      migrate: (persistedState: unknown) => {
        return migrateSettingsState(persistedState) as unknown as SettingsState;
      },
    }
  )
);
