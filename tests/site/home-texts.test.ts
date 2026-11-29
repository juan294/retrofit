import { describe, expect, it } from "vitest";
import { CHECK_DEFINITIONS } from "@/lib/score/definitions";
import { HOME_EXAMPLE_CHECKS, HOME_TEXT } from "@/lib/site/home-texts";

describe("Field Inspection homepage", () => {
  it("advertises the current count of scoring rules", () => {
    expect(CHECK_DEFINITIONS).toHaveLength(16);
    expect(HOME_TEXT.outputs[0].text).toMatch(/^Sixteen checks/);
    expect(HOME_TEXT.sheetTitle).toMatch(/^Sixteen checks/);
  });

  it("references five distinct rules from the current score definition", () => {
    const ids = HOME_EXAMPLE_CHECKS.map(({ id }) => id);
    expect(new Set(ids).size).toBe(5);
    expect(CHECK_DEFINITIONS.map(({ id }) => id)).toEqual(expect.arrayContaining(ids));
  });
});
