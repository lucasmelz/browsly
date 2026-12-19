import { describe, expect, it } from "vitest";
import { splitTextIntoChunks } from "./split-text";

describe("splitTextIntoChunks", () => {
  it("returns short text as a single chunk", () => {
    expect(splitTextIntoChunks("Hello there. How are you?")).toEqual([
      "Hello there. How are you?",
    ]);
  });

  it("returns nothing for empty or blank text", () => {
    expect(splitTextIntoChunks("")).toEqual([]);
    expect(splitTextIntoChunks("   ")).toEqual([]);
  });

  it("breaks at the last sentence end before the limit", () => {
    const text = "One two. Three four. Five six seven.";
    expect(splitTextIntoChunks(text, 25)).toEqual([
      "One two. Three four.",
      "Five six seven.",
    ]);
  });

  it("cuts at the limit when there is no sentence end", () => {
    const text = "a".repeat(25);
    expect(splitTextIntoChunks(text, 10)).toEqual([
      "a".repeat(10),
      "a".repeat(10),
      "a".repeat(5),
    ]);
  });

  it("never produces a chunk longer than the limit", () => {
    const text = "Lorem ipsum dolor sit amet. ".repeat(2000);
    const chunks = splitTextIntoChunks(text, 1000);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(1000);
    expect(chunks.join(" ")).toBe(text.trim());
  });
});
