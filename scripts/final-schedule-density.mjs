import fs from "node:fs";
const path = "app/(tabs)/schedule.tsx";
let source = fs.readFileSync(path, "utf8");
source = source.replace('const tagSurfaceText = matching.length ? scheduleTagSurfaceText(palette, matching[0].tag) : palette.text; return <Pressable', 'const tagSurfaceText = matching.length ? scheduleTagSurfaceText(palette, matching[0].tag) : palette.text; const visibleMarks = matching.slice(0, 8); return <Pressable');
source = source.replace('matching.map((event) => <View key={event.id} style={[styles.dayTaskMark', 'visibleMarks.map((event) => <View key={event.id} style={[styles.dayTaskMark');
source = source.replace('filterChipText: { fontSize: 11, fontWeight: "900" }', 'filterChipText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" }');
source = source.replace('dayCell: { width: "14.285%", height: 56,', 'dayCell: { width: "14.285%", height: 70,');
source = source.replace('dayTaskMarks: { width: "100%", minHeight: 12, flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 2 }, dayTaskMark: { flex: 1, height: 7, borderRadius: 3 },', 'dayTaskMarks: { width: "100%", minHeight: 16, maxHeight: 18, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 2, paddingHorizontal: 2 }, dayTaskMark: { width: "23%", height: 6, borderRadius: 3 },');
fs.writeFileSync(path, source);
