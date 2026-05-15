"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { UserProfile } from "@/types";
import { suggestAirports, CityAirport } from "@/lib/city-airports";
import {
  PHONE_COUNTRIES,
  PhoneCountry,
  phoneCountryForCountryName,
} from "@/lib/phone-countries";
import { UserAvatar } from "@/components/community/user-avatar";
import { AvatarCropperModal } from "@/components/profile/avatar-cropper-modal";

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

// Parse an existing phone string back into {dial, rest}. When a user types
// "+1 514 555 1234" we want the country picker to show Canada + "514 555 1234"
// in the text field. `fallbackDial` is used when the phone is empty — by
// default "+1", but the caller passes the dial derived from the user's
// home base when one is known, so a New Zealand kiter sees +64 by default.
function splitPhone(phone: string, fallbackDial = "+1"): { dial: string; local: string } {
  const trimmed = phone.trim();
  if (!trimmed) return { dial: fallbackDial, local: "" };
  // Sort by dial length desc so "+353" wins over "+3"
  const sorted = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);
  for (const c of sorted) {
    if (trimmed.startsWith(c.dial)) {
      return { dial: c.dial, local: trimmed.slice(c.dial.length).trim() };
    }
  }
  return { dial: fallbackDial, local: trimmed };
}

export function ProfileIdentity({ profile, onChange }: Props) {
  const [homeQuery, setHomeQuery] = useState(profile.homeBase);
  const [showSuggest, setShowSuggest] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Held while the cropper is open. Object-URL is revoked on unmount /
  // confirm to avoid leaking the picked file's blob.
  const [cropSrc, setCropSrc] = useState<string | null>(null);

  // Cleanup any lingering object-URL if the component unmounts mid-crop.
  useEffect(() => {
    return () => {
      if (cropSrc) URL.revokeObjectURL(cropSrc);
    };
  }, [cropSrc]);

  const handlePickPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Allow re-uploading the same file later by clearing the input now.
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!file) return;
    // Open the crop modal — actual canvas work happens on confirm so users
    // always get a chance to drag/zoom before the avatar is encoded.
    const url = URL.createObjectURL(file);
    setCropSrc(url);
  };

  const handleCropConfirm = (dataUrl: string) => {
    onChange({ avatarUrl: dataUrl });
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  };

  const handleCropCancel = () => {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  };

  const reAdjust = () => {
    // Re-open the cropper on the existing avatar (data URL works as src).
    if (profile.avatarUrl) setCropSrc(profile.avatarUrl);
  };

  const removePhoto = () => onChange({ avatarUrl: "" });

  const airportMatches = useMemo(
    () => suggestAirports(homeQuery),
    [homeQuery]
  );

  // Derive the default dial code from the user's home country when no phone
  // has been entered yet. "Auckland, New Zealand" → "+64". Falls back to
  // "+1" when the home base is empty or unrecognized.
  const homeCountry = useMemo(
    () => profile.homeBase.split(",").pop()?.trim() ?? "",
    [profile.homeBase]
  );
  const homeDial = useMemo(
    () => phoneCountryForCountryName(homeCountry)?.dial ?? "+1",
    [homeCountry]
  );

  const { dial, local } = useMemo(
    () => splitPhone(profile.phone, homeDial),
    [profile.phone, homeDial]
  );

  const pickCity = (match: CityAirport) => {
    // If the phone field is still empty, seed it with the matched country's
    // dial code so the picker visibly switches (e.g. "+1" → "+64" for NZ).
    // Stored as "{dial} " (trailing space) so the local-part input stays
    // empty until the user types digits.
    // Update the phone dial whenever the user hasn't typed an actual local
    // number yet. The previous "is the whole phone empty" check broke on
    // subsequent picks because we seed it with "{dial} " on first pick, so
    // subsequent picks would see a non-empty string and skip the update.
    // splitPhone gives us back just the local part; if that's empty, replace
    // the whole phone with the new dial.
    const matchedDial = phoneCountryForCountryName(match.country)?.dial;
    const { local: currentLocal } = splitPhone(profile.phone, homeDial);
    const phonePatch =
      !currentLocal.trim() && matchedDial ? { phone: `${matchedDial} ` } : {};
    // Picking a new city should let the currency follow ("I moved to NZ →
    // show NZD"). Drop the explicit currency preference back to null (auto)
    // so useCurrency's home tier resolves from the new homeAirport. Users
    // who want a non-home currency can re-pick it in Preferences afterwards.
    const currencyPatch =
      profile.preferences.currency != null
        ? { preferences: { ...profile.preferences, currency: null } }
        : {};
    onChange({
      homeBase: `${match.city}, ${match.country}`,
      // Picking a city is an explicit "I live here" statement, so the
      // matched IATA replaces whatever was there. Users who want a custom
      // airport (e.g. LGA instead of JFK for New York) can edit the IATA
      // field after picking the city.
      homeAirport: match.iata,
      ...phonePatch,
      ...currencyPatch,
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
            tone="brand"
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
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-xs text-primary hover:underline"
            >
              {profile.avatarUrl ? "Change" : "Upload"}
            </button>
            {profile.avatarUrl && (
              <>
                <button
                  type="button"
                  onClick={reAdjust}
                  className="text-xs text-primary hover:underline"
                >
                  Adjust
                </button>
                <button
                  type="button"
                  onClick={removePhoto}
                  className="text-xs text-on-surface-variant/60 hover:text-error"
                >
                  Remove
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {cropSrc && (
        <AvatarCropperModal
          imageSrc={cropSrc}
          onConfirm={handleCropConfirm}
          onCancel={handleCropCancel}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="Name">
          <input
            value={profile.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Your name"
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
            placeholder="kg"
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
              placeholder="Type a city…"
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
            placeholder="IATA"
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
              placeholder="Phone number"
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
