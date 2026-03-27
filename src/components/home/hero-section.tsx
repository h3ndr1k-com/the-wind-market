"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SportToggle } from "@/components/ui/sport-toggle";

export function HeroSection() {
  const router = useRouter();
  const [departCity, setDepartCity] = useState("");
  const [departDate, setDepartDate] = useState("");
  const [returnDate, setReturnDate] = useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!departDate || !returnDate) return;

    const params = new URLSearchParams();
    if (departCity) params.set("city", departCity);
    params.set("depart", departDate);
    params.set("return", returnDate);

    router.push(`/deals?${params.toString()}`);
  }

  return (
    <section className="px-6 md:px-12 mb-20 relative overflow-hidden">
      <div className="max-w-5xl relative z-10">
        <h1 className="text-5xl md:text-7xl font-headline font-bold tracking-tighter mb-6 leading-[0.9] text-on-surface">
          The best{" "}
          <span className="text-primary italic">deal</span> for your{" "}
          <span className="text-tertiary">wind</span>
        </h1>
        
        <div className="mb-8 flex justify-start">
          <SportToggle />
        </div>

        <p className="text-lg text-on-surface-variant max-w-xl mb-10 leading-relaxed">
          Find the best wind for your money. We track wind consistency, local
          costs, and water conditions across 450+ global spots to maximize your
          session time and savings.
        </p>

        <form
          onSubmit={handleSubmit}
          className="glass-card p-2 rounded-xl flex flex-col md:flex-row gap-2 max-w-5xl outline outline-1 outline-outline-variant/15"
        >
          <div className="flex-1 flex items-center px-4 py-3 bg-surface-container-highest/30 rounded-lg">
            <span className="material-symbols-outlined text-outline mr-3">
              flight_takeoff
            </span>
            <input
              type="text"
              placeholder="Departure City"
              value={departCity}
              onChange={(e) => setDepartCity(e.target.value)}
              className="bg-transparent border-none focus:ring-0 text-on-surface placeholder:text-outline w-full font-medium outline-none"
            />
          </div>

          <div className="w-full md:w-56 flex items-center px-4 py-3 bg-surface-container-highest/30 rounded-lg">
            <span className="material-symbols-outlined text-outline mr-3">
              calendar_today
            </span>
            <div className="flex flex-col w-full">
              <span className="text-[10px] uppercase font-bold text-outline leading-none mb-1">
                Departure
              </span>
              <input
                type="date"
                value={departDate}
                onChange={(e) => setDepartDate(e.target.value)}
                className="bg-transparent border-none focus:ring-0 text-on-surface p-0 w-full font-medium text-sm outline-none"
              />
            </div>
          </div>

          <div className="w-full md:w-56 flex items-center px-4 py-3 bg-surface-container-highest/30 rounded-lg">
            <span className="material-symbols-outlined text-outline mr-3">
              event_repeat
            </span>
            <div className="flex flex-col w-full">
              <span className="text-[10px] uppercase font-bold text-outline leading-none mb-1">
                Return
              </span>
              <input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className="bg-transparent border-none focus:ring-0 text-on-surface p-0 w-full font-medium text-sm outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            className="bg-gradient-to-r from-primary to-primary-container text-on-primary font-bold px-8 py-3 rounded-lg hover:opacity-90 transition-all flex items-center justify-center gap-2"
          >
            <span>FIND DEALS</span>
            <span className="material-symbols-outlined text-sm">payments</span>
          </button>
        </form>
      </div>

      {/* Background glow effects */}
      <div className="absolute -top-24 -right-24 w-96 h-96 bg-primary/10 blur-[120px] rounded-full" />
      <div className="absolute top-1/2 right-12 w-64 h-64 bg-tertiary/5 blur-[80px] rounded-full" />
    </section>
  );
}
