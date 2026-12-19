import { describe, expect, it } from "vitest";
import { ImageLoadProgress } from "./image-load-progress";

const MB = 1_000_000;
const estimates = {
  text_encoder: 600 * MB,
  transformer: 300 * MB,
  vae: 100 * MB,
};

describe("ImageLoadProgress", () => {
  it("counts components that haven't started against their estimates", () => {
    const progress = new ImageLoadProgress(estimates);
    const summary = progress.update({
      phase: "download",
      component: "vae",
      loaded: 50 * MB,
      total: 100 * MB,
    });
    expect(summary?.percentage).toBe(5);
    expect(summary?.message).toBe("Image decoder: 50/100 MB");
  });

  it("replaces an estimate with the size the component reports", () => {
    const progress = new ImageLoadProgress(estimates);
    const summary = progress.update({
      phase: "download",
      component: "transformer",
      loaded: 400 * MB,
      total: 400 * MB,
      fromCache: true,
    });
    expect(summary?.message).toBe("Image model (cached): 400/400 MB");
    expect(summary?.percentage).toBeCloseTo((100 * 400) / 1100);
  });

  it("ignores tensor counts, which have no byte count", () => {
    const progress = new ImageLoadProgress(estimates);
    expect(
      progress.update({
        phase: "download",
        component: "transformer",
        processed: 10,
        total: 20,
      })
    ).toBeNull();
  });

  it("marks a component complete when it reports loaded", () => {
    const progress = new ImageLoadProgress(estimates);
    progress.update({ phase: "loaded", component: "text_encoder" });
    const summary = progress.update({ phase: "loaded", component: "vae" });
    expect(summary).toEqual({
      message: "Loaded: Image decoder",
      percentage: 70,
    });
  });

  it("describes setup steps without moving the bar", () => {
    const progress = new ImageLoadProgress(estimates);
    expect(progress.update({ phase: "init" })).toEqual({
      message: "Reading the model's configuration...",
      percentage: 0,
    });
    expect(progress.update({ phase: "support-check" })).toBeNull();
  });
});
