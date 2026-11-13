"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { KITE_SPOTS } from "@/lib/spots-data";
import { countryMatchesQuery } from "@/lib/country-search";
import { KiteSpot } from "@/types";

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function GlobalSearchModal({ isOpen, onClose }: GlobalSearchModalProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  // Focus input when modal opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100);
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Resetting the query when the modal closes is a side-effect tied to the open/close prop transition, not derivable during render.
      setQuery("");
    }
  }, [isOpen]);

  // Handle escape key
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    if (isOpen) window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Handle outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    if (isOpen) window.addEventListener("mousedown", handleClickOutside);
    return () => window.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const normalizedQuery = query.toLowerCase().trim();
  
  // Basic search: match spot name or country
  const results = normalizedQuery
    ? KITE_SPOTS.filter((spot) => 
        spot.name.toLowerCase().includes(normalizedQuery) ||
        countryMatchesQuery(spot.country, normalizedQuery)
      ).slice(0, 8)
    : [];

  const handleSelect = (spot: KiteSpot) => {
    onClose();
    router.push(`/spots/${spot.id}`);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[10vh] px-4 bg-surface-dim/80 backdrop-blur-sm transition-opacity">
      <div 
        ref={modalRef}
        className="w-full max-w-2xl bg-surface-container rounded-2xl shadow-2xl border border-outline-variant/30 overflow-hidden"
      >
        <div className="flex items-center px-4 py-4 border-b border-outline-variant/20">
          <span className="material-symbols-outlined text-outline mr-3">search</span>
          <input
            ref={inputRef}
            type="text"
            className="flex-1 bg-transparent border-none outline-none text-xl text-on-surface placeholder:text-on-surface-variant/50"
            placeholder="Search spots or countries..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button 
            onClick={onClose}
            className="p-2 text-outline hover:text-on-surface transition-colors"
          >
            <span className="material-symbols-outlined text-sm">close</span>
          </button>
        </div>

        {query && results.length > 0 && (
          <ul className="max-h-[60vh] overflow-y-auto p-2">
            {results.map((spot) => (
              <li key={spot.id}>
                <button
                  onClick={() => handleSelect(spot)}
                  className="w-full flex items-center justify-between p-4 rounded-xl hover:bg-surface-dim transition-colors text-left group"
                >
                  <div className="flex flex-col">
                    <span className="text-lg font-bold text-on-surface group-hover:text-primary transition-colors">
                      {spot.name}
                    </span>
                    <span className="text-sm text-on-surface-variant">
                      {spot.country}
                    </span>
                  </div>
                  <span className="material-symbols-outlined text-outline group-hover:text-primary transition-colors">
                    arrow_forward
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        
        {query && results.length === 0 && (
          <div className="p-8 text-center text-on-surface-variant">
            <span className="material-symbols-outlined text-4xl mb-3 opacity-50">sailing</span>
            <p>No spots found for &ldquo;{query}&rdquo;.</p>
          </div>
        )}

        {!query && (
          <div className="p-8 text-center text-on-surface-variant/70">
            <p className="text-sm">Type a spot name or country to search.</p>
          </div>
        )}
      </div>
    </div>
  );
}
