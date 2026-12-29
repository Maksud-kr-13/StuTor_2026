import fs from "node:fs";

const schedulePath = "app/(tabs)/schedule.tsx";
let schedule = fs.readFileSync(schedulePath, "utf8");
schedule = schedule.replace('dayCell: { width: "14.285%", height: 70,', 'dayCell: { width: "14.285%", height: 44,');
schedule = schedule.replace('dayNumber: { fontSize: 12, fontWeight: "800" }, dots:', 'busyDayCell: { height: 70 }, dayNumber: { fontSize: 12, fontWeight: "800" }, dots:');
schedule = schedule.replace('filterChipAccent: { width: 7, height: 7, borderRadius: 4 },', 'filterChipAccent: { width: 7, height: 7, borderRadius: 4 }, calendarLinkCard: { minHeight: 72, borderWidth: 1, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 10, padding: 13 }, calendarLinkIcon: { width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center" },');
schedule = schedule.replace('styles.dayCell, matching.length > 4 && styles.busyDayCell,', 'styles.dayCell, matching.length > 4 && styles.busyDayCell,');
fs.writeFileSync(schedulePath, schedule);

const calendarPath = "app/calendar.tsx";
let calendar = fs.readFileSync(calendarPath, "utf8");
calendar = calendar.replace('onPress={() => router.push(`/schedule?date=${event.dateKey}`)}', 'onPress={() => router.back()}');
fs.writeFileSync(calendarPath, calendar);

const notePath = "app/note-editor.tsx";
let note = fs.readFileSync(notePath, "utf8");
note = note.replace('RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, Image, LayoutAnimation, UIManager', 'RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, Image, LayoutAnimation, UIManager, useWindowDimensions');
note = note.replace('const insets = useSafeAreaInsets();', 'const insets = useSafeAreaInsets();\n  const { width: viewportWidth } = useWindowDimensions();\n  const noteCanvasWidth = Math.min(760, Math.max(280, viewportWidth - 44));');
note = note.replace('resizeMode="cover"', 'resizeMode="contain"');
note = note.replace('width={350} height={NOTE_CANVAS_HEIGHT}', 'width={noteCanvasWidth} height={NOTE_CANVAS_HEIGHT}');
fs.writeFileSync(notePath, note);
