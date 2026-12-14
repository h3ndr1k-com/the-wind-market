"use client";

import { createContext, useState, type ReactNode } from "react";

interface HomeTrip {
  origin: string;
  depart?: string;
  returnDate?: string;
}

export const HomeTripContext = createContext<HomeTrip>({ origin: "" });
export const SetHomeTripContext = createContext<((trip: HomeTrip) => void) | null>(null);

export function HomeTripProvider({ children }: { children: ReactNode }) {
  const [trip, setTrip] = useState<HomeTrip>({ origin: "" });
  return (
    <SetHomeTripContext.Provider value={setTrip}>
      <HomeTripContext.Provider value={trip}>{children}</HomeTripContext.Provider>
    </SetHomeTripContext.Provider>
  );
}
