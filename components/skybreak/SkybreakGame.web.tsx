import React from "react";
import { StyleSheet, View } from "react-native";
type SkybreakGameProps = {
  /** Relative URL to the exported game, or a host app's secure game URL. */
  sourceUri?: string;
  onExit?: () => void;
};
let warmupPromise: Promise<void> | null = null;
export function warmSkybreakBundle(sourceUri = "/skybreak-game/index.html"): void {
  if (typeof window === "undefined" || warmupPromise) return;
  warmupPromise = fetch(sourceUri, { cache: "force-cache" })
    .then((response) => response.ok ? response.text() : "")
    .then((html) => {
      const files = Array.from(new Set(html.match(/index\.(?:wasm|pck)\.part-\d+\.(?:wasm|pck)/g) || []));
      return Promise.all(files.map((file) => fetch(`/skybreak-game/${file}`, { cache: "force-cache" }).then(() => undefined))).then(() => undefined);
    })
    .catch(() => undefined);
}
export default function SkybreakGame({ sourceUri = "/skybreak-game/index.html" }: SkybreakGameProps) {
  return (
    <View style={styles.screen}>
      {React.createElement("iframe", {
        src: sourceUri,
        title: "Skybreak flight game",
        allow: "autoplay; fullscreen; gamepad",
        allowFullScreen: true,
        loading: "eager",
        fetchPriority: "high",
        style: {
          position: "absolute",
          inset: 0,
          display: "block",
          width: "100vw",
          height: "100vh",
          border: 0,
          background: "#0B0D0F",
        },
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, width: "100%", height: "100%", backgroundColor: "#0B0D0F", overflow: "hidden" },
});
