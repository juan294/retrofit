import { expect, it } from "vitest";
import { taskWords } from "@/lib/score/task-words";

it("lowercases words, removes accents and preserves letters outside ASCII", () => {
  expect(taskWords("RÉSERVER / MENÚ – ação! Bücher Зал 2")).toEqual(["reserver", "menu", "acao", "bucher", "зал"]);
});
