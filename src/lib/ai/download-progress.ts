// Turns the per-file events from Transformers.js' `progress_callback` into a
// single figure for the whole model.

export interface ProgressInfo {
  status: string;
  file?: string;
  loaded?: number;
  total?: number;
}

export interface DownloadSummary {
  message: string;
  percentage: number;
}

const toMB = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

export class DownloadProgress {
  private files = new Map<string, { loaded: number; total: number }>();

  /** Records one event; returns the new summary, or null if it doesn't change it. */
  update(info: ProgressInfo): DownloadSummary | null {
    const { status, file } = info;
    if (!file) return null;

    const current = this.files.get(file) ?? { loaded: 0, total: 0 };
    switch (status) {
      case "initiate":
      case "download":
        this.files.set(file, current);
        break;
      case "progress":
        this.files.set(file, {
          loaded: info.loaded ?? current.loaded,
          total: info.total ?? current.total,
        });
        break;
      case "done": {
        const size = current.total || current.loaded;
        this.files.set(file, { loaded: size, total: size });
        break;
      }
      default:
        return null;
    }
    return this.summary();
  }

  summary(): DownloadSummary {
    let loaded = 0;
    let total = 0;
    for (const file of this.files.values()) {
      loaded += file.loaded;
      total += file.total;
    }
    const percentage = total > 0 ? Math.min(100, (loaded / total) * 100) : 0;
    return {
      message: `Downloading model files: ${toMB(loaded)}/${toMB(total)} MB`,
      percentage,
    };
  }
}
