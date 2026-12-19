// The one Web Worker behind every Transformers.js feature. Each page starts
// its own instance and talks to it with the messages in ./protocol.ts, so the
// library is bundled once instead of once per feature.

import { env, pipeline } from "@huggingface/transformers";
import { DownloadProgress } from "./download-progress";
import type {
  AiRequest,
  AiResponse,
  CaptioningResult,
  Device,
  TaskTypes,
  TransformersTask,
} from "./protocol";

env.allowLocalModels = false; // Always fetch models from the Hugging Face Hub.

type PipelineTask = Parameters<typeof pipeline>[0];
type PipelineOptions = NonNullable<Parameters<typeof pipeline>[2]>;
// Only the call signature is used here; the library's own typings for every
// pipeline variant are too broad to be useful.
type Runner = ((
  input: unknown,
  options?: Record<string, unknown>
) => Promise<unknown>) & { dispose?: () => Promise<void> };

function post(message: AiResponse, transfer: Transferable[] = []) {
  self.postMessage(message, { transfer });
}

// One loaded model per task. Asking for a different model replaces it.
const loaded = new Map<
  TransformersTask,
  { key: string; runner: Promise<Runner> }
>();

async function loadPipeline(
  task: TransformersTask,
  pipelineTask: PipelineTask,
  model: string,
  options: PipelineOptions = {}
): Promise<Runner> {
  const key = `${model}|${JSON.stringify(options)}`;
  const existing = loaded.get(task);
  if (existing?.key === key) return existing.runner;
  if (existing) {
    loaded.delete(task);
    existing.runner.then((r) => r.dispose?.()).catch(() => {});
  }

  post({ status: "loading", message: `Loading ${model}...` });
  const progress = new DownloadProgress();
  const runner = pipeline(pipelineTask, model, {
    ...options,
    progress_callback: (info: Parameters<DownloadProgress["update"]>[0]) => {
      const summary = progress.update(info);
      if (summary) post({ status: "progress", ...summary });
    },
  }) as unknown as Promise<Runner>;

  loaded.set(task, { key, runner });
  try {
    return await runner;
  } catch (error) {
    loaded.delete(task);
    throw error;
  }
}

function runnerFor(task: TransformersTask): Promise<Runner> {
  const entry = loaded.get(task);
  if (!entry) throw new Error("The model isn't loaded yet.");
  return entry.runner;
}

// --- Audio transcription (Whisper Tiny/Base/Small) ---

const transcription = {
  async load({ model }: TaskTypes["transcription"]["load"]) {
    await loadPipeline("transcription", "automatic-speech-recognition", model);
  },
  async run({ audio, language }: TaskTypes["transcription"]["run"]) {
    const transcriber = await runnerFor("transcription");
    const seconds = audio.length / 16_000;
    post({
      status: "running",
      message: `Transcribing ${seconds.toFixed(1)}s of audio...`,
    });
    const output = (await transcriber(audio, {
      chunk_length_s: 30,
      stride_length_s: 5,
      ...(language ? { language } : {}),
    })) as { text: string };
    return { text: output.text };
  },
};

// --- Captions with word timestamps ---

const CAPTIONING_MODEL = "onnx-community/whisper-base_timestamped";
const CAPTIONING_DEVICE_OPTIONS: Record<Device, PipelineOptions> = {
  webgpu: {
    device: "webgpu",
    dtype: { encoder_model: "fp32", decoder_model_merged: "q4" },
  },
  wasm: { device: "wasm", dtype: "q8" },
};

const captioning = {
  async load({ device }: TaskTypes["captioning"]["load"]) {
    const transcriber = await loadPipeline(
      "captioning",
      "automatic-speech-recognition",
      CAPTIONING_MODEL,
      CAPTIONING_DEVICE_OPTIONS[device]
    );
    if (device === "webgpu") {
      post({
        status: "loading",
        message: "Compiling shaders and warming up the model...",
      });
      await transcriber(new Float32Array(16_000), {
        language: "en",
        task: "transcribe",
      });
    }
  },
  async run({
    audio,
    sourceLanguage,
    targetLanguage,
    task,
  }: TaskTypes["captioning"]["run"]): Promise<CaptioningResult> {
    const transcriber = await runnerFor("captioning");
    post({ status: "running", message: "Generating captions..." });

    // Whisper can only translate into English. For any other target we ask it
    // to transcribe in the target language, which relies on its cross-lingual
    // ability and is less reliable.
    const translateToEnglish = task === "translate" && targetLanguage === "en";
    const actualTask = translateToEnglish ? "translate" : "transcribe";
    const actualLanguage =
      task === "translate" && !translateToEnglish
        ? targetLanguage
        : sourceLanguage;

    const output = (await transcriber(audio, {
      language: actualLanguage,
      task: actualTask,
      return_timestamps: "word",
      chunk_length_s: 30,
    })) as Pick<CaptioningResult, "text" | "chunks">;

    return {
      ...output,
      sourceLanguage,
      targetLanguage,
      task,
      actualTask,
      actualLanguage,
    };
  },
};

// --- Text to speech (SpeechT5) ---

const TTS_MODEL = "Xenova/speecht5_tts";
const SPEAKER_EMBEDDINGS =
  "https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/speaker_embeddings.bin";

const textToSpeech = {
  async load() {
    await loadPipeline("text-to-speech", "text-to-speech", TTS_MODEL);
  },
  async run({ text }: TaskTypes["text-to-speech"]["run"]) {
    const synthesizer = await runnerFor("text-to-speech");
    post({ status: "running", message: "Generating speech..." });
    const output = (await synthesizer(text, {
      speaker_embeddings: SPEAKER_EMBEDDINGS,
    })) as TaskTypes["text-to-speech"]["result"];
    return { audio: output.audio, sampling_rate: output.sampling_rate };
  },
};

// --- Dispatch ---

const handlers = {
  transcription,
  captioning,
  "text-to-speech": textToSpeech,
} as const;

self.addEventListener(
  "message",
  async (event: MessageEvent<AiRequest<TransformersTask>>) => {
    const request = event.data;
    try {
      if (request.type === "load") {
        // Each handler's data type matches its task; TypeScript can't follow
        // that through the lookup, hence the cast.
        await (handlers[request.task].load as (data: unknown) => Promise<void>)(
          request.data
        );
        post({ status: "ready" });
      } else {
        const start = performance.now();
        const result = (await (
          handlers[request.task].run as (data: unknown) => Promise<unknown>
        )(request.data)) as TaskTypes[TransformersTask]["result"];
        const transfer =
          "audio" in result && result.audio instanceof Float32Array
            ? [result.audio.buffer]
            : [];
        post(
          { status: "complete", result, time: performance.now() - start },
          transfer
        );
      }
    } catch (error) {
      console.error(error);
      post({
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
);
