import fs from "node:fs";
const path = "app/note-editor.tsx";
let source = fs.readFileSync(path, "utf8");
source = source.replace(/resizeMode="cover"/g, 'resizeMode="contain"');
fs.writeFileSync(path, source);
