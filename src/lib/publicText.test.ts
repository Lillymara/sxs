import { describe, expect, it } from "vitest";
import { textProblem } from "./publicText";

describe("text everyone will see", () => {
  it("allows ordinary names and notes", () => {
    for (const s of ["Heal PvE", "Boss burst — rotate 1-3-2-4", "Scunthorpe spice skyscraper", "Niger river tank", "Retardant flame", "Night ranger"]) expect(textProblem(s), s).toBe("");
  });
  it("blocks links", () => {
    for (const s of ["see www.example", "https://x.y", "join discord.gg/abc", "mysite.com"]) expect(textProblem(s), s).toBe("link");
  });
  it("blocks slurs, even disguised", () => {
    for (const s of ["n1gg3r", "f a g g o t", "you retard", "kys"]) expect(textProblem(s), s).toBe("words");
  });
});
