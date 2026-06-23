"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DayPicker, type DateRange } from "react-day-picker";
import "react-day-picker/style.css";
import { useProfile } from "@/hooks/useProfile";
import { useCreateTrip } from "@/hooks/useTrips";
import type { TripVisibility } from "@/types";

interface AddTripButtonProps {
  spotId: string;
  destinationId?: string | null;
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function AddTripButton({ spotId, destinationId }: AddTripButtonProps) {
  const { user } = useProfile();
  const router = useRouter();
  const createTrip = useCreateTrip();

  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<DateRange | undefined>();
  const [visibility, setVisibility] = useState<TripVisibility>("public");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function onClick() {
    if (!user) {
      router.push(`/login?next=/spots/${spotId}`);
      return;
    }
    setOpen(true);
  }

  async function onSubmit() {
    if (!range?.from || !range?.to) {
      setError("Pick a date range");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await createTrip({
        spot_id: spotId,
        destination_id: destinationId ?? null,
        date_start: toIsoDate(range.from),
        date_end: toIsoDate(range.to),
        visibility,
        note: note.trim() ? note.trim() : null,
      });
      setOpen(false);
      setRange(undefined);
      setNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "save_failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary text-on-primary text-sm font-medium hover:bg-primary/90 transition-colors active:scale-95"
      >
        <span className="material-symbols-outlined text-[18px]">add_road</span>
        Add this trip
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            ref={dialogRef}
            className="w-full sm:max-w-md bg-surface text-on-surface rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-headline font-bold">Add a trip</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-surface-container flex items-center justify-center"
                aria-label="Close"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="rdp-wrap mb-4">
              <DayPicker
                mode="range"
                selected={range}
                onSelect={setRange}
                disabled={{ before: new Date() }}
                numberOfMonths={1}
              />
            </div>

            <div className="mb-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
                Visibility
              </p>
              <div className="flex gap-2">
                {(["public", "followers", "private"] as TripVisibility[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setVisibility(v)}
                    className={`flex-1 px-3 py-2 rounded-xl text-xs font-medium capitalize transition-colors ${
                      visibility === v
                        ? "bg-primary text-on-primary"
                        : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-4">
              <label className="block text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold mb-2">
                Note (optional)
              </label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 280))}
                placeholder="Looking for a kite buddy? Bringing gear? Drop a line."
                className="w-full min-h-[72px] rounded-xl bg-surface-container border border-outline-variant/30 px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:outline-none focus:border-primary"
              />
              <div className="text-[10px] text-on-surface-variant/50 text-right mt-1">
                {note.length}/280
              </div>
            </div>

            {error && (
              <p className="text-xs text-error mb-3">{error}</p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex-1 py-3 rounded-xl bg-surface-container text-on-surface-variant text-sm font-medium hover:bg-surface-container-high transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onSubmit}
                disabled={submitting || !range?.from || !range?.to}
                className="flex-1 py-3 rounded-xl bg-primary text-on-primary text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
              >
                {submitting ? "Saving..." : "Save trip"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
