'use client';

import React, { createContext, useContext, useEffect, useState, useTransition, useCallback, useRef } from 'react';
import i18n, { SupportedLanguage, LANGUAGE_STORAGE_KEY, getInitialLanguage, loadLocale } from './config';

interface I18nContextType {
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  isRtl: boolean;
  t: (key: string, fallback?: string, options?: Record<string, unknown>) => string;
}

const I18nContext = createContext<I18nContextType>({
  language: 'en',
  setLanguage: () => {},
  isRtl: false,
  t: (key: string, fallback?: string) => fallback || key,
});

function applyDomLanguage(lang: SupportedLanguage) {
  if (typeof document === 'undefined') return;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.lang = lang;
  if (lang === 'ar') {
    document.body.classList.add('rtl-arabic');
  } else {
    document.body.classList.remove('rtl-arabic');
  }
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<SupportedLanguage>('en');
  const [bundleVersion, setBundleVersion] = useState(0);
  const latestLanguageRef = useRef<SupportedLanguage>('en');
  const [, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    const initial = getInitialLanguage();
    latestLanguageRef.current = initial;

    void (async () => {
      if (initial !== 'en') {
        await loadLocale(initial);
      }
      if (cancelled || latestLanguageRef.current !== initial) return;
      await i18n.changeLanguage(initial);
      if (cancelled || latestLanguageRef.current !== initial) return;
      setLanguageState(initial);
      setBundleVersion((v) => v + 1);
      applyDomLanguage(initial);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const setLanguage = useCallback((newLang: SupportedLanguage) => {
    latestLanguageRef.current = newLang;
    void (async () => {
      if (newLang !== 'en') {
        await loadLocale(newLang);
      }
      if (latestLanguageRef.current !== newLang) return;
      await i18n.changeLanguage(newLang);
      if (latestLanguageRef.current !== newLang) return;

      startTransition(() => {
        setLanguageState(newLang);
        setBundleVersion((v) => v + 1);
        if (typeof window !== 'undefined') {
          localStorage.setItem(LANGUAGE_STORAGE_KEY, newLang);
          document.cookie = `NEXT_LOCALE=${newLang}; path=/; max-age=31536000; SameSite=Lax`;
          applyDomLanguage(newLang);
        }
      });
    })();
  }, []);

  const isRtl = language === 'ar';

  const t = useCallback(
    (key: string, fallback?: string, options?: Record<string, unknown>) => {
      const opts = bundleVersion >= 0 ? { ...options, lng: language } : { ...options, lng: language };
      if (i18n.exists(key, opts)) {
        return String(i18n.t(key, opts));
      }
      return fallback !== undefined ? fallback : String(i18n.t(key, { ...opts, defaultValue: key }));
    },
    [language, bundleVersion]
  );

  return (
    <I18nContext.Provider
      value={{
        language,
        setLanguage,
        isRtl,
        t,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}

export function useTranslation() {
  const { language, isRtl, setLanguage, t } = useI18n();

  return {
    t,
    i18n,
    language,
    isRtl,
    setLanguage,
  };
}

