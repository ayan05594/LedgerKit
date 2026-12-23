"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Coins,
  Hourglass,
  Receipt,
  RotateCcw,
  Sparkles,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { motion, useReducedMotion } from "motion/react";
import { useSummary } from "@/lib/client-api";
import { formatMoney, formatMoneyShort, formatMoneyWhole } from "@/lib/money";
import { rewardAutomationEnabled } from "@/lib/rewards/coverage";
import { addMonths, formatDateShort, monthName } from "@/lib/rewards/periods";
import { CardTile } from "@/components/dashboard/card-tile";
import { SharedTrips } from "@/components/dashboard/shared-trips";
import { CategoryIcon } from "@/components/expenses/category-picker";
import { ExpenseSheet, useExpenseSheet } from "@/components/expenses/expense-sheet";
import {
  Button,
  Chip,
  EmptyState,
  Panel,
  Spinner,
  Tooltip,
} from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export default function DashboardPage() {
  const now = new Date();
  const [cursor, setCursor] = React.useState({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  });
  const { data, error, isLoading, isFetching, refetch } = useSummary(
    cursor.year,
    cursor.month,
  );
  const sheet = useExpenseSheet();
  const reduce = useReducedMotion();

  const summary = data?.summary;
  const totals = summary?.totals;
  const statementTrackedSpendCount =
    summary?.cards.reduce(
      (count, card) =>
        rewardAutomationEnabled(card.instrument)
          ? count
          : count + card.txnCount,
      0,
    ) ?? 0;
  const automatedRewardValuePaise =
    summary?.cards.reduce(
      (value, card) =>
        rewardAutomationEnabled(card.instrument)
          ? value + card.rewardValuePaise
          : value,
      0,
    ) ?? 0;
  const automatedRewardLostPaise =
    summary?.cards.reduce(
      (value, card) =>
        rewardAutomationEnabled(card.instrument)
          ? value + card.rewardLostPaise
          : value,
      0,
    ) ?? 0;
  const estimatedRewardSpendCount =
    summary?.cards.reduce(
      (count, card) =>
        card.instrument.rewardCoverage === "partial"
          ? count + card.txnCount
          : count,
      0,
    ) ?? 0;
  const knownBenefitsRatePct =
    totals && totals.grossPaise > 0
      ? ((totals.instantDiscountPaise +
          totals.deferredBenefitPaise +
          automatedRewardValuePaise) /
          totals.grossPaise) *
        100
      : 0;
  const isCurrentMonth =
    cursor.year === now.getFullYear() && cursor.month === now.getMonth() + 1;

  const delta =
    totals && summary && summary.previousNetPaise > 0
      ? ((totals.netSpendPaise - summary.previousNetPaise) /
          summary.previousNetPaise) *
        100
      : null;

  return (
    <div className="space-y-5">
      {/* ------------------------------------------------------- month bar */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.65rem,3vw,2.4rem)] font-semibold leading-tight tracking-[-0.045em]">Overview</h1>
          {summary && <p className="hint mt-1">{summary.txnCount.toLocaleString("en-IN")} {summary.txnCount === 1 ? "expense" : "expenses"} logged in {monthName(cursor.month, true)}</p>}
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-full border border-rule bg-surface px-1 py-0.5" role="group" aria-label="Statement month">
            <Button size="icon" variant="ghost" className="rounded-full" aria-label="Previous month" onClick={() => setCursor(c => addMonths(c.year, c.month, -1))}><ChevronLeft className="size-4" /></Button>
            <span className="min-w-[8.5em] px-1 text-center text-[0.875rem] font-semibold tabular-nums" aria-live="polite">{monthName(cursor.month, true)} {cursor.year}</span>
            <Button size="icon" variant="ghost" className="rounded-full" aria-label="Next month" disabled={isCurrentMonth} onClick={() => setCursor(c => addMonths(c.year, c.month, 1))}><ChevronRight className="size-4" /></Button>
          </div>
          {!isCurrentMonth && <Button size="sm" variant="ghost" onClick={() => setCursor({ year: now.getFullYear(), month: now.getMonth() + 1 })}>This month</Button>}
          <Button className="hidden lg:inline-flex" size="sm" variant="primary" onClick={sheet.openNew}><Receipt className="size-4" />Add expense</Button>
        </div>
      </header>

      {error && (
        <Panel>
          <EmptyState
            icon={<TriangleAlert className="size-5" />}
            title="Your dashboard could not be loaded"
            body={error.message}
            action={
              <Button
                variant="secondary"
                loading={isFetching}
                onClick={() => void refetch()}
              >
                <RotateCcw className="size-4" />
                Try again
              </Button>
            }
          />
        </Panel>
      )}

      {isLoading && !error && (
        <div className="flex items-center justify-center py-24">
          <Spinner className="size-5" />
        </div>
      )}

      {summary && summary.txnCount === 0 && (
        <Panel>
          <EmptyState
            icon={<Wallet className="size-5" />}
            title="Nothing logged for this month yet"
            body="Add your first expense to start tracking spending, reimbursements and any supported card reward estimates."
            action={
              <Button variant="primary" onClick={sheet.openNew}>
                Add an expense
              </Button>
            }
          />
        </Panel>
      )}

      {summary && summary.txnCount > 0 && totals && (
        <>
          {/* ------------------------------------------------ headline row */}
          <section aria-labelledby="overview-spend" className="overflow-hidden rounded-[var(--radius-panel)] border border-rule bg-surface">
            <div className="grid min-w-0 gap-4 bg-gradient-to-br from-brand-soft/80 via-surface to-surface p-4 sm:p-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center lg:gap-6">
              <div className="min-w-0">
                <h2 id="overview-spend" className="text-sm font-semibold text-ink-2">Net spend</h2>
                <p className="figure mt-2 break-words text-[clamp(2rem,5.7vw,3.6rem)] leading-tight">{formatMoneyWhole(totals.netSpendPaise)}</p>
                {delta != null && <p className={cn("mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", delta > 0 ? "bg-warn-soft text-warn" : "bg-gain-soft text-gain")}>
                  {delta > 0 ? <ArrowUpRight className="size-3.5" /> : delta < 0 ? <ArrowDownRight className="size-3.5" /> : null}
                  {delta === 0 ? "Same as last month" : `${Math.abs(delta).toFixed(0)}% ${delta > 0 ? "more" : "less"} than last month`}
                </p>}
              </div>
              <figure className="min-w-0">
                <figcaption className="mb-2 text-xs font-semibold text-ink-2">Daily net spend</figcaption>
                <div className="h-[128px] w-full sm:h-[156px]">
                <ResponsiveContainer>
                  <BarChart
                    data={summary.byDay}
                    accessibilityLayer
                    aria-label={`Daily net spend in ${monthName(cursor.month, true)} ${cursor.year}`}
                    margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
                  >
                    <CartesianGrid vertical={false} stroke="var(--color-rule)" strokeDasharray="3 5" />
                    <YAxis width={50} tickCount={3} tickFormatter={formatMoneyShort} tickLine={false} axisLine={false} tick={{ fill: "var(--color-ink-2)", fontSize: 11 }} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(d: string) => d.slice(8, 10)}
                      tickLine={false}
                      axisLine={false}
                      interval="preserveStartEnd" minTickGap={20}
                      tick={{ fill: "var(--color-ink-2)", fontSize: 11 }}
                    />
                    <RTooltip
                      cursor={{ fill: "var(--color-brand-soft)" }}
                      content={({ payload }) => {
                        const p = payload?.[0]?.payload as
                          | { date: string; netPaise: number; rewardPaise: number }
                          | undefined;
                        if (!p) return null;
                        return (
                          <div className="rounded-xl border border-rule-strong bg-surface px-3 py-2 text-xs font-medium text-ink shadow-lg">
                            <div>{formatDateShort(p.date)}</div>
                            <div className="tnum">{formatMoney(p.netPaise)}</div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="netPaise"
                      radius={[4, 4, 0, 0]}
                      fill="var(--color-brand)" maxBarSize={18}
                      isAnimationActive={!reduce}
                    />
                  </BarChart>
                </ResponsiveContainer>
                </div>
              </figure>
            </div>
            <div className="grid min-w-0 divide-y divide-rule border-t border-rule sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Figure
              label={
                statementTrackedSpendCount > 0
                  ? "Automated rewards"
                  : estimatedRewardSpendCount > 0
                    ? "Estimated rewards"
                  : "Rewards earned"
              }
              value={
                statementTrackedSpendCount > 0 &&
                automatedRewardValuePaise === 0
                  ? "Check statements"
                  : formatMoneyWhole(automatedRewardValuePaise)
              }
              sub={
                statementTrackedSpendCount > 0
                  ? `${statementTrackedSpendCount} ${
                      statementTrackedSpendCount === 1
                        ? "expense needs"
                        : "expenses need"
                    } a statement check`
                  : estimatedRewardSpendCount > 0
                    ? `${estimatedRewardSpendCount} ${
                        estimatedRewardSpendCount === 1 ? "expense uses" : "expenses use"
                      } partial card coverage`
                  : automatedRewardLostPaise > 0
                    ? `${formatMoney(automatedRewardLostPaise)} lost to caps`
                    : "nothing lost to caps"
              }
              tone="gain"
              icon={<Sparkles className="size-4" />}
              tooltip={
                statementTrackedSpendCount > 0
                  ? "Calculated for cards with supported exact or partial coverage. Partial figures are estimates; manual card rewards are not included."
                  : estimatedRewardSpendCount > 0
                    ? "An estimate from the supported rules on cards with partial reward coverage. Confirm final rewards on issuer statements."
                    : "Cashback and points your cards paid on this month's spending, after every cap."
              }
            />
            <Figure
              label="Discounts claimed"
              value={formatMoneyWhole(
                totals.instantDiscountPaise + totals.deferredBenefitPaise,
              )}
              sub={
                statementTrackedSpendCount > 0
                  ? `${knownBenefitsRatePct.toFixed(1)}% of gross from known benefits`
                  : estimatedRewardSpendCount > 0
                    ? `${knownBenefitsRatePct.toFixed(1)}% of gross from known and estimated benefits`
                  : `${totals.savingsRatePct.toFixed(1)}% of gross clawed back`
              }
              tone="gain"
              icon={<Coins className="size-4" />}
              tooltip="Coupons, bank offers and extra cashback you logged by hand."
            />
            <Figure
              label="Owed back to you"
              value={formatMoneyWhole(totals.receivablePaise)}
              sub={
                totals.refundPendingPaise > 0
                  ? `${formatMoney(totals.refundPendingPaise)} of it is refunds`
                  : "reimbursements and refunds"
              }
              tone={totals.receivablePaise > 0 ? "warn" : "neutral"}
              icon={<Hourglass className="size-4" />}
              tooltip="Reimbursements still pending plus refunds you have raised but not received."
            />
            </div>
          </section>

          <SharedTrips />
          {/* ------------------------------------------------- wallet rail */}
          <section>
            <div className="mb-2.5 flex items-baseline justify-between gap-3">
              <h2 className="panel-title">Your wallet</h2>
              <Link
                href="/cards"
                className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-brand hover:underline"
              >
                View cards
              </Link>
            </div>
            <div className="flex snap-x snap-proximity items-stretch gap-3 overflow-x-auto px-1 pb-2 pt-1">
              {summary.cards.map((card, i) => (
                <CardTile key={card.instrument.id} summary={card} index={i} />
              ))}
            </div>
          </section>

          {/* -------------------------------------------------- the charts */}
          <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
            <Panel
              title="Spending by category"
              subtitle="Net spend by category group"
              bodyClassName="p-4"
            >
              {summary.byCategory.length === 0 ? (
                <p className="hint py-8 text-center">Nothing to show yet.</p>
              ) : (
                <div className="flex flex-col items-center gap-4 sm:flex-row">
                  <div className="h-[176px] w-[176px] shrink-0">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={summary.byCategory}
                          dataKey="netPaise"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={82}
                          paddingAngle={1.5}
                          stroke="var(--color-surface)" strokeWidth={1.5}
                          isAnimationActive={!reduce}
                        >
                          {summary.byCategory.map((slice) => (
                            <Cell key={slice.slug} fill={slice.colorHex} />
                          ))}
                        </Pie>
                        <RTooltip
                          content={({ payload }) => {
                            const p = payload?.[0]?.payload as
                              | { name: string; netPaise: number; txnCount: number }
                              | undefined;
                            if (!p) return null;
                            return (
                              <div className="rounded-xl border border-rule-strong bg-surface px-3 py-2 text-xs font-medium text-ink shadow-lg">
                                {p.name} · {formatMoney(p.netPaise)}
                              </div>
                            );
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul aria-label="Category totals" className="max-h-52 w-full min-w-0 space-y-1.5 overflow-y-auto pr-1 sm:flex-1">
                    {summary.byCategory.map((slice) => (
                      <li key={slice.slug} className="flex items-center gap-2.5">
                        <span
                          className="flex size-6 shrink-0 items-center justify-center rounded-[7px]"
                          style={{ background: `color-mix(in srgb, ${slice.colorHex} 15%, var(--color-surface))` }}
                        >
                          <CategoryIcon
                            name={slice.icon}
                            className="size-3.5"
                            color={`color-mix(in srgb, ${slice.colorHex} 56%, var(--color-ink))`}
                          />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[0.8438rem]">
                          {slice.name}
                        </span>
                        <span className="shrink-0 text-[0.8438rem] font-medium tnum">
                          {formatMoneyShort(slice.netPaise)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Panel>

            <Panel title="Paid through" subtitle="Payment apps and methods">
              <ul className="space-y-2">
                {summary.byApp.slice(0, 6).map((app) => {
                  const share =
                    totals.netSpendPaise > 0
                      ? (app.netPaise / totals.netSpendPaise) * 100
                      : 0;
                  return (
                    <li key={app.slug}>
                      <div className="mb-1 flex items-baseline justify-between gap-2 text-[0.8438rem]">
                        <span className="truncate">{app.name}</span>
                        <span className="shrink-0 font-medium tnum">
                          {formatMoneyShort(app.netPaise)}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
                        <motion.div
                          initial={reduce ? false : { width: 0 }}
                          animate={{ width: `${share}%` }}
                          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full rounded-full"
                          style={{ background: app.colorHex }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Panel>

          </div>

          <div>
            <Panel title="Biggest merchants" subtitle="Net of refunds and discounts">
              <ul className="divide-y divide-rule">
                {summary.topMerchants.map((m) => (
                  <li
                    key={m.slug ?? m.name}
                    className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                  >
                    <span className="min-w-0 truncate text-[0.8438rem]">{m.name}</span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-[0.75rem] text-ink-3">
                        {m.txnCount}×
                      </span>
                      <span className="text-[0.8438rem] font-medium tnum">
                        {formatMoney(m.netPaise)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>

          {/* ---------------------------------------------------- money in */}
          {(summary.transfersIn > 0 || summary.transfersOut > 0) && (
            <Panel
              title="Money moved between people"
              subtitle="Sent and received this month"
              action={
                <Link
                  href="/people"
                  className="text-[0.8125rem] font-medium text-ink-2 hover:text-ink"
                >
                  See all
                </Link>
              }
            >
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
                <MiniStat
                  label="Sent"
                  value={formatMoney(summary.transfersOut)}
                  tone="warn"
                />
                <MiniStat
                  label="Received"
                  value={formatMoney(summary.transfersIn)}
                  tone="gain"
                />
                <MiniStat
                  label="Counted as spend"
                  value={formatMoney(summary.transferSpendPaise)}
                  hint="gifts and your share of splits"
                />
              </div>
            </Panel>
          )}
        </>
      )}

      {(!summary || !totals || summary.txnCount === 0) && <SharedTrips />}
      <ExpenseSheet
        open={sheet.open}
        onOpenChange={sheet.setOpen}
        expenseId={sheet.id}
      />
    </div>
  );
}

function Figure({
  label,
  value,
  sub,
  tone = "neutral",
  icon,
  tooltip,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "gain" | "warn";
  icon?: React.ReactNode;
  tooltip?: string;
}) {
  return (
    <Tooltip content={tooltip}>
      <div tabIndex={tooltip ? 0 : undefined} className="grid min-w-0 cursor-default grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 sm:block sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.8125rem] font-medium text-ink-2">{label}</span>
          <span
            className={cn(
              "hidden size-7 shrink-0 items-center justify-center rounded-full sm:flex",
              tone === "gain" && "bg-gain-soft text-gain",
              tone === "warn" && "bg-warn-soft text-warn",
              tone === "neutral" && "bg-sunken text-ink-3",
            )}
          >
            {icon}
          </span>
        </div>
        <p className="figure mt-1 break-words text-[1.2rem] leading-tight sm:mt-3 sm:text-[1.5rem]">{value}</p>
        {sub && <p className="col-span-2 mt-1 text-[0.75rem] text-ink-2 sm:mt-1.5">{sub}</p>}
      </div>
    </Tooltip>
  );
}

function MiniStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "gain" | "warn";
}) {
  return (
    <div className="rounded-[11px] border border-rule bg-paper p-3">
      <p className="text-[0.75rem] text-ink-2">{label}</p>
      <p
        className={cn(
          "figure mt-1 text-[1.125rem]",
          tone === "gain" && "text-gain",
          tone === "warn" && "text-ink",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-[0.6875rem] text-ink-3">{hint}</p>}
    </div>
  );
}
