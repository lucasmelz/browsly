import { describe, expect, it } from "vitest";
import { titleCase } from "./title-case";

describe("titleCase", () => {
  it("capitalises each word", () => {
    expect(titleCase("hello world")).toBe("Hello World");
  });

  it("lowercases the rest of each word", () => {
    expect(titleCase("PORTUGUESE")).toBe("Portuguese");
  });
});
