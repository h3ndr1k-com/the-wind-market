import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as signin } from "./signin/route";
import { POST as signup } from "./signup/route";
import { POST as reset } from "./reset-password/route";
import { POST as password } from "./set-password/route";

describe("auth input validation", () => {
  it.each([signin, signup, reset, password])("rejects malformed JSON and null without throwing", async handler => {
    for (const body of ["{broken", "null", '{"email":123,"password":{}}']) {
      const response = await handler(new NextRequest("http://localhost/api/auth", { method: "POST", body }));
      expect(response.status).toBe(400);
    }
  });
});
