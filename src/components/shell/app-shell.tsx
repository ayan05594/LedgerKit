"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  Calculator,
  CreditCard,
  Landmark,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ReceiptText,
  Settings,
  Luggage,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet } from "@/components/ui/primitives";
import { ThemeToggle } from "@/components/shell/appearance";
import { ExpenseSheet } from "@/components/expenses/expense-sheet";
import { TripQuickAdd } from "@/components/trips/quick-add";
import { useSessionProfile, useTrip } from "@/lib/client-api";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/expenses", label: "Expenses", icon: ReceiptText },
  { href: "/cards", label: "Cards & rewards", icon: CreditCard },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/people", label: "People", icon: Users },
  { href: "/pending", label: "Money owed", icon: ArrowLeftRight },
  { href: "/trips", label: "Trips", icon: Luggage },
];

const TOOLS = [
  { href: "/cards/calculator", label: "Reward calculator", icon: Calculator },
  { href: "/settings", label: "Settings", icon: Settings },
];
type Destination = typeof NAV[number];

const PHONE_TABS = NAV.filter(item => ["/", "/expenses", "/trips"].includes(item.href));
const MORE_LINKS = [...NAV.filter(item => !PHONE_TABS.includes(item)), ...TOOLS];
const ALL_LINKS = [...NAV, ...TOOLS].sort((a, b) => b.href.length - a.href.length);

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const tripId = /^\/trips\/([\da-f-]{36})\/?$/i.exec(pathname)?.[1] ?? "";
  const currentTrip = useTrip(tripId);
  const insideTrip = !!tripId && !currentTrip.data?.trip.archivedAt && !currentTrip.error;
  const expenseLabel = insideTrip ? "Add trip expense" : "Add expense";
  const isBarePage =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/trips/join" ||
    pathname.startsWith("/onboarding/");
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [addOpen, setAddOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [railCollapsed, setRailCollapsed] = React.useState(false);
  const { data: profile } = useSessionProfile(!isBarePage);

  React.useEffect(() => {
    try {
      setRailCollapsed(window.localStorage.getItem("ledgerkit-rail-collapsed") === "true");
    } catch { /* The rail still works when storage is disabled. */ }
  }, []);

  React.useEffect(() => setMoreOpen(false), [pathname]);

  React.useEffect(() => {
    if (isBarePage) return;
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (typing || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('[role="dialog"]')) return;
      if (event.key === "n") {
        event.preventDefault();
        setAddOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isBarePage]);

  async function signOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/login");
    }
  }

  function toggleRail() {
    const next = !railCollapsed;
    setRailCollapsed(next);
    try {
      window.localStorage.setItem("ledgerkit-rail-collapsed", String(next));
    } catch { /* Keep the layout for this session. */ }
  }

  if (isBarePage) {
    return <>{children}</>;
  }
  const activeHref = ALL_LINKS.find(item => pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/")))?.href;
  const activeMoreLink = MORE_LINKS.some(item => item.href === activeHref);

  return (
    <div className="min-h-dvh lg:flex">
      <aside aria-label="Sidebar" className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-rule bg-surface lg:flex motion-safe:transition-[width] motion-safe:duration-200",
        railCollapsed ? "w-[76px] px-3" : "w-[244px] px-4")}
        style={{backgroundImage: "linear-gradient(160deg, color-mix(in srgb, var(--color-brand) 6%, transparent), transparent 32%)"}}>
        <div className={cn("flex min-h-20 items-center gap-2", railCollapsed ? "justify-center" : "justify-between")}>
          <Brand compact={railCollapsed} />
          {!railCollapsed && <button type="button" aria-label="Collapse sidebar" title="Collapse sidebar" onClick={toggleRail}
            className="flex size-10 items-center justify-center rounded-xl text-ink-3 hover:bg-sunken hover:text-ink"><PanelLeftClose className="size-[17px]" /></button>}
        </div>
        {railCollapsed && <button type="button" aria-label="Expand sidebar" title="Expand sidebar" onClick={toggleRail}
          className="mb-2 flex min-h-9 items-center justify-center rounded-xl text-ink-2 hover:bg-sunken"><PanelLeftOpen className="size-[17px]" /></button>}
        <button type="button" onClick={() => setAddOpen(true)} title={expenseLabel} aria-label={expenseLabel}
          className={cn("mb-5 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-brand/30 bg-brand text-sm font-semibold text-on-brand shadow-sm transition-[filter] hover:brightness-105", railCollapsed ? "px-0" : "px-3")}>
          <Plus className="size-[19px]" />{!railCollapsed && <><span>{expenseLabel}</span><kbd aria-hidden className="ml-auto rounded border border-current/35 px-1.5 py-0.5 font-sans text-[10px] leading-none">N</kbd></>}
        </button>
        <nav aria-label="Desktop navigation" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-3">
          <div className="space-y-1">{NAV.map(item => <RailLink key={item.href} item={item} active={item.href === activeHref} compact={railCollapsed} />)}</div>
          <div className="mt-4 space-y-1 border-t border-rule pt-3">{TOOLS.map(item => <RailLink key={item.href} item={item} active={item.href === activeHref} compact={railCollapsed} />)}</div>
        </nav>
        <div className={cn("mt-auto space-y-1 border-t border-rule py-3", railCollapsed && "flex flex-col items-center")}>
          <ThemeToggle compact={railCollapsed} />
          <div className={cn("flex items-center gap-1", railCollapsed && "flex-col")}>
            <Link href="/settings#profile" title={profile?.email ?? "Open profile"} aria-label="Open profile"
              className={cn("flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl text-sm font-semibold hover:bg-sunken", railCollapsed ? "justify-center" : "px-2")}>
              <ProfileAvatar name={profile?.name} />{!railCollapsed && <span className="truncate">{profile?.name ?? "Your profile"}</span>}
            </Link>
            <button type="button" title="Sign out" aria-label="Sign out" onClick={signOut} disabled={signingOut}
              className="flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-sunken hover:text-ink disabled:opacity-50"><LogOut className="size-[17px]" /></button>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex min-h-14 items-center justify-between gap-3 border-b border-rule bg-surface/90 px-4 pt-[env(safe-area-inset-top)] sm:px-6 lg:hidden">
          <Brand /><div className="flex items-center gap-2">
            <ThemeToggle compact />
            <Link href="/settings#profile" aria-label="Open profile" title="Open profile" className="flex size-11 items-center justify-center rounded-xl hover:bg-sunken">
              <ProfileAvatar name={profile?.name} />
            </Link>
          </div>
        </header>
        <main id="main-content" className="mx-auto min-w-0 max-w-[1240px] px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 lg:px-8 lg:pb-10 lg:pt-7">
          <TripQuickAdd.Provider value={insideTrip ? { open: addOpen, close: () => setAddOpen(false) } : null}>{children}</TripQuickAdd.Provider>
        </main>
      </div>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-surface/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_24px_rgb(0_0_0/0.05)] backdrop-blur-md lg:hidden">
        <div className="mx-auto grid max-w-[560px] grid-cols-5 items-center gap-0.5 px-1 py-1">
          <TabLink item={PHONE_TABS[0]} active={PHONE_TABS[0].href === activeHref} />
          <TabLink item={PHONE_TABS[1]} active={PHONE_TABS[1].href === activeHref} />
          <button type="button" onClick={() => setAddOpen(true)} aria-label={expenseLabel}
            className="flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold text-brand">
            <span className="flex h-7 w-10 items-center justify-center rounded-[10px] bg-brand text-on-brand"><Plus className="size-[19px]" /></span>Add
          </button>
          <TabLink item={PHONE_TABS[2]} active={PHONE_TABS[2].href === activeHref} />
          <button type="button" aria-haspopup="dialog" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)}
            className={cn(phoneTab, moreOpen || activeMoreLink ? "text-brand" : "text-ink-2")}>
            <span className={cn(phoneIcon, (moreOpen || activeMoreLink) && "bg-brand-soft")}><MoreHorizontal className="size-[19px]" /></span>More
          </button>
        </div>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen} title="More" placement="bottom">
        <nav aria-label="More destinations" className="grid grid-cols-2 gap-2">
          {MORE_LINKS.map(item => <Link key={item.href} href={item.href} aria-current={item.href === activeHref ? "page" : undefined}
            onClick={() => setMoreOpen(false)} className={cn("flex min-h-[56px] min-w-0 items-center gap-2.5 rounded-xl border px-2.5 py-2 text-sm font-semibold",
              item.href === activeHref ? "border-brand/35 bg-brand-soft text-brand" : "border-rule bg-surface text-ink hover:bg-sunken")}>
            <item.icon aria-hidden className="size-[18px] shrink-0 text-brand" /><span className="min-w-0 break-words">{item.label}</span>
          </Link>)}
        </nav>
        <div className="mt-4 flex items-center gap-1 border-t border-rule pt-3">
          <Link href="/settings#profile" onClick={() => setMoreOpen(false)} title={profile?.email} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 font-semibold hover:bg-sunken">
            <ProfileAvatar name={profile?.name} /><span className="truncate text-sm">{profile?.name ?? "Your profile"}</span><ChevronRight className="size-4 shrink-0 text-ink-3" />
          </Link>
          <button type="button" onClick={signOut} disabled={signingOut}
            className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-2 text-sm font-medium text-ink-2 hover:bg-sunken">
            <LogOut className="size-4" />{signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </Sheet>
      {!insideTrip && <ExpenseSheet open={addOpen} onOpenChange={setAddOpen} />}
    </div>
  );
}

function RailLink({ item, active, compact }: { item: Destination; active: boolean; compact: boolean }) {
  return <Link href={item.href} title={compact ? item.label : undefined} aria-label={compact ? item.label : undefined} aria-current={active ? "page" : undefined}
    className={cn("relative flex min-h-11 items-center gap-3 rounded-xl border text-sm font-medium transition-colors", compact ? "justify-center" : "px-3",
      active ? "border-brand/25 bg-brand-soft font-semibold text-brand" : "border-transparent text-ink-2 hover:bg-sunken hover:text-ink")}>
    {active && <span aria-hidden className="absolute inset-y-3 left-0 w-[3px] rounded-full bg-brand" />}
    <item.icon aria-hidden className="size-[18px] shrink-0" />{!compact && <span>{item.label}</span>}
  </Link>;
}

const phoneTab = "flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition-colors";
const phoneIcon = "flex h-7 w-10 items-center justify-center rounded-[10px]";

function TabLink({ item, active }: { item: Destination; active: boolean }) {
  return <Link href={item.href} aria-current={active ? "page" : undefined} className={cn(phoneTab, active ? "font-semibold text-brand" : "text-ink-2")}>
    <span className={cn(phoneIcon, active && "bg-brand-soft")}><item.icon aria-hidden className="size-[19px]" /></span>{item.label}
  </Link>;
}

function Brand({ compact = false }: { compact?: boolean }) {
  return <Link href="/" title="LedgerKit" aria-label="LedgerKit home" className="inline-flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl">
    <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] border border-brand/50 bg-brand text-on-brand shadow-sm"><Wallet aria-hidden className="size-5" strokeWidth={2.2} /></span>
    {!compact && <span className="text-[19px] font-bold leading-none tracking-[-0.055em] text-ink">Ledger<span className="text-brand">Kit</span></span>}
  </Link>;
}

function ProfileAvatar({ name }: { name?: string }) {
  return <span aria-hidden className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-accent/20 bg-accent-soft text-xs font-bold text-accent">
    {name?.charAt(0).toUpperCase() || <UserRound className="size-4" />}
  </span>;
}
