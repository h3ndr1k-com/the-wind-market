"use client";

import { GearItem, GearType, UserProfile } from "@/types";
import { brandsForType, modelsForBrand } from "@/lib/gear-catalog";

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

const GEAR_TYPES: { id: GearType; label: string; icon: string }[] = [
  { id: "kite", label: "Kite", icon: "air" },
  { id: "board", label: "Board", icon: "surfing" },
  { id: "bar", label: "Bar", icon: "swap_horiz" },
  { id: "harness", label: "Harness", icon: "hiking" },
  { id: "wetsuit", label: "Wetsuit", icon: "waves" },
];

function newItem(): GearItem {
  return {
    id: crypto.randomUUID(),
    type: "kite",
    brand: "",
    model: "",
    size: "",
    favorite: false,
  };
}

export function ProfileGear({ profile, onChange }: Props) {
  const update = (id: string, patch: Partial<GearItem>) => {
    onChange({ gear: profile.gear.map((g) => (g.id === id ? { ...g, ...patch } : g)) });
  };

  const remove = (id: string) => {
    onChange({ gear: profile.gear.filter((g) => g.id !== id) });
  };

  const add = () => {
    onChange({ gear: [...profile.gear, newItem()] });
  };

  return (
    <section className="glass-card rounded-2xl p-6">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold">
          Your Quiver
        </h2>
        <button
          onClick={add}
          className="text-xs text-primary hover:underline flex items-center gap-1"
        >
          <span className="material-symbols-outlined text-[16px]">add</span>
          Add gear
        </button>
      </div>
      <p className="text-sm text-on-surface-variant/70 mb-5">
        What you ride. Mark your daily driver as a favorite.
      </p>

      {profile.gear.length === 0 ? (
        <p className="text-sm text-on-surface-variant/50 text-center py-6">
          No gear listed yet.
        </p>
      ) : (
        <div className="space-y-3">
          {profile.gear.map((item) => (
            <div
              key={item.id}
              className="bg-surface-container rounded-xl p-4 border border-outline-variant/10 grid grid-cols-2 md:grid-cols-6 gap-3 items-end"
            >
              <label className="col-span-1 md:col-span-1 flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-on-surface-variant/60 font-bold">
                  Type
                </span>
                <select
                  value={item.type}
                  onChange={(e) => update(item.id, { type: e.target.value as GearType })}
                  className="bg-surface rounded-lg px-2 py-1.5 text-sm border border-outline-variant/20"
                >
                  {GEAR_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <BrandField item={item} update={update} />
              <ModelField item={item} update={update} />
              <label className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-on-surface-variant/60 font-bold">
                  Size
                </span>
                <input
                  value={item.size}
                  onChange={(e) => update(item.id, { size: e.target.value })}
                  placeholder="12m"
                  className="bg-surface rounded-lg px-2 py-1.5 text-sm border border-outline-variant/20"
                />
              </label>
              <div className="flex items-center justify-between col-span-2 md:col-span-6 pt-1">
                <label className="flex items-center gap-2 text-xs text-on-surface-variant cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.favorite}
                    onChange={(e) => update(item.id, { favorite: e.target.checked })}
                    className="accent-primary"
                  />
                  Favorite
                </label>
                <button
                  onClick={() => remove(item.id)}
                  className="text-on-surface-variant/50 hover:text-error"
                  aria-label="Remove gear"
                >
                  <span className="material-symbols-outlined text-[18px]">delete</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Sentinel value the brand/model selects use to mean "I want to type my own".
// Picked something that can't legitimately be a brand string.
const CUSTOM_VALUE = "__custom__";

// Brand picker: dropdown pre-populated from the gear catalog (kite/board/etc.),
// with an "Other…" option that swaps to a free-text input. We also auto-flip
// to the input when the saved brand isn't in the catalog (e.g. an older entry
// from when this was a free-text field), so existing data never gets lost.
function BrandField({
  item,
  update,
}: {
  item: GearItem;
  update: (id: string, patch: Partial<GearItem>) => void;
}) {
  const options = brandsForType(item.type);
  const isCustom = item.brand !== "" && !options.includes(item.brand);
  const selectValue = isCustom ? CUSTOM_VALUE : item.brand;

  const onSelect = (next: string) => {
    if (next === CUSTOM_VALUE) {
      // Switching to custom: clear brand so the input shows empty, clear
      // model so a stale option doesn't linger.
      update(item.id, { brand: "", model: "" });
      return;
    }
    const brandChanged = next.toLowerCase() !== item.brand.trim().toLowerCase();
    update(item.id, { brand: next, ...(brandChanged ? { model: "" } : {}) });
  };

  return (
    <label className="flex flex-col gap-1 md:col-span-2">
      <span className="text-[10px] uppercase tracking-wider text-on-surface-variant/60 font-bold">
        Brand
      </span>
      <select
        value={selectValue}
        onChange={(e) => onSelect(e.target.value)}
        className="bg-surface rounded-lg px-2 py-1.5 text-sm border border-outline-variant/20"
      >
        <option value="">— Pick brand —</option>
        {options.map((b) => (
          <option key={b} value={b}>
            {b}
          </option>
        ))}
        <option value={CUSTOM_VALUE}>Other…</option>
      </select>
      {isCustom && (
        <input
          value={item.brand}
          onChange={(e) => update(item.id, { brand: e.target.value })}
          placeholder="Type brand"
          className="bg-surface rounded-lg px-2 py-1.5 text-sm border border-outline-variant/20 mt-1"
        />
      )}
    </label>
  );
}

// Model picker: same dropdown-with-Other pattern, scoped to the brand's
// catalog entry. Disabled until a brand is chosen so the empty model list
// doesn't read as "no models exist."
function ModelField({
  item,
  update,
}: {
  item: GearItem;
  update: (id: string, patch: Partial<GearItem>) => void;
}) {
  const options = modelsForBrand(item.type, item.brand);
  const hasBrand = item.brand !== "";
  const inCatalog = options.includes(item.model);
  const isCustom = item.model !== "" && !inCatalog;
  const selectValue = isCustom ? CUSTOM_VALUE : item.model;

  const onSelect = (next: string) => {
    if (next === CUSTOM_VALUE) {
      update(item.id, { model: "" });
      return;
    }
    update(item.id, { model: next });
  };

  return (
    <label className="flex flex-col gap-1 md:col-span-2">
      <span className="text-[10px] uppercase tracking-wider text-on-surface-variant/60 font-bold">
        Model
      </span>
      <select
        value={selectValue}
        onChange={(e) => onSelect(e.target.value)}
        disabled={!hasBrand}
        className="bg-surface rounded-lg px-2 py-1.5 text-sm border border-outline-variant/20 disabled:opacity-50"
      >
        <option value="">{hasBrand ? "— Pick model —" : "Pick brand first"}</option>
        {options.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
        {hasBrand && <option value={CUSTOM_VALUE}>Other…</option>}
      </select>
      {isCustom && (
        <input
          value={item.model}
          onChange={(e) => update(item.id, { model: e.target.value })}
          placeholder="Type model"
          className="bg-surface rounded-lg px-2 py-1.5 text-sm border border-outline-variant/20 mt-1"
        />
      )}
    </label>
  );
}
