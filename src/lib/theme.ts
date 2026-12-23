export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = Exclude<ThemePreference, "system">;

export const themeKey = "ledgerkit-theme";
export const themeQuery = "(prefers-color-scheme: dark)";
export const themeColors = { light: "#eef3f6", dark: "#0a111c" } as const;

export function themePreference(value: string | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

// Run before the first paint, including on signed-out pages and standalone launches.
export const themeBootstrap = `(function(){
  var stored;
  try { stored = localStorage.getItem("${themeKey}"); } catch (_) {}
  var dark = stored === "dark" || (stored !== "light" && window.matchMedia && window.matchMedia("${themeQuery}").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  var chrome = document.querySelector('meta[name="theme-color"]');
  if (chrome) chrome.content = dark ? "${themeColors.dark}" : "${themeColors.light}";
})();`;
