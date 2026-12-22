import { describe, expect, it } from "vitest";
import { reviewItems } from "../editor/review";
import {
  AGENT,
  Refused,
  agentAcceptEdit,
  anchorOf,
  findAnchor,
  isAgent,
  suggestionEdit,
} from "./notes";

const apply = (
  text: string,
  edit: { from: number; to: number; insert: string },
) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to);

describe("anchors", () => {
  const text = "the plan was checked. Later the plan was approved.";
  it("find the occurrence whose surroundings match", () => {
    const second = text.lastIndexOf("the plan");
    const anchor = anchorOf(text, second, second + 8);
    const edited = "Intro. " + text;
    expect(findAnchor(edited, anchor)).toEqual({
      from: second + 7,
      to: second + 15,
    });
  });
  it("are null when the text is gone", () => {
    expect(
      findAnchor("nothing here", { quote: "the plan", prefix: "", suffix: "" }),
    ).toBeNull();
  });
});

describe("an agent's suggestion", () => {
  const text = "We assessed 79 plans and 30 documents.";
  it("replaces, as a tracked suggestion under the agent's id", () => {
    const out = apply(
      text,
      suggestionEdit(text, "79 plans", "seventy-nine plans"),
    );
    expect(out).toContain("\\replaced[id=AGENT]{seventy-nine plans}{79 plans}");
    const items = reviewItems(out);
    expect(items).toHaveLength(1);
    expect(isAgent(items[0]!)).toBe(true);
  });
  it("adds after the found words when it only extends them", () => {
    const out = apply(
      text,
      suggestionEdit(text, "30 documents", "30 documents in total"),
    );
    expect(out).toContain("30 documents\\added[id=AGENT]{ in total}");
  });
  it("deletes", () => {
    expect(
      apply(text, suggestionEdit(text, " and 30 documents", "")),
    ).toContain("\\deleted[id=AGENT]{ and 30 documents}");
  });
  it("refuses ambiguity, absent text and marks", () => {
    expect(() => suggestionEdit("a b a", "a", "c")).toThrow(Refused);
    expect(() => suggestionEdit(text, "nope", "x")).toThrow(/does not occur/);
    expect(() => suggestionEdit(text, "79", "\\ai[]{80}")).toThrow(/marks/);
    expect(() => suggestionEdit(text, "79", "{80")).toThrow(/braces/);
  });
  it("is kept as AI text when accepted", () => {
    const out = apply(
      text,
      suggestionEdit(text, "79 plans", "seventy-nine plans"),
    );
    const item = reviewItems(out)[0]!;
    expect(apply(out, agentAcceptEdit(out, item))).toBe(
      "We assessed \\ai[]{seventy-nine plans} and 30 documents.",
    );
  });
  it("declares a reviewer", () => {
    expect(AGENT.id).toMatch(/^[A-Z]+$/);
  });
});
