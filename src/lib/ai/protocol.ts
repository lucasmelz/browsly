// Message protocol shared by the AI worker (src/lib/ai/worker.ts) and the
// pages that use it. Every page sends an AiRequest and receives AiResponses.

export type AiTask = "transcription" | "captioning" | "text-to-speech";

export type Device = "webgpu" | "wasm";

export interface TimestampedChunk {
  text: string;
  timestamp: [number, number];
}

export interface CaptioningResult {
  text: string;
  chunks: TimestampedChunk[];
  sourceLanguage: string;
  targetLanguage: string;
  task: "transcribe" | "translate";
  /** The Whisper task actually run; non-English targets use "transcribe". */
  actualTask: "transcribe" | "translate";
  actualLanguage: string;
}

export interface TaskTypes {
  transcription: {
    load: { model: string };
    run: { audio: Float32Array; language?: string };
    result: { text: string };
  };
  captioning: {
    load: { device: Device };
    run: {
      audio: Float32Array;
      sourceLanguage: string;
      targetLanguage: string;
      task: "transcribe" | "translate";
    };
    result: CaptioningResult;
  };
  "text-to-speech": {
    load: Record<string, never>;
    run: { text: string };
    result: { audio: Float32Array; sampling_rate: number };
  };
}

export type AiRequest<T extends AiTask = AiTask> = {
  [K in T]:
    | { task: K; type: "load"; data: TaskTypes[K]["load"] }
    | { task: K; type: "run"; data: TaskTypes[K]["run"] };
}[T];

export type AiResponse<T extends AiTask = AiTask> =
  /** A model is being fetched or prepared; `message` says which step. */
  | { status: "loading"; message: string }
  /** Combined download progress across all of the model's files. */
  | { status: "progress"; message: string; percentage: number }
  /** The model is loaded and accepts "run" requests. */
  | { status: "ready" }
  /** A "run" request has started. */
  | { status: "running"; message: string }
  | { status: "complete"; result: TaskTypes[T]["result"]; time: number }
  | { status: "error"; error: string };
