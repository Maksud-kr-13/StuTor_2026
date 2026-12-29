# Integrating Skybreak as a mini-game

## What is included

The `assets/game/` folder is the complete ready-to-run Godot Web export: `index.html`, the engine loader, chunked WebAssembly/PCK binaries, audio worklets, icons, and the upstream open-source notices. The Web HTML loader reassembles the chunked binaries in memory, while the native host assembles direct `index.wasm` and `index.pck` files in the app's local document directory before opening WebView. This avoids unreliable `file://` chunk fetches on installed Android/iOS builds while keeping each managed Git object below the repository limit. The PCK preserves the original playable game and adds a touch-first pause overlay and higher-tier aircraft durability. `components/skybreak/` contains an Expo/React Native host component for native WebViews and a Web iframe version. `godot-patch/` retains the small source patch and its PCK rebuilder for maintenance. No full standalone app is included.

## Expo / React Native host

Copy `components/skybreak/` and `assets/game/` into the same relative locations in your host app. Install the host dependencies using the Expo SDK-compatible versions:

```sh
npx expo install react-native-webview expo-asset expo-file-system
```

Merge the contents of `metro.config.fragment.js` into your existing Metro resolver configuration so `asset`, `pck`, and `wasm` are handled as static assets. Do not replace any other resolver settings or plugins already used by your app.

Import the component into the screen or modal that should contain the mini-game:

```tsx
import SkybreakGame from "./components/skybreak/SkybreakGame";

export function MiniGameScreen() {
  return <SkybreakGame />;
}
```

Give it a parent with a concrete size (normally `flex: 1`). The native component stages the bundled Web export in the app's document directory and opens the local `index.html` in `react-native-webview`. Increment `GAME_BUNDLE_VERSION` in `gameFiles.ts` whenever you replace the bundled export so an installed app does not reopen an older cached game folder.

If your host app serves the game from its own HTTPS origin, pass that URL instead: `<SkybreakGame sourceUri="https://your-app.example/game/index.html" />`. Hosting the files on an HTTPS origin can be preferable when your app already has a game asset server.

## Expo Web or another web host

`SkybreakGame.web.tsx` defaults to `/game/index.html`. Copy `assets/game/` to your host app's public static directory at `public/game/`, or pass a different relative/HTTPS `sourceUri`. Serve the game files from the same origin and preserve the filenames referenced by `index.html` (`index.js`, the `index.wasm.part-*` and `index.pck.part-*` files, and both audio worklets). The provided `scripts/sync-game-assets.mjs` performs the copy for this sample project and replaces `public/game/` when it runs; adapt it if that directory in your host already contains other files.

For a non-Expo native app, the HTML export can also be loaded in the app's WebView. Serve `assets/game/` from the host's secure origin, or adapt the host's local-file asset-copy procedure to the app's platform APIs. The included React Native component itself uses Expo FileSystem APIs and is not a drop-in component for a native app that does not use Expo.

## What changed in gameplay

The pause layer tracks the original game's actual `paused` state. Its opaque, high-contrast screen displays “FLIGHT PAUSED,” a touch instruction (“Tap Resume to return to the fight.”), and a large “RESUME” button that calls the game's own resume method. It covers the old desktop/keyboard pause prompt; the mobile player does not need to press a keyboard button.

The original six aircraft kinds are preserved. Kinds 0–1 retain one-hit durability, kinds 2–3 take two hits, and kinds 4–5 take three hits. Segmented cyan/amber bars make the additional health visible. All other game features and export resources remain.

## Maintenance / rebuild

The ready-to-integrate game is already built into the `assets/game/index.pck.part-*` files. To change the Godot patch and rebuild, use Godot 4.7.2 and the original, unmodified Skybreak export PCK (not the already-patched PCK), then split the rebuilt PCK and WASM into the same part naming scheme:

```sh
godot --headless --main-pack /path/to/original/index.pck \
  --script godot-patch/rebuild_game_pack.gd -- \
  assets/game/index.pck godot-patch
```

The `godot-patch/` directory is included as source for maintenance; a Godot project source tree is not included. The bundle's patched PCK is ready for integration without this step.

## Notes

The export uses the original game's 800×600 logical render surface; let the parent choose its aspect-ratio/letterboxing policy. The bundled files preserve the export's original open-source notices in `assets/game/THIRD_PARTY_NOTICES.txt` and `assets/game/open-source-licenses.html`.

The game pause/health behavior was verified headlessly against the rebuilt Godot PCK. Expo TypeScript passed. A native Android/iOS device build was not run here, so test the chosen WebView/local-file policy on the target device and OS before shipping.
