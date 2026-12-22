import { CalendarDays, MapPin } from "lucide-react";
import { formatDate, formatDateShort } from "@/lib/rewards/periods";
import type { Trip, TripMember } from "@/lib/trips";

export function TripLocation({ trip }: { trip: Trip }) {
  const { startDate, endDate } = trip;
  let period = "";
  if (startDate && endDate && startDate !== endDate) {
    const start = startDate.slice(0, 4) === endDate.slice(0, 4) ? formatDateShort(startDate) : formatDate(startDate);
    period = `${start} – ${formatDate(endDate)}`;
  } else if (startDate) period = formatDate(startDate);
  else if (endDate) period = `Until ${formatDate(endDate)}`;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
      {trip.destination && <span className="inline-flex min-w-0 items-center gap-1.5"><MapPin className="size-3.5 shrink-0" /> <span className="break-words">{trip.destination}</span></span>}
      {period && <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-3.5" />{period}</span>}
    </div>
  );
}

const avatarColors = ["bg-teal-100 text-teal-800", "bg-orange-100 text-orange-800", "bg-indigo-100 text-indigo-800", "bg-rose-100 text-rose-800"];

export function Avatar({ member, index }: { member: TripMember; index: number }) {
  const initials = member.name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("");
  return <span aria-hidden="true" className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-white text-xs font-semibold uppercase ${avatarColors[index % avatarColors.length]}`}>{initials}</span>;
}

export function TripMetric({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-rule bg-surface px-3.5 py-3.5 sm:px-5 sm:py-4">
      <p className="text-xs text-ink-2">{label}</p>
      <p className={`figure mt-1.5 break-words text-lg leading-tight sm:text-2xl ${tone}`}>{value}</p>
    </div>
  );
}
