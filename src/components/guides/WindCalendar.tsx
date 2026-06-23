import { KITE_SPOTS } from "@/lib/spots-data";

interface WindCalendarProps {
  spotId: string;
}

const MONTH_ABBR = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function WindCalendar({ spotId }: WindCalendarProps) {
  const spot = KITE_SPOTS.find((s) => s.id === spotId);
  const hours = spot?.kiteableHoursByMonth;
  if (!spot || !hours || hours.length !== 12) {
    return (
      <div className="my-6 rounded-2xl bg-surface-container-high p-4 ring-1 ring-black/5 text-on-surface-variant text-sm">
        Wind calendar unavailable for this spot.
      </div>
    );
  }
  const max = Math.max(...hours, 1);
  return (
    <div className="my-6 rounded-2xl bg-surface-container-high p-4 ring-1 ring-black/5">
      <div className="mb-3 text-sm font-medium text-on-surface">
        Kiteable hours per day, by month
      </div>
      <div className="grid grid-cols-12 gap-1">
        {hours.map((h, i) => {
          const intensity = Math.max(0.08, h / max);
          return (
            <div
              key={i}
              className="flex aspect-square flex-col items-center justify-center rounded-md text-[10px] font-medium"
              style={{
                background: `rgba(41, 151, 255, ${intensity})`,
                color: intensity > 0.55 ? "#ffffff" : "var(--color-on-surface)",
              }}
              title={`${MONTH_NAMES[i]}: ${h.toFixed(1)} kiteable hrs/day`}
            >
              <span>{MONTH_ABBR[i]}</span>
              <span className="opacity-80">{h.toFixed(1)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
