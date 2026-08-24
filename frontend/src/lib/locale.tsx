import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import i18n, { detectLocale, LOCALE_STORAGE_KEY, type AppLocale } from "@/lib/i18n";

interface LocaleContextValue { locale: AppLocale; setLocale: (locale: AppLocale) => void; }
const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>(detectLocale);
  const setLocale = (next: AppLocale) => setLocaleState(next);
  useEffect(() => { void i18n.changeLanguage(locale); localStorage.setItem(LOCALE_STORAGE_KEY, locale); document.documentElement.lang = locale; }, [locale]);
  return <LocaleContext.Provider value={{ locale, setLocale }}>{children}</LocaleContext.Provider>;
}

export function useLocale() { const context = useContext(LocaleContext); if (!context) throw new Error("useLocale must be used within LocaleProvider"); return context; }
export function formatNumber(value: number, locale: AppLocale) { return new Intl.NumberFormat(locale).format(value); }
