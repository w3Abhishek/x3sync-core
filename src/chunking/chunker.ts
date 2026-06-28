/**
 * Calculates the ideal chunk size based on file size.
 * Formula: chunk_size = clamp(fileSize / 256, 2MB, 16MB)
 * Max 256 chunks per file
 * @param fileSizeBytes Size of the file in bytes.
 * @returns The calculated chunk size in bytes.
 */
export function calculateChunkSize(fileSizeBytes: number): number {
  const MB = 1024 * 1024
  const ideal = fileSizeBytes / 256
  return Math.min(Math.max(ideal, 2 * MB), 16 * MB)
}

/**
 * Generates an array of byte ranges for chunking a file.
 * @param fileSizeBytes Size of the file in bytes.
 * @returns Array of chunk ranges to slice.
 */
export function getChunkRanges(
  fileSizeBytes: number
): Array<{ start: number; end: number; index: number }> {
  const chunkSize = calculateChunkSize(fileSizeBytes)
  const ranges = []
  let start = 0
  let index = 0
  while (start < fileSizeBytes) {
    const end = Math.min(start + chunkSize, fileSizeBytes)
    ranges.push({ start, end, index })
    start = end
    index++
  }
  return ranges
}
