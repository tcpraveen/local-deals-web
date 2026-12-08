'use client';

import { useCallback, useSyncExternalStore } from 'react';

export type StorefrontLanguage = 'en' | 'ta';

const LANGUAGE_STORAGE_KEY = 'ldh_lang';
const LANGUAGE_CHANGE_EVENT = 'ldh-language-change';

function getLanguageSnapshot(): StorefrontLanguage {
  try {
    return localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'ta' ? 'ta' : 'en';
  } catch (error) {
    console.error('Unable to read the storefront language setting:', error);
    return 'en';
  }
}

function subscribeToLanguageChanges(onChange: () => void): () => void {
  window.addEventListener('storage', onChange);
  window.addEventListener(LANGUAGE_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(LANGUAGE_CHANGE_EVENT, onChange);
  };
}

export function useStoredLanguage(): [StorefrontLanguage, (language: StorefrontLanguage) => void] {
  const language = useSyncExternalStore(
    subscribeToLanguageChanges,
    getLanguageSnapshot,
    (): StorefrontLanguage => 'en'
  );
  const setLanguage = useCallback((nextLanguage: StorefrontLanguage) => {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage);
    } catch (error) {
      console.error('Unable to save the storefront language setting:', error);
    }
    window.dispatchEvent(new Event(LANGUAGE_CHANGE_EVENT));
  }, []);

  return [language, setLanguage];
}
