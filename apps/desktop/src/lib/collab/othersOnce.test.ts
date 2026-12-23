import { describe, expect, it } from "vitest";
import { othersOnce, type Peer } from "./presence";

const peer = (
  clientId: number,
  id: string,
  file: string | null = null,
): Peer => ({
  clientId,
  user: { id, name: id },
  file,
  colour: 0,
});

describe("othersOnce", () => {
  it("leaves out your own other tabs", () => {
    expect(
      othersOnce([peer(1, "me"), peer(2, "ada")], "me").map((p) => p.clientId),
    ).toEqual([2]);
  });

  it("draws two tabs of one person once, preferring the one in a file", () => {
    const seen = othersOnce([peer(1, "ada"), peer(2, "ada", "main.tex")], "me");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.file).toBe("main.tex");
  });
});
