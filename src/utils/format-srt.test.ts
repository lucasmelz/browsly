import { describe, expect, it } from "vitest";
import { convertToSRT } from "./format-srt";

describe("convertToSRT", () => {
  it("numbers entries and formats timestamps", () => {
    const srt = convertToSRT([
      { text: " Hello", timestamp: [0, 1.5] },
      { text: " world", timestamp: [3661.25, 3662] },
    ]);
    expect(srt).toBe(
      [
        "1",
        "00:00:00,000 --> 00:00:01,500",
        "Hello",
        "",
        "2",
        "01:01:01,250 --> 01:01:02,000",
        "world",
      ].join("\n")
    );
  });

  it("skips chunks without text or a complete timestamp", () => {
    const srt = convertToSRT([
      { text: "", timestamp: [0, 1] },
      { text: "kept", timestamp: [1, 2] },
      { text: "no end", timestamp: [2] },
    ]);
    expect(srt).toBe("1\n00:00:01,000 --> 00:00:02,000\nkept");
  });

  it("returns an empty string for no chunks", () => {
    expect(convertToSRT([])).toBe("");
  });
});
