/**
 * Product ceiling for Duffel offer search and connection hard-gates.
 * 0 = nonstop, 1 = one stop, 2 = two stops. Kept in a client-safe module so
 * scoring / deal-sort can share the same number as the server search path.
 */
export const DUFFEL_MAX_CONNECTIONS = 2;
