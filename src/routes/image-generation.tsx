import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Dices,
  Download,
  ImagePlus,
  Loader2,
  Shuffle,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import Progress from "@/components/Progress";
import { RequirementsTooltip } from "@/components/RequirementsTooltip";
import { createAiWorker, type AiWorker } from "@/lib/ai/client";
import type { GeneratedImage } from "@/lib/ai/protocol";
import { cn } from "@/lib/utils";
import { pngDataUrl } from "@/utils/data-url";

export const Route = createFileRoute("/image-generation")({
  component: RouteComponent,
});

const MODELS = [
  {
    id: "prism-ml/bonsai-image-ternary-4B-mlx-2bit",
    name: "Bonsai Image Ternary 4B",
    size: "3.9 GB",
    description: "Recommended: better image quality and prompt following.",
  },
  {
    id: "prism-ml/bonsai-image-binary-4B-mlx-1bit",
    name: "Bonsai Image 1-bit 4B",
    size: "3.4 GB",
    description: "Smaller, for devices with less memory.",
  },
];

const ASPECT_RATIOS = [
  { label: "1:1", width: 1, height: 1 },
  { label: "4:3", width: 4, height: 3 },
  { label: "3:4", width: 3, height: 4 },
  { label: "16:9", width: 16, height: 9 },
  { label: "9:16", width: 9, height: 16 },
];

const SIZES = [
  { label: "Small", longSide: 512 },
  { label: "Medium", longSide: 768 },
  { label: "Large", longSide: 1024 },
];

const EXAMPLE_PROMPTS = [
  "A bonsai tree in a quiet ceramic studio, soft morning light, shallow depth of field",
  "A red fox curled beneath paper lanterns, ink wash style, gentle shadows",
  "A glass terrarium city at night, miniature streets, glowing storefronts",
  "A small wooden cabin on a moss-covered cliff, drifting fog, dawn light",
  "A vintage typewriter on a sunlit desk, dust in the air, faded Polaroid look",
  "A heron standing in shallow water at sunrise, mist on the lake, fine art photography",
  "A miniature library inside a hollow tree, warm candlelight, storybook illustration",
];

const MAX_SEED = 2_147_483_647;

const requirements = [
  {
    type: "Hardware",
    description:
      "A GPU with WebGPU support and a few gigabytes of free memory. The page checks your GPU before downloading the model.",
  },
  {
    type: "Browser",
    description:
      "A browser with WebGPU, such as a recent Chrome or Edge on a desktop computer.",
  },
  {
    type: "Network",
    description:
      "A stable internet connection to download the model the first time (approx. 3.9 GB for Ternary or 3.4 GB for 1-bit). The browser then keeps it, so later visits load from your disk.",
  },
  {
    type: "API/Model",
    description:
      "Bonsai Image 4B by PrismML, a compressed FLUX.2 Klein model, run with Diffusers.js on WebGPU.",
  },
];

/** Width and height for an aspect ratio, as multiples of 16 (the model's step). */
function dimensions(
  ratio: (typeof ASPECT_RATIOS)[number],
  longSide: number
): { width: number; height: number } {
  const snap = (n: number) => Math.max(256, Math.round(n / 16) * 16);
  return ratio.width >= ratio.height
    ? { width: longSide, height: snap((longSide * ratio.height) / ratio.width) }
    : {
        width: snap((longSide * ratio.width) / ratio.height),
        height: longSide,
      };
}

const randomSeed = () => Math.floor(Math.random() * MAX_SEED);

interface ResultImage extends Omit<GeneratedImage, "png"> {
  id: number;
  /** A data: URL of the PNG, for display and download. */
  url: string;
  time: number;
}

function RouteComponent() {
  const [selectedModel, setSelectedModel] = useState(MODELS[0].id);
  const [loadedModel, setLoadedModel] = useState<string | null>(null);
  const [modelStatus, setModelStatus] = useState<
    "unloaded" | "loading" | "ready"
  >("unloaded");
  const [progress, setProgress] = useState({ message: "", percentage: 0 });
  const [error, setError] = useState<string | null>(null);

  const [prompt, setPrompt] = useState(EXAMPLE_PROMPTS[0]);
  const [aspectRatio, setAspectRatio] = useState(ASPECT_RATIOS[0]);
  const [size, setSize] = useState(SIZES[0]);
  const [steps, setSteps] = useState(4);
  const [seed, setSeed] = useState("");

  const [generating, setGenerating] = useState(false);
  const [generation, setGeneration] = useState({
    message: "",
    percentage: 0,
  });
  const [results, setResults] = useState<ResultImage[]>([]);

  const worker = useRef<AiWorker<"image-generation"> | null>(null);
  const nextId = useRef(0);

  useEffect(() => {
    const aiWorker = createAiWorker("image-generation");
    worker.current = aiWorker;

    const stopListening = aiWorker.listen((message) => {
      switch (message.status) {
        case "loading":
          setProgress((prev) => ({ ...prev, message: message.message }));
          break;
        case "progress":
          setProgress(message);
          break;
        case "ready":
          setModelStatus("ready");
          break;
        case "running":
          setGeneration((prev) => ({
            message: message.message,
            percentage: message.percentage ?? prev.percentage,
          }));
          break;
        case "complete": {
          const { png, ...details } = message.result;
          const result = {
            ...details,
            id: nextId.current++,
            url: pngDataUrl(png),
            time: message.time,
          };
          setResults((prev) => [result, ...prev]);
          setGenerating(false);
          break;
        }
        case "error":
          setError(message.error);
          setGenerating(false);
          // A failed load leaves nothing loaded; a failed generation keeps
          // the model, so the user can try again.
          setModelStatus((prev) => (prev === "loading" ? "unloaded" : prev));
          break;
      }
    });

    return () => {
      stopListening();
      aiWorker.terminate();
      worker.current = null;
    };
  }, []);

  const isModelReady = modelStatus === "ready" && loadedModel === selectedModel;
  const { width, height } = dimensions(aspectRatio, size.longSide);

  const handleLoad = () => {
    setError(null);
    setProgress({ message: "Starting...", percentage: 0 });
    setModelStatus("loading");
    setLoadedModel(selectedModel);
    worker.current?.send({
      task: "image-generation",
      type: "load",
      data: { model: selectedModel },
    });
  };

  const handleGenerate = () => {
    if (!isModelReady || generating || !prompt.trim()) return;
    const parsedSeed = Number.parseInt(seed, 10);
    setError(null);
    setGenerating(true);
    setGeneration({ message: "Starting...", percentage: 0 });
    worker.current?.send({
      task: "image-generation",
      type: "run",
      data: {
        prompt: prompt.trim(),
        width,
        height,
        steps,
        seed: Number.isNaN(parsedSeed) ? randomSeed() : parsedSeed,
      },
    });
  };

  const handleExample = () => {
    const others = EXAMPLE_PROMPTS.filter((p) => p !== prompt);
    setPrompt(others[Math.floor(Math.random() * others.length)]);
  };

  const currentModel = MODELS.find((m) => m.id === selectedModel)!;
  const busy = modelStatus === "loading" || generating;

  return (
    <div className="max-w-4xl mx-auto p-6 text-center relative">
      <div className="text-center flex justify-center items-center flex-col gap-2 mb-8">
        <h1 className="text-2xl font-bold">Image Generation</h1>
        <h2 className="text-xl font-semibold mb-2 text-muted-foreground">
          Describe an image and generate it on your own GPU, without sending
          anything to a server.
        </h2>
        <RequirementsTooltip requirements={requirements} />
      </div>

      <div className="grid w-full gap-4 text-left">
        {/* Model */}
        <div className="grid gap-2">
          <Label>Model</Label>
          <div className="flex flex-col sm:flex-row gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild disabled={busy}>
                <Button
                  variant="outline"
                  className="flex-1 min-w-0 justify-between"
                >
                  <span className="truncate">
                    {currentModel.name} ({currentModel.size})
                  </span>
                  <ChevronDown className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-[--radix-dropdown-menu-trigger-width]">
                {MODELS.map((model) => (
                  <DropdownMenuItem
                    key={model.id}
                    onSelect={() => setSelectedModel(model.id)}
                    className="flex flex-col items-start gap-0.5"
                  >
                    <span className="font-medium">
                      {model.name} ({model.size})
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {model.description}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              onClick={handleLoad}
              disabled={busy || isModelReady}
              className="sm:w-40"
            >
              {modelStatus === "loading" ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Loading...
                </>
              ) : isModelReady ? (
                "Model ready"
              ) : (
                "Load model"
              )}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {currentModel.description} Downloaded once, then loaded from your
            browser's cache.
          </p>
          {modelStatus === "loading" && (
            <Progress
              text={progress.message}
              percentage={progress.percentage}
            />
          )}
        </div>

        {/* Prompt */}
        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="prompt">Prompt</Label>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleExample}
              disabled={generating}
            >
              <Dices className="w-4 h-4 mr-1" />
              Try an example
            </Button>
          </div>
          <Textarea
            id="prompt"
            placeholder="Describe the image you want..."
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                handleGenerate();
              }
            }}
            className="min-h-[100px]"
            disabled={generating}
          />
        </div>

        {/* Settings */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="grid gap-2 content-start">
            <Label>Aspect ratio</Label>
            <div className="flex flex-wrap gap-2">
              {ASPECT_RATIOS.map((ratio) => (
                <Button
                  key={ratio.label}
                  variant="outline"
                  size="sm"
                  disabled={generating}
                  aria-pressed={ratio === aspectRatio}
                  onClick={() => setAspectRatio(ratio)}
                  className={cn(
                    "min-w-14",
                    ratio === aspectRatio &&
                      "border-[#FF7F50] text-[#FF7F50] hover:text-[#FF7F50]"
                  )}
                >
                  {ratio.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-2 content-start">
            <Label>Size</Label>
            <div className="flex flex-wrap gap-2">
              {SIZES.map((option) => (
                <Button
                  key={option.label}
                  variant="outline"
                  size="sm"
                  disabled={generating}
                  aria-pressed={option === size}
                  onClick={() => setSize(option)}
                  className={cn(
                    "min-w-20",
                    option === size &&
                      "border-[#FF7F50] text-[#FF7F50] hover:text-[#FF7F50]"
                  )}
                >
                  {option.label}
                </Button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              {width} × {height} pixels. Larger images take longer and need more
              GPU memory.
            </p>
          </div>

          <div className="grid gap-2 content-start">
            <div className="flex justify-between">
              <Label htmlFor="steps">Steps</Label>
              <span className="text-sm font-medium tabular-nums">{steps}</span>
            </div>
            <input
              id="steps"
              type="range"
              min={1}
              max={16}
              value={steps}
              disabled={generating}
              onChange={(e) => setSteps(Number(e.target.value))}
              className="w-full accent-[#FF7F50] disabled:opacity-50"
            />
            <p className="text-sm text-muted-foreground">
              The model is tuned for 4 steps. More steps are slower and rarely
              look better.
            </p>
          </div>

          <div className="grid gap-2 content-start">
            <Label htmlFor="seed">Seed</Label>
            <div className="flex gap-2">
              <Input
                id="seed"
                inputMode="numeric"
                placeholder="Random"
                value={seed}
                disabled={generating}
                onChange={(e) =>
                  setSeed(e.target.value.replace(/\D/g, "").slice(0, 10))
                }
              />
              <Button
                variant="outline"
                size="icon"
                disabled={generating}
                onClick={() => setSeed(String(randomSeed()))}
                aria-label="Pick a random seed"
                title="Pick a random seed"
              >
                <Shuffle className="w-4 h-4" />
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              The same prompt, settings and seed give the same image. Leave it
              empty for a new one each time.
            </p>
          </div>
        </div>

        {error && (
          <p className="p-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md">
            {error}
          </p>
        )}

        <div className="flex flex-col items-center gap-3 mt-2">
          <Button
            onClick={handleGenerate}
            disabled={!isModelReady || generating || !prompt.trim()}
            className="w-full sm:w-auto sm:min-w-48"
          >
            {generating ? (
              <Loader2 className="w-5 h-5 mr-2 animate-spin" />
            ) : (
              <ImagePlus className="w-5 h-5 mr-2" />
            )}
            {generating ? "Generating..." : "Generate"}
          </Button>
          {!isModelReady && modelStatus !== "loading" && (
            <p className="text-sm text-muted-foreground">
              Load the model to start generating.
            </p>
          )}
          {generating && (
            <div className="w-full">
              <Progress
                text={generation.message}
                percentage={generation.percentage}
              />
            </div>
          )}
        </div>
      </div>

      {results.length > 0 && (
        <section className="mt-10 text-left">
          <h3 className="text-lg font-semibold mb-4">Your images</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {results.map((result) => (
              <figure
                key={result.id}
                className="flex flex-col gap-2 rounded-lg border p-3"
              >
                <img
                  src={result.url}
                  alt={result.prompt}
                  width={result.width}
                  height={result.height}
                  className="w-full h-auto rounded-md bg-muted"
                />
                <figcaption className="flex flex-col gap-2">
                  <p className="text-sm line-clamp-3">{result.prompt}</p>
                  <p className="text-xs text-muted-foreground">
                    {result.width} × {result.height} · {result.steps} steps ·
                    seed {result.seed} · {(result.time / 1000).toFixed(1)}s
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" asChild>
                      <a
                        href={result.url}
                        download={`browsly-image-${result.seed}.png`}
                      >
                        <Download className="w-4 h-4 mr-1" />
                        Download
                      </a>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={generating}
                      onClick={() => setSeed(String(result.seed))}
                    >
                      Reuse seed
                    </Button>
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
