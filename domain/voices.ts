import type { AppLanguage } from './model';

export const locales: Record<AppLanguage, string> = {
  en: 'en-US', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', es: 'es-ES', fr: 'fr-FR',
  de: 'de-DE', it: 'it-IT', pt: 'pt-BR', ru: 'ru-RU', ar: 'ar-SA',
};

const mimo: Partial<Record<AppLanguage, string[]>> = {
  zh: ['茉莉', '白桦', '冰糖', '苏打'], en: ['Mia', 'Dean', 'Chloe', 'Milo'],
};
const azure: Record<AppLanguage, string[]> = {
  en: ['Jenny', 'Guy'], zh: ['Xiaoxiao', 'Yunxi'], ja: ['Nanami', 'Keita'],
  ko: ['SunHi', 'InJoon'], es: ['Elvira', 'Alvaro'], fr: ['Denise', 'Henri'],
  de: ['Katja', 'Conrad'], it: ['Elsa', 'Diego'], pt: ['Francisca', 'Antonio'],
  ru: ['Svetlana', 'Dmitry'], ar: ['Zariyah', 'Hamed'],
};
export interface VoiceProviders { mimo?: boolean; azure?: boolean }

export function cloudVoices(language: AppLanguage, enabled: VoiceProviders) {
  return [
    ...(enabled.mimo ? (mimo[language] || []).map(name => ({ provider: 'mimo', name, id: 'mimo:' + name })) : []),
    ...(enabled.azure ? azure[language].map(name => ({ provider: 'azure', name, id: 'azure:' + name })) : []),
  ];
}
