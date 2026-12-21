"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ymdLocal } from "@/lib/utils";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";

/**
 * Shown on /deals instead of the results while flexible-date search is on
 * hold (src/lib/feature-flags.ts) and the URL has no depart + return.
 * Renders no wind or flight lookups — results load only once real dates
 * exist, so bare /deals links (nav, sitemap, old flex shares) cost nothing.
 */

const FLEX_ONLY_PARAMS = ["months", "trip_len", "date_mode"];
const DEFAULT_NIGHTS = 7;

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00`);
  d.setDate(d.getDate() + days);
  return ymdLocal(d);
}

export function PickDates({
  pageSearchParams,
}: {
  pageSearchParams: Record<string, string | undefined>;
}) {
  const router = useRouter();
  const today = ymdLocal(new Date());
  const [depart, setDepart] = useState(pageSearchParams.depart ?? "");
  const [ret, setRet] = useState(pageSearchParams.return ?? "");

  const valid = !!depart && !!ret && depart >= today && ret > depart;
  const nights = valid
    ? Math.round(
        (new Date(`${ret}T00:00:00`).getTime() -
          new Date(`${depart}T00:00:00`).getTime()) /
          86_400_000,
      )
    : null;

  function onDepartChange(v: string) {
    setDepart(v);
    if (v && (!ret || ret <= v)) setRet(addDays(v, DEFAULT_NIGHTS));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(pageSearchParams)) {
      if (v && !FLEX_ONLY_PARAMS.includes(k)) p.set(k, v);
    }
    p.set("depart", depart);
    p.set("return", ret);
    p.set("date_mode", "fixed");
    router.push(`/deals?${p.toString()}`);
  }

  const inputClass =
    "w-full bg-surface-container border border-outline-variant/40 rounded-lg px-3 py-2.5 text-base text-on-surface outline-none focus:border-primary";

  return (
    <>
      <TopNav activeTab="explore" />
      <main className="pt-16 min-h-[80vh] flex items-center justify-center px-4 py-16">
        <form
          onSubmit={submit}
          data-testid="pick-dates"
          className="w-full max-w-md rounded-2xl border border-outline-variant/30 bg-surface-container-high/60 p-6 md:p-8"
        >
          <span className="material-symbols-outlined text-4xl text-primary mb-3 block">
            date_range
          </span>
          <h1 className="font-headline text-2xl md:text-3xl font-bold uppercase tracking-tight mb-2">
            When are you going?
          </h1>
          <p className="text-sm text-on-surface-variant mb-6">
            Pick your travel dates and we&apos;ll rank kite spots by wind for
            those exact days against live flight prices.
          </p>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] uppercase font-bold text-on-surface-variant tracking-widest">
                Depart
              </span>
              <input
                type="date"
                required
                min={today}
                value={depart}
                onChange={(e) => onDepartChange(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] uppercase font-bold text-on-surface-variant tracking-widest">
                Return
              </span>
              <input
                type="date"
                required
                min={depart ? addDays(depart, 1) : today}
                value={ret}
                onChange={(e) => setRet(e.target.value)}
                className={inputClass}
              />
            </label>
          </div>
          <p className="text-xs text-on-surface-variant/70 mb-6 min-h-4">
            {nights != null
              ? `${nights} ${nights === 1 ? "night" : "nights"}`
              : ""}
          </p>
          <button
            type="submit"
            disabled={!valid}
            className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-primary text-on-primary font-bold text-xs uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="material-symbols-outlined text-base">search</span>
            Find deals
          </button>
        </form>
      </main>
      <Footer />
    </>
  );
}
