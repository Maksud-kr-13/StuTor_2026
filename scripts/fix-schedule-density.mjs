import fs from "node:fs";
const path = "app/(tabs)/schedule.tsx";
let source = fs.readFileSync(path, "utf8");
source = source.replace('dayLabels: { width: "100%", gap: 2, paddingHorizontal: 2 }, dayLabel: { width: "100%", minHeight: 10, borderRadius: 3, paddingHorizontal: 2, justifyContent: "center" }, dayLabelText: { color: "#FFFFFF", fontSize: 6, lineHeight: 8, fontWeight: "900", textAlign: "center" }, monthHint:', 'dayTaskMarks: { width: "100%", minHeight: 12, flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 2 }, dayTaskMark: { flex: 1, height: 7, borderRadius: 3 }, dayOverflow: { fontSize: 8, fontWeight: "900", marginLeft: 1 }, monthHint:');
fs.writeFileSync(path, source);
