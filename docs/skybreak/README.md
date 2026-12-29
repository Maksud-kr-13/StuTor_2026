# Skybreak mini-game feature bundle

This project contains a focused, embeddable Skybreak game feature. The ZIP deliverable is **not** the full Expo application.

The ready-to-host Godot Web export is in `assets/game/`; the React Native/Expo integration component and Metro asset-extension fragment are in `components/skybreak/` and `metro.config.fragment.js`. The source pause/durability patch and PCK helper are in `godot-patch/`. The detailed embedding steps and limitations are in [`docs/integration.md`](docs/integration.md).

To recreate the selective archive after changing the feature, run:

```sh
node scripts/package-minigame.mjs /path/to/skybreak-minigame-integration.zip
```

The package includes the game runtime, the small host components, patch sources, and license notices. It excludes the standalone Expo app routes, its server/database starter, build outputs, and `node_modules`.
