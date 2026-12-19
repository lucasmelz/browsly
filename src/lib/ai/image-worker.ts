// The Web Worker behind image generation. It runs the Bonsai Image models
// (compressed FLUX.2 Klein 4B) with Diffusers.js on WebGPU, and speaks the
// same protocol as ./worker.ts. It is a separate worker so that the pages
// using Transformers.js don't load Diffusers.js, and the other way round.

import { Flux2KleinPipeline, Generator } from "@huggingface/diffusers";
import { ImageLoadProgress } from "./image-load-progress";
import type {
  AiRequest,
  AiResponse,
  GeneratedImage,
  TaskTypes,
} from "./protocol";

type Task = "image-generation";

function post(message: AiResponse<Task>, transfer: Transferable[] = []) {
  self.postMessage(message, { transfer });
}

// Expected download per component, in bytes, until each reports its size.
const TEXT_ENCODER_BYTES = 2_279e6;
const VAE_BYTES = 168e6;
const TRANSFORMER_BYTES: Record<string, number> = {
  "prism-ml/bonsai-image-ternary-4B-mlx-2bit": 1_425e6,
  "prism-ml/bonsai-image-binary-4B-mlx-1bit": 965e6,
};

const ENCODING_MESSAGE = "Reading your prompt...";
const DECODING_MESSAGE = "Decoding the image...";

// One model at a time: they take gigabytes of GPU memory.
let current: { model: string; pipe: Promise<Flux2KleinPipeline> } | null = null;

async function load({ model }: TaskTypes[Task]["load"]) {
  if (current?.model === model) {
    await current.pipe;
    return;
  }
  if (current) {
    const previous = current.pipe;
    current = null;
    post({ status: "loading", message: "Freeing the previous model..." });
    await previous.then((pipe) => pipe.dispose()).catch(() => {});
  }

  if (!("gpu" in navigator) || !navigator.gpu) {
    throw new Error(
      "WebGPU isn't available in this browser. Try a recent version of Chrome or Edge on a desktop computer."
    );
  }

  post({
    status: "loading",
    message: "Checking that your GPU can run the model...",
  });
  const { ok, reason } = await Flux2KleinPipeline.checkAvailability(model);
  if (!ok) {
    throw new Error(reason ?? "Your device can't run this model.");
  }

  post({ status: "loading", message: `Loading ${model}...` });
  const progress = new ImageLoadProgress({
    text_encoder: TEXT_ENCODER_BYTES,
    transformer: TRANSFORMER_BYTES[model] ?? 1_425e6,
    vae: VAE_BYTES,
  });
  const pipe = Flux2KleinPipeline.from_pretrained(model, {
    progress_callback: (event) => {
      const summary = progress.update(event);
      if (summary) post({ status: "progress", ...summary });
    },
  });
  current = { model, pipe };
  try {
    await pipe;
  } catch (error) {
    if (current?.pipe === pipe) current = null;
    throw error;
  }
}

async function run(request: TaskTypes[Task]["run"]): Promise<GeneratedImage> {
  if (!current) throw new Error("The model isn't loaded yet.");
  const { model } = current;
  const pipe = await current.pipe;

  const { prompt, width, height, steps, seed } = request;
  post({ status: "running", message: "Starting...", percentage: 0 });
  const { images } = await pipe({
    prompt,
    width,
    height,
    num_inference_steps: steps,
    generator: new Generator().manual_seed(seed),
    progress_callback: (stage, step, total) => {
      // Only these events are shown: the other stages' events don't arrive
      // in the order the work happens (the decoder reports before the first
      // step), so the end of the last step stands for "decoding".
      if (stage === "denoise" && step !== undefined && total) {
        post({
          status: "running",
          message: step < total ? `Step ${step} of ${total}` : DECODING_MESSAGE,
          percentage: (100 * step) / total,
        });
      } else if (stage === "text_encoder") {
        post({ status: "running", message: ENCODING_MESSAGE });
      }
    },
  });

  return { ...request, png: images[0].png(), model };
}

self.addEventListener(
  "message",
  async (event: MessageEvent<AiRequest<Task>>) => {
    const request = event.data;
    try {
      if (request.type === "load") {
        await load(request.data);
        post({ status: "ready" });
      } else {
        const start = performance.now();
        const result = await run(request.data);
        post({ status: "complete", result, time: performance.now() - start }, [
          result.png.buffer,
        ]);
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
