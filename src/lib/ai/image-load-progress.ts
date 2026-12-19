import type { LoadProgressEvent } from "@huggingface/diffusers";

const LABELS: Record<string, string> = {
  text_encoder: "Text encoder",
  transformer: "Image model",
  vae: "Image decoder",
};

const MB = 1_000_000;

/**
 * Combines the per-component events of a Diffusers.js `from_pretrained` call
 * into one message and percentage. Until a component reports its own size,
 * the estimate passed in stands for it, so the bar doesn't jump back when a
 * large component starts downloading after a small one.
 */
export class ImageLoadProgress {
  private components: Map<string, { loaded: number; total: number }>;

  /** `estimates`: expected bytes per component, e.g. `{ vae: 168e6 }`. */
  constructor(estimates: Record<string, number>) {
    this.components = new Map(
      Object.entries(estimates).map(([name, total]) => [
        name,
        { loaded: 0, total },
      ])
    );
  }

  /** Returns the new summary, or null when the event changes nothing shown. */
  update(
    event: LoadProgressEvent
  ): { message: string; percentage: number } | null {
    const label = event.component
      ? (LABELS[event.component] ?? event.component)
      : undefined;

    switch (event.phase) {
      case "init":
        return {
          message: "Reading the model's configuration...",
          percentage: this.percentage(),
        };
      case "tokenizer":
        return {
          message: "Loading the tokenizer...",
          percentage: this.percentage(),
        };
      case "open":
        return label
          ? {
              message: `Opening: ${label}...`,
              percentage: this.percentage(),
            }
          : null;
      case "loaded": {
        const entry = event.component && this.components.get(event.component);
        if (!entry) return null;
        entry.loaded = entry.total;
        return {
          message: `Loaded: ${label}`,
          percentage: this.percentage(),
        };
      }
      case "download": {
        // Bonsai also reports tensor counts (`processed`) in download events;
        // only byte counts move the bar.
        if (
          !event.component ||
          event.processed !== undefined ||
          !Number.isFinite(event.loaded) ||
          !event.total
        ) {
          return null;
        }
        const entry = {
          total: event.total,
          loaded: Math.min(event.loaded!, event.total),
        };
        this.components.set(event.component, entry);
        // Kept short: the progress bar shows it on one line, even on phones.
        const source = event.fromCache ? " (cached)" : "";
        return {
          message: `${label}${source}: ${(entry.loaded / MB).toFixed(0)}/${(entry.total / MB).toFixed(0)} MB`,
          percentage: this.percentage(),
        };
      }
      default:
        return null;
    }
  }

  private percentage(): number {
    let loaded = 0;
    let total = 0;
    for (const entry of this.components.values()) {
      loaded += entry.loaded;
      total += entry.total;
    }
    return total > 0 ? Math.min(100, (100 * loaded) / total) : 0;
  }
}
