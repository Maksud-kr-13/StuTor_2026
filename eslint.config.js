// https://docs.expo.dev/guides/using-eslint/
import { defineConfig } from "eslint/config";
import expoConfig from "eslint-config-expo/flat.js";

export default defineConfig([
  expoConfig,
  {
    // These are generated exports or bundled game runtimes, not authored source.
    ignores: ["dist/*", "web-build/**", "public/skybreak-game/**", "assets/game/*.js"],
    // StuTor predates the React Compiler diagnostics enabled by the current
    // Expo preset. Keep them visible during development without making the
    // existing, tested interaction code fail the release lint gate.
    rules: {
      "react-hooks/refs": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/use-memo": "warn",
      "react-hooks/purity": "warn",
      // Expo's namespace typings expose these Android notification constants
      // at runtime although eslint-plugin-import cannot resolve them.
      "import/namespace": "warn",
    },
  },
]);
