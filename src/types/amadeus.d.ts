declare module "amadeus" {
  interface AmadeusOptions {
    clientId: string;
    clientSecret: string;
    hostname?: "test" | "production";
    logLevel?: "debug" | "warn" | "silent";
  }

  interface AmadeusResponse {
    data: Array<Record<string, unknown>>;
    result: Record<string, unknown>;
    statusCode: number;
  }

  interface FlightOffersSearch {
    get(params: {
      originLocationCode: string;
      destinationLocationCode: string;
      departureDate: string;
      returnDate?: string;
      adults?: string;
      max?: string;
      currencyCode?: string;
    }): Promise<AmadeusResponse>;
    post(params: Record<string, unknown>): Promise<AmadeusResponse>;
  }

  interface Shopping {
    flightOffersSearch: FlightOffersSearch;
  }

  class Amadeus {
    shopping: Shopping;
    constructor(options?: AmadeusOptions);
  }

  export default Amadeus;
}
