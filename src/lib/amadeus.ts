import Amadeus from "amadeus";

let client: Amadeus | null = null;

/**
 * Get or create the Amadeus client singleton.
 * Uses environment variables for credentials.
 * Returns null if credentials are not configured.
 */
export function getAmadeusClient(): Amadeus | null {
  if (client) return client;

  const clientId = process.env.AMADEUS_CLIENT_ID;
  const clientSecret = process.env.AMADEUS_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return null;
  }

  client = new Amadeus({
    clientId,
    clientSecret,
    hostname: (process.env.AMADEUS_HOSTNAME as "test" | "production") || "test",
  });

  return client;
}

/**
 * Check if Amadeus API is configured with valid credentials.
 */
export function isAmadeusConfigured(): boolean {
  return !!(process.env.AMADEUS_CLIENT_ID && process.env.AMADEUS_CLIENT_SECRET);
}
