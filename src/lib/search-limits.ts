// Cost / abuse bounds for GET /api/search. Paid Travelpayouts + Duffel work
// must be rate-limited and time-boxed before priceCandidates runs.

export const SEARCH_MAX_CANDIDATES = 25;
export const SEARCH_MAX_N_PARAM = 60;
export const SEARCH_TIME_BUDGET_MS = 8_000;
export const SEARCH_MAX_PAID_LOOKUPS = 8;

export const SEARCH_PER_CLIENT_LIMIT = 15;
export const SEARCH_PER_CLIENT_WINDOW_MS = 10 * 60 * 1000;
export const SEARCH_UNTRUSTED_LIMIT = 5;

export const SEARCH_GLOBAL_LIMIT = 120;
export const SEARCH_GLOBAL_WINDOW_MS = 10 * 60 * 1000;
