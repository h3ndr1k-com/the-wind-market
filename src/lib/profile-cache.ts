export const PROFILE_STORAGE_KEY = "kite_user_profile";
export const PROFILE_CACHE_OWNER_KEY = `${PROFILE_STORAGE_KEY}:owner`;

const ACCOUNT_CACHE_KEYS = [
  PROFILE_STORAGE_KEY,
  `${PROFILE_STORAGE_KEY}:local`,
  `${PROFILE_STORAGE_KEY}:avatar`,
  PROFILE_CACHE_OWNER_KEY,
];

type CacheStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function markProfileCacheOwner(storage: CacheStorage, userId: string): void {
  try {
    storage.setItem(PROFILE_CACHE_OWNER_KEY, userId);
  } catch {}
}

export function profileCacheOwner(storage: CacheStorage): string | null {
  try {
    return storage.getItem(PROFILE_CACHE_OWNER_KEY);
  } catch {
    return null;
  }
}

/**
 * Drops a signed-in account's cached profile when the next session is not that
 * account (sign-out passes null). Anonymous caches carry no owner and are kept
 * so they can still migrate into a new account on first sign-in.
 */
export function releaseAccountProfileCache(
  storage: CacheStorage,
  nextUserId: string | null,
): boolean {
  const owner = profileCacheOwner(storage);
  if (!owner || owner === nextUserId) return false;
  for (const key of ACCOUNT_CACHE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {}
  }
  return true;
}

export function hasSupabaseAuthCookie(cookie: string): boolean {
  return /(?:^|;\s*)sb-[^=]+-auth-token/.test(cookie);
}
