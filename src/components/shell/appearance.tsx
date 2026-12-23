"use client";

import { useId } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { cn } from "@/lib/utils";

const choices = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const Icon = isDark ? Sun : Moon;
  const label = isDark ? "Switch to light mode" : "Switch to dark mode";
  return <button type="button" onClick={() => setTheme(isDark ? "light" : "dark")} aria-label={label} title={label}
    className={cn("inline-flex min-h-11 shrink-0 items-center gap-3 rounded-xl text-sm font-medium text-ink-2 transition-colors hover:bg-sunken hover:text-ink", compact ? "size-11 justify-center border border-rule bg-surface" : "w-full px-3")}>
    <Icon aria-hidden className="size-[18px]" />
    {!compact && <span>{isDark ? "Light mode" : "Dark mode"}</span>}
  </button>;
}

export function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  const group = useId();
  return <section id="appearance" aria-labelledby={group + "-title"} className="panel min-w-0 scroll-mt-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
      <div>
        <h2 id={group + "-title"} className="panel-title">Appearance</h2>
        <p id={group + "-help"} className="hint mt-1">System follows your device’s light or dark setting.</p>
      </div>
      <fieldset className="grid w-full min-w-0 grid-cols-3 gap-1 rounded-[14px] border border-rule bg-paper p-1 sm:w-auto"
        aria-labelledby={group + "-title"} aria-describedby={group + "-help"}>
        {choices.map(({ value, label, icon: Icon }) => <label key={value} className="relative cursor-pointer">
          <input className="peer sr-only" type="radio" name={group} value={value} checked={theme === value} onChange={() => setTheme(value)} />
          <span className="flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] border border-transparent px-1.5 text-sm font-medium text-ink-2 transition-colors peer-checked:border-brand/35 peer-checked:bg-brand-soft peer-checked:text-brand peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-brand sm:min-w-24 sm:px-3">
            <Icon aria-hidden className="size-4" />{label}{theme === value && <Check aria-hidden className="hidden size-3.5 sm:block" />}
          </span>
        </label>)}
      </fieldset>
    </div>
  </section>;
}
