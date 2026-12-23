"use client";

import * as React from "react";
import { Toaster } from "sonner";
import { themeColors, themeKey, themePreference, themeQuery, type ResolvedTheme, type ThemePreference } from "@/lib/theme";

interface ThemeState {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setTheme: (value: ThemePreference) => void;
}

const ThemeContext = React.createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const preference = React.useRef<ThemePreference>("system");
  const [theme, setPreference] = React.useState<ThemePreference>("system");
  const [resolvedTheme, setResolved] = React.useState<ResolvedTheme>("light");

  const apply = React.useCallback((value: ThemePreference) => {
    const mode = value === "system" ? (window.matchMedia(themeQuery).matches ? "dark" : "light") : value;
    preference.current = value;
    document.documentElement.dataset.theme = mode;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColors[mode]);
    setPreference(value);
    setResolved(mode);
  }, []);

  React.useLayoutEffect(() => {
    let stored: string | null = null;
    try { stored = window.localStorage.getItem(themeKey); } catch { /* Storage can be disabled. */ }
    apply(themePreference(stored));
    const media = window.matchMedia(themeQuery);
    const onSystemChange = () => { if (preference.current === "system") apply("system"); };
    const onStorage = (event: StorageEvent) => {
      if (event.key === themeKey || event.key === null) apply(themePreference(event.newValue));
    };
    media.addEventListener("change", onSystemChange);
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", onSystemChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [apply]);

  const setTheme = React.useCallback((value: ThemePreference) => {
    try { window.localStorage.setItem(themeKey, value); } catch { /* Keep the choice for this session. */ }
    apply(value);
  }, [apply]);

  return <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
    {children}
  </ThemeContext.Provider>;
}

export function useTheme() {
  const context = React.useContext(ThemeContext);
  if (!context) throw new Error("useTheme requires ThemeProvider");
  return context;
}

export function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return <Toaster position="bottom-right" theme={resolvedTheme} toastOptions={{
    style: { background: "var(--color-surface)", color: "var(--color-ink)", border: "1px solid var(--color-rule-strong)", borderRadius: "12px" },
  }} />;
}
