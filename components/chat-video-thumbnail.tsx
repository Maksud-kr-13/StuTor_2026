import { Image as ExpoImage } from "expo-image";
import { createVideoPlayer, type VideoThumbnail } from "expo-video";
import { memo, useEffect, useState, type ReactNode } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

const MAX_CACHED_THUMBNAILS = 24;
const MAX_PENDING_THUMBNAILS = 32;
const FAILED_RETRY_DELAY_MS = 10_000;
const thumbnailCache = new Map<string, VideoThumbnail>();
const thumbnailRequests = new Map<string, Promise<VideoThumbnail | undefined>>();
const failedUntil = new Map<string, number>();
let generationQueue: Promise<void> = Promise.resolve();

async function generateVideoThumbnail(uri: string): Promise<VideoThumbnail | undefined> {
  let player: ReturnType<typeof createVideoPlayer> | undefined;
  try {
    player = createVideoPlayer({ uri });
    await new Promise<void>((resolve, reject) => {
      if (player?.status === "readyToPlay") {
        resolve();
        return;
      }
      if (player?.status === "error") {
        reject(new Error("Video preview could not be loaded."));
        return;
      }
      let settled = false;
      let listener: { remove: () => void } | undefined;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        listener?.remove();
        if (error) reject(error);
        else resolve();
      };
      const timeout = setTimeout(() => finish(new Error("Video preview timed out.")), 12_000);
      listener = player!.addListener("statusChange", ({ status }) => {
        if (status === "readyToPlay") finish();
        else if (status === "error") finish(new Error("Video preview could not be loaded."));
      });
      const currentStatus: string = player!.status;
      if (currentStatus === "readyToPlay") finish();
      else if (currentStatus === "error") finish(new Error("Video preview could not be loaded."));
    });
    const [thumbnail] = await player.generateThumbnailsAsync(0.2, { maxWidth: 480, maxHeight: 360 });
    return thumbnail;
  } catch {
    return undefined;
  } finally {
    try { player?.release(); } catch { /* already released by the native runtime */ }
  }
}

function getVideoThumbnail(key: string, uri: string): Promise<VideoThumbnail | undefined> {
  const cached = thumbnailCache.get(key);
  if (cached) {
    thumbnailCache.delete(key);
    thumbnailCache.set(key, cached);
    return Promise.resolve(cached);
  }
  const pending = thumbnailRequests.get(key);
  if (pending) return pending;
  if ((failedUntil.get(key) || 0) > Date.now() || thumbnailRequests.size >= MAX_PENDING_THUMBNAILS) {
    return Promise.resolve(undefined);
  }

  const request = generationQueue.then(() => generateVideoThumbnail(uri));
  generationQueue = request.then(() => undefined, () => undefined);
  const tracked = request.then((thumbnail) => {
    if (thumbnail) {
      thumbnailCache.set(key, thumbnail);
      while (thumbnailCache.size > MAX_CACHED_THUMBNAILS) {
        const oldestKey = thumbnailCache.keys().next().value;
        if (!oldestKey) break;
        thumbnailCache.delete(oldestKey);
      }
      failedUntil.delete(key);
      return thumbnail;
    }
    failedUntil.delete(key);
    failedUntil.set(key, Date.now() + FAILED_RETRY_DELAY_MS);
    while (failedUntil.size > MAX_CACHED_THUMBNAILS) {
      const oldestKey = failedUntil.keys().next().value;
      if (!oldestKey) break;
      failedUntil.delete(oldestKey);
    }
    return undefined;
  }).finally(() => thumbnailRequests.delete(key));
  thumbnailRequests.set(key, tracked);
  return tracked;
}

export const ChatVideoThumbnail = memo(function ChatVideoThumbnail({
  uri,
  cacheKey,
  style,
  fallback,
}: {
  uri?: string;
  cacheKey?: string;
  style?: StyleProp<ViewStyle>;
  fallback?: ReactNode;
}) {
  const requestKey = cacheKey || uri || "";
  const [result, setResult] = useState<{ key: string; thumbnail?: VideoThumbnail }>();
  const thumbnail = result?.key === requestKey ? result.thumbnail : undefined;

  useEffect(() => {
    if (!uri || Platform.OS === "web") return undefined;
    let active = true;
    setResult(undefined);
    void getVideoThumbnail(requestKey, uri).then((next) => {
      if (active) setResult({ key: requestKey, thumbnail: next });
    });
    return () => { active = false; };
  }, [requestKey, uri]);

  return (
    <View pointerEvents="none" style={[styles.root, style]}>
      {thumbnail ? <ExpoImage source={thumbnail} contentFit="cover" transition={140} style={StyleSheet.absoluteFill} /> : fallback}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { overflow: "hidden" },
});
