import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDir, "..");
const source = join(projectRoot, "assets", "game");
const destination = join(projectRoot, "public", "skybreak-game");

if (!existsSync(source)) throw new Error(`Missing canonical game assets: ${source}`);

const fixedFiles = [
  "index.html",
  "index.js",
  "index.audio.worklet.js",
  "index.audio.position.worklet.js",
  "index.icon.png",
  "index.apple-touch-icon.png",
  "THIRD_PARTY_NOTICES.txt",
  "open-source-licenses.html",
];
const chunkFiles = readdirSync(source).filter((file) => /^index\.(?:wasm\.part-\d+\.wasm|pck\.part-\d+\.pck)$/.test(file));
const files = [...fixedFiles, ...chunkFiles];
const missing = files.filter((file) => !existsSync(join(source, file)));
if (missing.length) throw new Error(`Missing Skystrike web asset(s): ${missing.map((file) => join(source, file)).join(", ")}`);
if (new Set(files).size !== files.length) throw new Error("Duplicate Skystrike web asset names detected");

mkdirSync(destination, { recursive: true });
let copied = 0;
let skipped = 0;
for (const file of files) {
  const sourceFile = join(source, file);
  const destinationFile = join(destination, file);
  const sourceStat = statSync(sourceFile);
  if (existsSync(destinationFile)) {
    const destinationStat = statSync(destinationFile);
    if (destinationStat.isFile() && destinationStat.size === sourceStat.size && Math.round(destinationStat.mtimeMs) === Math.round(sourceStat.mtimeMs)) {
      skipped += 1;
      continue;
    }
  }

  const stagedFile = `${destinationFile}.sync-${process.pid}.tmp`;
  try {
    rmSync(stagedFile, { force: true });
    cpSync(sourceFile, stagedFile);
    utimesSync(stagedFile, sourceStat.atime, sourceStat.mtime);
    renameSync(stagedFile, destinationFile);
    copied += 1;
  } catch (error) {
    rmSync(stagedFile, { force: true });
    throw error;
  }
}

const expectedChunks = new Set(chunkFiles);
for (const file of readdirSync(destination)) {
  if (/^index\.(?:wasm\.part-\d+\.wasm|pck\.part-\d+\.pck)$/.test(file) && !expectedChunks.has(file)) {
    rmSync(join(destination, file), { force: true });
  }
}

console.log(`Game assets synced: ${copied} copied, ${skipped} unchanged (${files.length} total).`);
