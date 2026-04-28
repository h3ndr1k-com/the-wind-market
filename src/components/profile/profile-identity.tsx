"use client";

import { useMemo, useRef, useState } from "react";
import { UserProfile } from "@/types";
import { suggestAirports, CityAirport } from "@/lib/city-airports";
import { PHONE_COUNTRIES, PhoneCountry } from "@/lib/phone-countries";
import { UserAvatar } from "@/components/community/user-avatar";

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

// Parse an existing phone string back into {dial, rest}. When a user types
// "+1 514 555 1234" we want the country picker to show Canada + "514 555 1234"
// in the text field. Falls back to "+1" when we can't detect.
function splitPhone(phone: string): { dial: string; local: string } {
  const trimmed = phone.trim();
  if (!trimmed) return { dial: "+1", local: "" };
  // Sort by dial length desc so "+353" wins over "+3"
  const sorted = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);
  for (const c of sorted) {
    if (trimmed.startsWith(c.dial)) {
      return { dial: c.dial, local: trimmed.slice(c.dial.length).trim() };
    }
  }
  return { dial: "+1", local: trimmed };
}

// localStorage caps around 5 MB per origin in most browsers. We resize+re-
// encode the uploaded avatar to a 256px square JPEG so profiles stay well
// under quota even after bio + gear + spots + notification prefs.
async function compressSquareAvatar(file: File, size = 256): Promise<string> {
  const blobUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const el = new Image();
      el.onload = () => res(el);
      el.onerror = rej;
      el.src = blobUrl;
    });
    const side = Math.min(img.width, img.height);
    const sx = (img.width - side) / 2;
    const sy = (img.height - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unsupported");
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export function ProfileIdentity({ profile, onChange }: Props) {
  const [homeQuery, setHomeQuery] = useState(profile.homeBase);
  const [showSuggest, setShowSuggest] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressSquareAvatar(file);
      onChange({ avatarUrl: dataUrl });
    } catch {
      // Intentionally swallow — if the browser can't decode the image we
      // just keep the previous avatar. Surfacing an error toast would need
      // a toast system we don't have on the profile page yet.
    } finally {
      // Allow re-uploading the same file by clearing the input.
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removePhoto = () => onChange({ avatarUrl: "" });

  const airportMatches = useMemo(
    () => suggestAirports(homeQuery),
    [homeQuery]
  );

  const { dial, local } = useMemo(() => splitPhone(profile.phone), [profile.phone]);

  const pickCity = (match: CityAirport) => {
    onChange({
      homeBase: `${match.city}, ${match.country}`,
      // Only auto-fill the airport if the user hasn't set a custom one.
      homeAirport: profile.homeAirport || match.iata,
    });
    setHomeQuery(`${match.city}, ${match.country}`);
    setShowSuggest(false);
  };

  const setDial = (d: string) => {
    onChange({ phone: `${d} ${local}`.trim() });
  };
  const setLocal = (v: string) => {
    onChange({ phone: `${dial} ${v}`.trim() });
  };

  const country: PhoneCountry =
    PHONE_COUNTRIES.find((c) => c.dial === dial) ?? PHONE_COUNTRIES[0];

  return (
    <section className="glass-card rounded-2xl p-6">
      <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-4">
        Who You Are
      </h2>

      {/* Avatar sits above the grid — on mobile it stacks, on md+ the
          name input sits on the right of the photo. */}
      <div className="flex items-center gap-4 mb-4">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="relative group shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-primary/50"
          aria-label={profile.avatarUrl ? "Change profile photo" : "Add profile photo"}
        >
          <UserAvatar
            name={profile.name || "Kiter"}
            url={profile.avatarUrl}
            size="xl"
          />
          <span className="absolute inset-0 rounded-full bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center">
            <span className="material-symbols-outlined text-white opacity-0 group-hover:opacity-100 transition-opacity text-[22px]">
              photo_camera
            </span>
          </span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handlePickPhoto}
          className="hidden"
        />
        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
            Profile photo
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-xs text-primary hover:underline"
            >
              {profile.avatarUrl ? "Change" : "Upload"}
            </button>
            {profile.avatarUrl && (
              <button
                type="button"
                onClick={removePhoto}
                className="text-xs text-on-surface-variant/60 hover:text-error"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="Name">
          <input
            value={profile.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Hendrik"
            className={inputCls}
          />
        </Field>

        <Field label="Weight (kg)">
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={profile.weightKg ?? ""}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === "") {
                onChange({ weightKg: null });
              } else {
                const n = Number(raw);
                onChange({ weightKg: Number.isFinite(n) ? n : null });
              }
            }}
            placeholder="78"
            className={inputCls}
          />
        </Field>

        {/* Home base with inline autocomplete → auto-fills airport */}
        <Field label="Home base (city)">
          <div className="relative">
            <input
              value={homeQuery}
              onChange={(e) => {
                setHomeQuery(e.target.value);
                onChange({ homeBase: e.target.value });
                setShowSuggest(true);
              }}
              onFocus={() => setShowSuggest(true)}
              onBlur={() => setTimeout(() => setShowSuggest(false), 150)}
              placeholder="Montreal"
              className={inputCls}
            />
            {showSuggest && airportMatches.length > 0 && (
              <ul className="absolute z-10 left-0 right-0 top-full mt-1 bg-surface-container-highest border border-outline-variant/30 rounded-xl shadow-lg overflow-hidden">
                {airportMatches.map((m) => (
                  <li key={m.iata}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pickCity(m)}
                      className="w-full px-4 py-2.5 text-left text-sm hover:bg-primary/10 flex items-center justify-between"
                    >
                      <span>
                        {m.city},{" "}
                        <span className="text-on-surface-variant">{m.country}</span>
                      </span>
                      <span className="text-[10px] uppercase tracking-widest font-bold text-primary">
                        {m.iata}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Field>

        <Field label="Home airport (IATA)">
          <input
            value={profile.homeAirport}
            onChange={(e) =>
              onChange({ homeAirport: e.target.value.toUpperCase().slice(0, 3) })
            }
            placeholder="YUL"
            maxLength={3}
            className={`${inputCls} uppercase tracking-widest`}
          />
        </Field>

        <Field label="Email (for alerts)">
          <input
            type="email"
            value={profile.email}
            onChange={(e) => onChange({ email: e.target.value })}
            placeholder="you@example.com"
            className={inputCls}
          />
        </Field>

        {/* Phone with country-code picker. Select is width-locked so its
            widest option (e.g. "🇨🇿 +420") doesn't inflate it and squash
            the number input next to it. */}
        <Field label="Phone (for SMS alerts)">
          <div className="flex gap-2">
            <select
              value={dial}
              onChange={(e) => setDial(e.target.value)}
              style={{ width: "108px" }}
              className={`${inputCls} flex-none px-2 pr-1 cursor-pointer`}
              aria-label="Country code"
            >
              {PHONE_COUNTRIES.map((c) => (
                <option key={c.code} value={c.dial}>
                  {c.flag} {c.dial}
                </option>
              ))}
            </select>
            <input
              type="tel"
              inputMode="tel"
              value={local}
              onChange={(e) => setLocal(e.target.value)}
              placeholder="514 555 1234"
              className={`${inputCls} min-w-0 flex-1`}
            />
          </div>
          <span className="text-[10px] text-on-surface-variant/60 mt-1">
            {country.flag} {country.name}
          </span>
        </Field>
      </div>
    </section>
  );
}

const inputCls =
  "w-full bg-surface-container rounded-xl px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 border border-outline-variant/20 focus:border-primary/50 focus:outline-none transition-colors";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
        {label}
      </span>
      {children}
    </label>
  );
}
