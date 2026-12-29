import { Asset } from "expo-asset";
import { File, FileMode } from "expo-file-system";
import * as FileSystem from "expo-file-system/legacy";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";

import { BUNDLED_GAME_FILES, GAME_BUNDLE_VERSION } from "./gameFiles";
import {
  isCompleteNativeBinary,
  isCompleteNativeGameCache,
  NATIVE_GAME_BINARY_SIZES,
  NATIVE_GAME_CACHE_FILE_SIZES,
  oldNativeGameCachesToPrune,
} from "./gameCache";
import { getSkybreakLetterboxInsets } from "./gameLayout";

type SkybreakGameProps = {
  /** Optional URL when a host app serves the game from its own secure origin. */
  sourceUri?: string;
  onExit?: () => void;
};

const preparedGameCache = new Map<string, Promise<{ htmlUri: string; directoryUri: string }>>();
// The first native launch copies and assembles about 51 MB of bundled game
// data. Allow slower phones enough time, while still failing a genuinely stuck
// WebView instead of leaving an endless spinner.
const GAME_LOAD_TIMEOUT_MS = 120_000;
const BUNDLE_COPY_CONCURRENCY = 2;

async function pruneOldGameCaches(root: string) {
  const names = await FileSystem.readDirectoryAsync(root).catch(() => []);
  const oldCaches = oldNativeGameCachesToPrune(names, GAME_BUNDLE_VERSION);
  await Promise.all(oldCaches.map((name) =>
    FileSystem.deleteAsync(`${root}${name}`, { idempotent: true }).catch(() => undefined),
  ));
}

const nativeBinaryGroups = [
  {
    output: "index.wasm",
    parts: "index.wasm.part-",
    expectedSize: NATIVE_GAME_BINARY_SIZES["index.wasm"],
  },
  {
    output: "index.pck",
    parts: "index.pck.part-",
    expectedSize: NATIVE_GAME_BINARY_SIZES["index.pck"],
  },
] as const;

async function assembleNativeBinary(
  directoryUri: string,
  group: (typeof nativeBinaryGroups)[number],
) {
  const { output, parts, expectedSize } = group;
  const target = new File(directoryUri, output);
  if (target.exists && isCompleteNativeBinary(target.size, expectedSize)) return;
  if (target.exists) target.delete();
  const names = BUNDLED_GAME_FILES
    .map((file) => file.fileName)
    .filter((fileName) => fileName.startsWith(parts))
    .sort();
  const chunks = names.map((fileName) => new File(directoryUri, fileName));
  const sourceSize = chunks.reduce((total, chunk) => total + chunk.size, 0);
  if (!chunks.length || !isCompleteNativeBinary(sourceSize, expectedSize)) {
    throw new Error(`The bundled Skystrike ${output} parts are incomplete.`);
  }
  target.create({ intermediates: true, overwrite: true });
  const handle = target.open(FileMode.WriteOnly);
  try {
    // Stream one chunk at a time; the full payload must not be duplicated in
    // JS memory on lower-memory installed devices.
    for (const chunk of chunks) handle.writeBytes(await chunk.bytes());
  } finally {
    handle.close();
  }
  if (!isCompleteNativeBinary(target.size, expectedSize)) {
    target.delete();
    throw new Error(`The bundled Skystrike ${output} could not be assembled completely.`);
  }
}

function prepareBundledGame(): Promise<{ htmlUri: string; directoryUri: string }> {
  const root = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
  if (!root) {
    return Promise.reject(new Error("This platform does not expose a local file directory."));
  }

  const directoryUri = `${root}${GAME_BUNDLE_VERSION}/`;
  const cached = preparedGameCache.get(directoryUri);
  if (cached) return cached;
  const preparation = (async () => {
    const directory = await FileSystem.getInfoAsync(directoryUri);
    if (!directory.exists) await FileSystem.makeDirectoryAsync(directoryUri, { intermediates: true });
    const cachedFiles = await Promise.all(
      Object.keys(NATIVE_GAME_CACHE_FILE_SIZES).map(async (fileName) => {
        const info = await FileSystem.getInfoAsync(`${directoryUri}${fileName}`);
        return [fileName, info.exists && "size" in info ? info.size : undefined] as const;
      }),
    );
    const cachedSizes = Object.fromEntries(cachedFiles);
    if (isCompleteNativeGameCache(cachedSizes)) {
      await pruneOldGameCaches(root);
      return { htmlUri: `${directoryUri}index.html`, directoryUri };
    }

    const stageFile = async (file: (typeof BUNDLED_GAME_FILES)[number]) => {
      const destination = `${directoryUri}${file.fileName}`;
      const existing = await FileSystem.getInfoAsync(destination);
      const asset = await Asset.fromModule(file.moduleId).downloadAsync();
      if (!asset.localUri) throw new Error(`The bundled game resource ${file.fileName} could not be loaded.`);
      const source = await FileSystem.getInfoAsync(asset.localUri);
      if (existing.exists && "size" in existing && source.exists && "size" in source && existing.size && source.size && existing.size === source.size) return;
      if (existing.exists) await FileSystem.deleteAsync(destination, { idempotent: true });
      await FileSystem.copyAsync({ from: asset.localUri, to: destination });
      const staged = await FileSystem.getInfoAsync(destination);
      if (!staged.exists || !("size" in staged) || !staged.size) {
        throw new Error(`The bundled game resource ${file.fileName} could not be staged.`);
      }
    };
    // A small fixed pool avoids the old all-at-once memory/I/O spike while
    // keeping first launch substantially faster than fully serial copying.
    for (let offset = 0; offset < BUNDLED_GAME_FILES.length; offset += BUNDLE_COPY_CONCURRENCY) {
      await Promise.all(BUNDLED_GAME_FILES.slice(offset, offset + BUNDLE_COPY_CONCURRENCY).map(stageFile));
    }
    for (const group of nativeBinaryGroups) await assembleNativeBinary(directoryUri, group);
    const html = await FileSystem.getInfoAsync(`${directoryUri}index.html`);
    const wasm = await FileSystem.getInfoAsync(`${directoryUri}index.wasm`);
    const pck = await FileSystem.getInfoAsync(`${directoryUri}index.pck`);
    if (!html.exists || !wasm.exists || !pck.exists || !html.size || !wasm.size || !pck.size) {
      throw new Error("The bundled Skystrike files are incomplete.");
    }
    const stagedFiles = await Promise.all(
      Object.keys(NATIVE_GAME_CACHE_FILE_SIZES).map(async (fileName) => {
        const info = await FileSystem.getInfoAsync(`${directoryUri}${fileName}`);
        return [fileName, info.exists && "size" in info ? info.size : undefined] as const;
      }),
    );
    if (!isCompleteNativeGameCache(Object.fromEntries(stagedFiles))) {
      throw new Error("The bundled Skystrike cache failed verification.");
    }
    await pruneOldGameCaches(root);
    return { htmlUri: `${directoryUri}index.html`, directoryUri };
  })();
  preparedGameCache.set(directoryUri, preparation);
  preparation.catch(async () => {
    preparedGameCache.delete(directoryUri);
    await Promise.all(nativeBinaryGroups.map(({ output }) => FileSystem.deleteAsync(`${directoryUri}${output}`, { idempotent: true }).catch(() => undefined)));
  });
  return preparation;
}

export function warmSkybreakBundle(): void {
  void prepareBundledGame().catch(() => undefined);
}

export default function SkybreakGame({ sourceUri, onExit }: SkybreakGameProps) {
  const [gameUri, setGameUri] = useState<string | null>(sourceUri ?? null);
  const [readAccessUri, setReadAccessUri] = useState<string | undefined>();
  const [loading, setLoading] = useState(!sourceUri);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const letterbox = getSkybreakLetterboxInsets(frameSize.width, frameSize.height);

  useEffect(() => {
    // Bundle staging can copy and assemble roughly 51 MB on a first install;
    // the WebView timeout must not expire before there is a page to load.
    if (!loading || !gameUri) return;
    const timeout = setTimeout(() => {
      setLoadFailed(true);
      setLoading(false);
    }, GAME_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [attempt, gameUri, loading]);

  useEffect(() => {
    let active = true;
    setLoadFailed(false);
    setLoading(true);

    if (sourceUri) {
      setGameUri(sourceUri);
      setReadAccessUri(undefined);
      return () => {
        active = false;
      };
    }

    setGameUri(null);
    prepareBundledGame()
      .then(({ htmlUri, directoryUri }) => {
        if (!active) return;
        setReadAccessUri(directoryUri);
        setGameUri(htmlUri);
      })
      .catch(() => {
        if (!active) return;
        setLoadFailed(true);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [sourceUri, attempt]);

  const retry = () => {
    if (!sourceUri) {
      const root = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
      if (root) preparedGameCache.delete(`${root}${GAME_BUNDLE_VERSION}/`);
    }
    setGameUri(null);
    setLoadFailed(false);
    setLoading(true);
    setAttempt((value) => value + 1);
  };

  return (
    <View
      style={styles.screen}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setFrameSize((current) => current.width === width && current.height === height ? current : { width, height });
      }}
    >
      {gameUri && !loadFailed ? (
        <WebView
          key={gameUri}
          source={{ uri: gameUri }}
          style={styles.webView}
          originWhitelist={["*"]}
          cacheEnabled
          cacheMode="LOAD_CACHE_ELSE_NETWORK"
          javaScriptEnabled
          domStorageEnabled
          allowFileAccess
          allowFileAccessFromFileURLs
          allowUniversalAccessFromFileURLs
          allowingReadAccessToURL={readAccessUri}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          scrollEnabled={false}
          bounces={false}
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => {
            // A local HTML load only means the document arrived; Godot may
            // still be downloading, compiling WASM, or initializing gameplay.
            if (sourceUri) setLoading(false);
          }}
          onMessage={(event) => {
            const message = event.nativeEvent.data;
            if (message === "stutor:exit") onExit?.();
            if (message === "stutor:game-ready") {
              setLoadFailed(false);
              setLoading(false);
            }
            if (message === "stutor:game-error") {
              setLoadFailed(true);
              setLoading(false);
            }
          }}
          onError={() => {
            setLoadFailed(true);
            setLoading(false);
          }}
        />
      ) : null}

      {letterbox.top > 0 ? <LetterboxBand edge="top" size={letterbox.top} /> : null}
      {letterbox.bottom > 0 ? <LetterboxBand edge="bottom" size={letterbox.bottom} /> : null}
      {letterbox.left > 0 ? <LetterboxBand edge="left" size={letterbox.left} /> : null}
      {letterbox.right > 0 ? <LetterboxBand edge="right" size={letterbox.right} /> : null}

      {loading && !loadFailed && (!gameUri || Boolean(sourceUri)) ? (
        <View style={styles.loading} pointerEvents="none">
          <View style={styles.loadingMark} />
          <ActivityIndicator color="#0A7EA4" size="large" />
          <Text style={styles.loadingTitle}>STUTOR BONUS ARCADE</Text>
          <Text style={styles.loadingCopy}>Preparing the flight package</Text>
        </View>
      ) : null}

      {loadFailed ? (
        <View style={styles.errorPanel}>
          <View style={styles.errorMark} />
          <Text style={styles.errorEyebrow}>FLIGHT SYSTEM / OFFLINE</Text>
          <Text style={styles.errorTitle}>Game unavailable</Text>
          <Text style={styles.errorCopy}>
            {sourceUri ? "The game host could not be opened. Check the connection and retry." : "The bundled offline game files could not be opened. Retry rechecks them; no URL or internet connection is required."}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try loading the game again"
            onPress={retry}
            style={({ pressed }) => [styles.retryButton, pressed && styles.retryPressed]}
          >
            <Text style={styles.retryLabel}>RETRY</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function LetterboxBand({ edge, size }: { edge: "top" | "bottom" | "left" | "right"; size: number }) {
  const horizontal = edge === "top" || edge === "bottom";
  return (
    <View
      pointerEvents="none"
      style={[
        styles.letterboxBand,
        horizontal ? styles.horizontalBand : styles.verticalBand,
        edge === "top" ? styles.topBand : null,
        edge === "bottom" ? styles.bottomBand : null,
        edge === "left" ? styles.leftBand : null,
        edge === "right" ? styles.rightBand : null,
        horizontal ? { height: size } : { width: size },
      ]}
    >
      <View style={styles.bandRule} />
      <View style={styles.bandLockup}>
        <View style={styles.bandMark} />
        <Text style={styles.bandLabel}>STUTOR BONUS ARCADE</Text>
        <Text style={styles.bandCaption}>SKYSTRIKE · FLIGHT DECK</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, backgroundColor: "#0B0D0F" },
  webView: { flex: 1, backgroundColor: "#0B0D0F" },
  letterboxBand: { position: "absolute", zIndex: 2, backgroundColor: "#101B24", alignItems: "center", justifyContent: "center", overflow: "hidden", borderColor: "#203642" },
  horizontalBand: { left: 0, right: 0 },
  verticalBand: { top: 0, bottom: 0 },
  topBand: { top: 0, borderBottomWidth: 1 },
  bottomBand: { bottom: 0, borderTopWidth: 1 },
  leftBand: { left: 0, borderRightWidth: 1 },
  rightBand: { right: 0, borderLeftWidth: 1 },
  bandRule: { position: "absolute", left: 24, right: 24, height: 1, backgroundColor: "#0A7EA4", opacity: 0.45 },
  bandLockup: { alignItems: "center", gap: 5 },
  bandMark: { width: 42, height: 3, borderRadius: 2, backgroundColor: "#B8CF5D" },
  bandLabel: { color: "#B9C8D1", fontSize: 9, fontWeight: "900", letterSpacing: 2.2 },
  bandCaption: { color: "#718794", fontSize: 8, fontWeight: "800", letterSpacing: 2 },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0B0D0F",
    gap: 13,
  },
  loadingMark: {
    position: "absolute",
    top: "24%",
    width: 84,
    height: 2,
    backgroundColor: "#B8CF5D",
    opacity: 0.9,
  },
  loadingTitle: {
    color: "#F1F4F7",
    fontSize: 21,
    fontWeight: "800",
    letterSpacing: 4,
    marginTop: 12,
  },
  loadingCopy: { color: "#AAB4BF", fontSize: 13, letterSpacing: 1 },
  errorPanel: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    backgroundColor: "#0B0D0F",
  },
  errorMark: { width: 56, height: 3, backgroundColor: "#B8CF5D", marginBottom: 24 },
  errorEyebrow: { color: "#0A7EA4", fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  errorTitle: { color: "#F1F4F7", fontSize: 28, fontWeight: "800", marginTop: 12 },
  errorCopy: {
    color: "#AAB4BF",
    fontSize: 15,
    lineHeight: 23,
    textAlign: "center",
    marginTop: 12,
    marginBottom: 24,
  },
  retryButton: {
    minWidth: 176,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderColor: "#0A7EA4",
    borderWidth: 1,
    backgroundColor: "#1D2126",
  },
  retryPressed: { opacity: 0.78, transform: [{ scale: 0.98 }] },
  retryLabel: { color: "#F1F4F7", fontSize: 15, fontWeight: "800", letterSpacing: 2 },
});
