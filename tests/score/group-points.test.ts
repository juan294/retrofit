import { CHECK_DEFINITIONS } from "@/lib/score/definitions";
import { groupPoints } from "@/lib/score/group-points";
import { expect, it } from "vitest";

it("groups the current score weights and keeps their first-seen order", () => {
  const checks = CHECK_DEFINITIONS.map((check) => ({ ...check, result: "pass" }));
  expect(groupPoints(checks).map(({ group, earned, total, checked }) => [group, earned, total, checked])).toEqual([
    ["Agentic web", 30, 30, 3],
    ["Discoverability", 16, 16, 3],
    ["Readable content", 18, 18, 3],
    ["Structured data", 23, 23, 4],
    ["Actionability", 9, 9, 2],
    ["Security", 4, 4, 1],
  ]);
});

it("uses stored report weights and marks groups with no checked rows", () => {
  expect(groupPoints([
    { group: "Old group", weight: 7, result: "not-checked" },
    { group: "Mixed group", weight: 2, result: "fail" },
    { group: "Mixed group", weight: 3, result: "pass" },
    { group: "Mixed group", weight: 5, result: "not-checked" },
    { group: "Old group", weight: 8, result: "not-checked" },
  ])).toEqual([
    { group: "Old group", earned: 0, total: 15, checked: 0 },
    { group: "Mixed group", earned: 3, total: 10, checked: 2 },
  ]);
  expect(groupPoints([])).toEqual([]);
});
