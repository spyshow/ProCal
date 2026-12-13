import i18n from 'i18next';
import enTranslations from './locales/en.json';

export const defaultNS = 'common';
export const resources = {
  en: {
    common: enTranslations,
  },
} as const;

export type SupportedLanguage = 'en' | 'ar' | 'de' | 'it';

const localeLoaders: Record<Exclude<SupportedLanguage, 'en'>, () => Promise<{ default: Record<string, unknown> }>> = {
  ar: () => import('./locales/ar.json'),
  de: () => import('./locales/de.json'),
  it: () => import('./locales/it.json'),
};

const inflightLocaleLoads = new Map<SupportedLanguage, Promise<void>>();

export async function loadLocale(lang: SupportedLanguage): Promise<void> {
  if (lang === 'en' || i18n.hasResourceBundle(lang, defaultNS)) {
    return;
  }

  const existing = inflightLocaleLoads.get(lang);
  if (existing) {
    return existing;
  }

  const loader = localeLoaders[lang];
  if (!loader) {
    return;
  }

  const promise = loader()
    .then((mod) => {
      i18n.addResourceBundle(lang, defaultNS, mod.default, true, true);
    })
    .finally(() => {
      inflightLocaleLoads.delete(lang);
    });

  inflightLocaleLoads.set(lang, promise);
  return promise;
}

export const LANGUAGE_STORAGE_KEY = 'procal_lang';

export function getInitialLanguage(): SupportedLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY) as SupportedLanguage | null;
    if (stored === 'ar' || stored === 'en' || stored === 'de' || stored === 'it') {
      return stored;
    }
    const browserLang = navigator.language?.toLowerCase() || '';
    if (browserLang.startsWith('ar')) {
      return 'ar';
    }
    if (browserLang.startsWith('de')) {
      return 'de';
    }
    if (browserLang.startsWith('it')) {
      return 'it';
    }
  } catch {
    // fallback
  }
  return 'en';
}

if (!i18n.isInitialized) {
  i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources,
    defaultNS,
    interpolation: {
      escapeValue: false,
    },
  });
}

export default i18n;
