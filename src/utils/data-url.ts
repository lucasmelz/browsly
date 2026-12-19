/**
 * A `data:` URL for PNG bytes. Used instead of a Blob URL because a Blob can
 * fail to load while the browser's Blob storage is full, as it can be when a
 * model of several gigabytes is loaded.
 */
export function pngDataUrl(png: Uint8Array): string {
  // String.fromCharCode takes its bytes as arguments, so convert in chunks to
  // stay under the engine's argument limit.
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < png.length; i += CHUNK) {
    binary += String.fromCharCode(...png.subarray(i, i + CHUNK));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}
