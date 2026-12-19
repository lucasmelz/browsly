// Message protocol shared by the AI workers and the pages that use them.
// Every page sends an AiRequest and receives AiResponses. The Transformers.js
// tasks run in ./worker.ts; image generation runs in ./image-worker.ts.

/** Tasks that run on Transformers.js, in ./worker.ts. */
export type TransformersTask =
  | "transcription"
  | "captioning"
  | "text-to-speech";

export type AiTask = TransformersTask | "image-generation";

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
  "image-generation": {
    load: { model: string };
    run: ImageGenerationRequest;
    result: GeneratedImage;
  };
}

export interface ImageGenerationRequest {
  prompt: string;
  /** Pixels; the model rounds each side down to a multiple of 16. */
  width: number;
  height: number;
  steps: number;
  seed: number;
}

export interface GeneratedImage extends ImageGenerationRequest {
  /**
   * The image as PNG bytes. Not a Blob: while a model of several gigabytes
   * is loaded, the browser's Blob storage can be full, and a Blob made then
   * fails to load (ERR_BLOB_OUT_OF_MEMORY).
   */
  png: Uint8Array;
  model: string;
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
  /** A "run" request is under way; `percentage` when the task can tell. */
  | { status: "running"; message: string; percentage?: number }
  | { status: "complete"; result: TaskTypes[T]["result"]; time: number }
  | { status: "error"; error: string };
