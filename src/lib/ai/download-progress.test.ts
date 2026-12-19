import { describe, expect, it } from "vitest";
import { DownloadProgress } from "./download-progress";

const MB = 1024 * 1024;

describe("DownloadProgress", () => {
  it("combines progress across files", () => {
    const progress = new DownloadProgress();
    progress.update({ status: "initiate", file: "a.onnx" });
    progress.update({ status: "initiate", file: "b.json" });
    progress.update({ status: "progress", file: "a.onnx", loaded: 1 * MB, total: 3 * MB });
    const summary = progress.update({
      status: "progress",
      file: "b.json",
      loaded: 1 * MB,
      total: 1 * MB,
    });
    expect(summary).toEqual({
      message: "Downloading model files: 2.0/4.0 MB",
      percentage: 50,
    });
  });

  it("counts a finished file as fully loaded", () => {
    const progress = new DownloadProgress();
    progress.update({ status: "progress", file: "a.onnx", loaded: 1 * MB, total: 2 * MB });
    expect(progress.update({ status: "done", file: "a.onnx" })?.percentage).toBe(100);
  });

  it("ignores events that are not about a file", () => {
    const progress = new DownloadProgress();
    expect(progress.update({ status: "ready" })).toBeNull();
    expect(progress.update({ status: "ready", file: "a.onnx" })).toBeNull();
  });

  it("reports 0% before any sizes are known", () => {
    const progress = new DownloadProgress();
    expect(progress.update({ status: "initiate", file: "a.onnx" })?.percentage).toBe(0);
  });
});
