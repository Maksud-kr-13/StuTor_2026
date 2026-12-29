export type BundledGameFile = {
  fileName: string;
  moduleId: number;
};

// Increment this when the packaged Godot export changes so installed apps use
// a fresh local folder instead of a stale WebView cache.
export const GAME_BUNDLE_VERSION = "skybreak-game-2026-12-29-v11-engine-ready-bridge";

export const BUNDLED_GAME_FILES: BundledGameFile[] = [
  { fileName: "index.html", moduleId: require("../../assets/game/native/index.html.asset") },
  { fileName: "index.js", moduleId: require("../../assets/game/native/index.js.asset") },
  { fileName: "index.audio.worklet.js", moduleId: require("../../assets/game/native/index.audio.worklet.js.asset") },
  { fileName: "index.audio.position.worklet.js", moduleId: require("../../assets/game/native/index.audio.position.worklet.js.asset") },
  { fileName: "index.pck.part-000.pck", moduleId: require("../../assets/game/index.pck.part-000.pck") },
  { fileName: "index.pck.part-001.pck", moduleId: require("../../assets/game/index.pck.part-001.pck") },
  { fileName: "index.pck.part-002.pck", moduleId: require("../../assets/game/index.pck.part-002.pck") },
  { fileName: "index.pck.part-003.pck", moduleId: require("../../assets/game/index.pck.part-003.pck") },
  { fileName: "index.pck.part-004.pck", moduleId: require("../../assets/game/index.pck.part-004.pck") },
  { fileName: "index.pck.part-005.pck", moduleId: require("../../assets/game/index.pck.part-005.pck") },
  { fileName: "index.wasm.part-000.wasm", moduleId: require("../../assets/game/index.wasm.part-000.wasm") },
  { fileName: "index.wasm.part-001.wasm", moduleId: require("../../assets/game/index.wasm.part-001.wasm") },
  { fileName: "index.wasm.part-002.wasm", moduleId: require("../../assets/game/index.wasm.part-002.wasm") },
  { fileName: "index.wasm.part-003.wasm", moduleId: require("../../assets/game/index.wasm.part-003.wasm") },
  { fileName: "index.wasm.part-004.wasm", moduleId: require("../../assets/game/index.wasm.part-004.wasm") },
  { fileName: "index.wasm.part-005.wasm", moduleId: require("../../assets/game/index.wasm.part-005.wasm") },
  { fileName: "index.wasm.part-006.wasm", moduleId: require("../../assets/game/index.wasm.part-006.wasm") },
  { fileName: "index.wasm.part-007.wasm", moduleId: require("../../assets/game/index.wasm.part-007.wasm") },
  { fileName: "index.wasm.part-008.wasm", moduleId: require("../../assets/game/index.wasm.part-008.wasm") },
  { fileName: "index.wasm.part-009.wasm", moduleId: require("../../assets/game/index.wasm.part-009.wasm") },
  { fileName: "index.wasm.part-010.wasm", moduleId: require("../../assets/game/index.wasm.part-010.wasm") },
  { fileName: "index.wasm.part-011.wasm", moduleId: require("../../assets/game/index.wasm.part-011.wasm") },
  { fileName: "index.wasm.part-012.wasm", moduleId: require("../../assets/game/index.wasm.part-012.wasm") },
  { fileName: "index.wasm.part-013.wasm", moduleId: require("../../assets/game/index.wasm.part-013.wasm") },
  { fileName: "index.wasm.part-014.wasm", moduleId: require("../../assets/game/index.wasm.part-014.wasm") },
  { fileName: "index.wasm.part-015.wasm", moduleId: require("../../assets/game/index.wasm.part-015.wasm") },
  { fileName: "index.wasm.part-016.wasm", moduleId: require("../../assets/game/index.wasm.part-016.wasm") },
  { fileName: "index.wasm.part-017.wasm", moduleId: require("../../assets/game/index.wasm.part-017.wasm") },
  { fileName: "index.wasm.part-018.wasm", moduleId: require("../../assets/game/index.wasm.part-018.wasm") },
  { fileName: "index.wasm.part-019.wasm", moduleId: require("../../assets/game/index.wasm.part-019.wasm") },
  { fileName: "index.icon.png", moduleId: require("../../assets/game/index.icon.png") },
  { fileName: "index.apple-touch-icon.png", moduleId: require("../../assets/game/index.apple-touch-icon.png") },
];
