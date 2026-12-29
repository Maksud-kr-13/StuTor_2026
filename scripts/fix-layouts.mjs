import fs from "node:fs";

const schedulePath = "app/(tabs)/schedule.tsx";
let schedule = fs.readFileSync(schedulePath, "utf8");
schedule = schedule.replace('dayCell: { width: "14.285%", height: 42,', 'dayCell: { width: "14.285%", height: 56,');
schedule = schedule.replace('dot: { width: 4, height: 4, borderRadius: 2 }, monthHint:', 'dot: { width: 4, height: 4, borderRadius: 2 }, dayLabels: { width: "100%", gap: 2, paddingHorizontal: 2 }, dayLabel: { width: "100%", minHeight: 10, borderRadius: 3, paddingHorizontal: 2, justifyContent: "center" }, dayLabelText: { color: "#FFFFFF", fontSize: 6, lineHeight: 8, fontWeight: "900", textAlign: "center" }, monthHint:');
fs.writeFileSync(schedulePath, schedule);

const notesPath = "app/note-editor.tsx";
let notes = fs.readFileSync(notesPath, "utf8");
notes = notes.replace('headerModes: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 2 }', 'headerModes: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 2, flexWrap: "wrap" }');
notes = notes.replace('scroll: { width: "100%", minWidth: 0, paddingBottom: 30, gap: 12 }', 'scroll: { width: "100%", minWidth: 0, flexGrow: 1, paddingBottom: 30, gap: 12 }');
notes = notes.replace('editor: { width: "100%", minWidth: 0, minHeight: NOTE_CANVAS_HEIGHT, height: NOTE_CANVAS_HEIGHT, borderRadius: 14, borderWidth: 1, overflow: "hidden", position: "relative" }', 'editor: { width: "100%", minWidth: 0, minHeight: NOTE_CANVAS_HEIGHT, borderRadius: 14, borderWidth: 1, overflow: "visible", position: "relative" }');
notes = notes.replace('readCard: { width: "100%", minWidth: 0, minHeight: NOTE_CANVAS_HEIGHT, padding: 20, borderRadius: 14, borderWidth: 1, overflow: "hidden", position: "relative" }', 'readCard: { width: "100%", minWidth: 0, minHeight: NOTE_CANVAS_HEIGHT, padding: 20, borderRadius: 14, borderWidth: 1, overflow: "visible", position: "relative" }');
fs.writeFileSync(notesPath, notes);

const editorPath = "components/web-rich-editor.tsx";
let editor = fs.readFileSync(editorPath, "utf8");
editor = editor.replace('overflowY: "auto", color: "#232735"', 'overflowY: "visible", color: "#232735"');
fs.writeFileSync(editorPath, editor);
