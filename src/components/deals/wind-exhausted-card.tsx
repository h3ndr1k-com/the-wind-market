import Image from "next/image";

interface WindExhaustedCardProps {
  shown: number;
  /** "destination" / "destinations" or "date" / "dates" */
  unitLabel: string;
}

export function WindExhaustedCard({ shown, unitLabel }: WindExhaustedCardProps) {
  return (
    <div className="mt-10 flex flex-col items-center border-t border-outline-variant/25 pt-8 text-center">
      <div className="relative mb-5 h-40 w-40 overflow-hidden rounded-2xl sm:h-44 sm:w-44">
        <Image
          src="/images/wind-exhausted.svg"
          alt="Calm beach with a grounded kite — no more windy destinations for this search"
          fill
          className="object-cover"
          sizes="176px"
        />
      </div>
      <h3 className="mb-2 font-headline text-xl font-black tracking-tight text-on-surface sm:text-2xl">
        That&apos;s it — no more wind.
      </h3>
      <p className="mb-3 max-w-md text-sm leading-relaxed text-on-surface-variant sm:text-base">
        Nothing else in this search has rideable wind for these dates. Try
        different dates, a wider search, or grab a hydrofoil.
      </p>
      <p className="text-[10px] uppercase tracking-widest text-outline">
        {shown} {unitLabel} shown
      </p>
    </div>
  );
}
