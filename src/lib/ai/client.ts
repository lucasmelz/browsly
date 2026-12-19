import type { AiRequest, AiResponse, AiTask } from "./protocol";

export interface AiWorker<T extends AiTask> {
  /** Sends a request. Audio is copied, so the caller can keep using it. */
  send(request: AiRequest<T>): void;
  /** Subscribes to responses; returns a function that unsubscribes. */
  listen(handler: (response: AiResponse<T>) => void): () => void;
  terminate(): void;
}

// Vite only bundles a worker whose `new Worker(new URL(...))` is written out
// in full, so each file gets its own expression.
function startWorker(task: AiTask): Worker {
  return task === "image-generation"
    ? new Worker(new URL("./image-worker.ts", import.meta.url), {
        type: "module",
      })
    : new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
}

/** Starts a worker for one task, speaking the protocol in ./protocol.ts. */
export function createAiWorker<T extends AiTask>(task: T): AiWorker<T> {
  const worker = startWorker(task);

  return {
    send(request) {
      worker.postMessage(request);
    },
    listen(handler) {
      const onMessage = (e: MessageEvent<AiResponse<T>>) => handler(e.data);
      const onError = (e: ErrorEvent) =>
        handler({
          status: "error",
          error: e.message || "The AI worker crashed.",
        });
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      return () => {
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
      };
    },
    terminate() {
      worker.terminate();
    },
  };
}
