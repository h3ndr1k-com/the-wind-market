import { UserAlert } from "@/types";

// Wind Value deal alerts — Phase 2 scaffold only. No persistence, no delivery.
// When Supabase auth lands (v4), swap the in-memory id generator for a DB insert
// and wire a cron worker to evaluate subscriptions against ranked spots.

export type CreateAlertInput = Omit<UserAlert, "id" | "userId" | "createdAt">;

export async function createAlert(input: CreateAlertInput): Promise<UserAlert> {
  return {
    id: `alert_${crypto.randomUUID()}`,
    userId: "anonymous",
    createdAt: new Date(),
    ...input,
  };
}
