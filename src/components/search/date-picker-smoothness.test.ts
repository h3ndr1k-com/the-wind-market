import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

describe("date picker smoothness (WS2)", () => {
  it("/deals commits the date draft once, on blur/Enter", () => {
    const src = read("../../app/(site)/deals/DealsClient.tsx");
    expect(src).toContain("const [dateDraft, setDateDraft]");
    expect(src).toContain("const commitDates = useCallback");
    expect(src).toContain("onBlur=");
    // The date inputs must not navigate from onChange any more.
    expect(src).not.toMatch(/<input\s+type="date"[\s\S]{0,400}?onChange=\{\(e\) =>\s*\n?\s*pushParams/);
  });

  it("the homepage date popover keeps a draft and commits on Done", () => {
    const src = read("./flex-date-popover.tsx");
    expect(src).toContain("const [draft, setDraft]");
    expect(src).toContain("const commit = useCallback");
    expect(src).toContain("onClick={commit}");
    // Stable height across months, no GPU-heavy backdrop blur.
    expect(src).toContain("fixedWeeks");
    expect(src).not.toContain("backdrop-blur-sm");
  });

  it("the popover and SearchWindow pass stable callbacks", () => {
    const src = read("./search-window.tsx");
    expect(src).toContain("const update = useCallback");
    expect(src).toContain("const closeDatePicker = useCallback");
    expect(src).toContain("<SpotOptions spots={spotNames} />");
  });
});
