export const NATIVE_GAME_BINARY_SIZES = {
  "index.wasm": 39_514_754,
  "index.pck": 11_693_588,
} as const;

export const NATIVE_GAME_CACHE_FILE_SIZES = {
  "index.html": 45_736,
  "index.js": 279_934,
  "index.audio.worklet.js": 7_298,
  "index.audio.position.worklet.js": 2_973,
  "index.icon.png": 5_700,
  "index.apple-touch-icon.png": 11_944,
  ...NATIVE_GAME_BINARY_SIZES,
} as const;

export const MAX_OLD_NATIVE_GAME_CACHES = 2;
const APP_GAME_CACHE_PREFIX = "skybreak-game-";

export function oldNativeGameCachesToPrune(
  directoryNames: string[],
  currentVersion: string,
  keepOld = MAX_OLD_NATIVE_GAME_CACHES,
): string[] {
  const oldOwnedCaches = directoryNames
    .filter((name) => name.startsWith(APP_GAME_CACHE_PREFIX) && name !== currentVersion)
    .sort()
    .reverse();
  return oldOwnedCaches.slice(Math.max(0, keepOld));
}

export function isCompleteNativeBinary(
  actualSize: number | undefined,
  expectedSize: number,
): boolean {
  return (
    typeof actualSize === "number" &&
    Number.isSafeInteger(actualSize) &&
    Number.isSafeInteger(expectedSize) &&
    expectedSize > 0 &&
    actualSize === expectedSize
  );
}

export function isCompleteNativeGameCache(
  fileSizes: Record<string, number | undefined>,
): boolean {
  return Object.entries(NATIVE_GAME_CACHE_FILE_SIZES).every(([fileName, expectedSize]) =>
    isCompleteNativeBinary(fileSizes[fileName], expectedSize),
  );
}
