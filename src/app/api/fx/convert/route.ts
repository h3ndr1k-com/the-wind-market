import { NextResponse } from "next/server";
import { z } from "zod";
import { convertAmount } from "@/lib/fx-rates";

const QuerySchema = z.object({
  amount: z.coerce.number().finite().positive(),
  from: z.string().length(3).toUpperCase().default("USD"),
  to: z.string().length(3).toUpperCase(),
});

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const parsed = QuerySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }
  const { amount, from, to } = parsed.data;
  if (from === to) {
    return NextResponse.json({ amount, currency: to, from, to });
  }
  const converted = await convertAmount(amount, from, to);
  if (converted == null || !Number.isFinite(converted)) {
    return NextResponse.json({ error: "fx_unavailable", from, to }, { status: 503 });
  }
  return NextResponse.json({
    amount: Math.round(converted),
    currency: to,
    from,
    to,
  });
}
