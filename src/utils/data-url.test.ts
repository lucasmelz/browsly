import { describe, expect, it } from "vitest";
import { pngDataUrl } from "./data-url";

describe("pngDataUrl", () => {
  it("encodes bytes as a base64 PNG data URL", () => {
    expect(pngDataUrl(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(
      "data:image/png;base64,iVBORw=="
    );
  });

  it("encodes inputs larger than one chunk", () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
    const encoded = pngDataUrl(bytes).split(",")[1];
    expect(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))).toEqual(
      bytes
    );
  });
});
