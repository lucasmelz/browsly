/** Largest chunk, in characters, sent to the Summarizer API at once. */
export const CHUNK_SIZE = 11640;

/**
 * Splits text into chunks of at most `chunkSize` characters. Where it can, a
 * chunk ends at a sentence end found in its last 200 characters.
 */
export function splitTextIntoChunks(
  text: string,
  chunkSize = CHUNK_SIZE
): string[] {
  const chunks: string[] = [];
  let currentIndex = 0;

  while (currentIndex < text.length) {
    let endIndex = currentIndex + chunkSize;

    if (endIndex < text.length) {
      const searchStart = Math.max(endIndex - 200, currentIndex);
      const window = text.substring(searchStart, endIndex);
      const sentenceEndings = /[.!?]\s+/g;
      let lastMatch: RegExpExecArray | null = null;
      let match: RegExpExecArray | null;
      while ((match = sentenceEndings.exec(window)) !== null) {
        lastMatch = match;
      }
      if (lastMatch) {
        endIndex = searchStart + lastMatch.index + lastMatch[0].length;
      }
    }

    chunks.push(text.substring(currentIndex, endIndex).trim());
    currentIndex = endIndex;
  }

  return chunks.filter((chunk) => chunk.length > 0);
}
