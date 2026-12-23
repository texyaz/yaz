import { describe, expect, it } from "vitest";

import { changedRange } from "./changed";

describe("where a text changed", () => {
  it("is the part between what both begin and end with", () => {
    expect(changedRange("one two three", "one 2 three")).toEqual({ from: 4, to: 5 });
    expect(changedRange("ab", "aXXb")).toEqual({ from: 1, to: 3 });
    expect(changedRange("", "new")).toEqual({ from: 0, to: 3 });
  });
  it("is a place and no text where something was only removed", () => {
    expect(changedRange("one two three", "one three")).toEqual({ from: 5, to: 5 });
  });
  it("does not run past a repeated letter", () => {
    expect(changedRange("aa", "aaa")).toEqual({ from: 2, to: 3 });
  });
  it("is nothing where nothing changed", () => {
    expect(changedRange("same", "same")).toBeNull();
  });
});
