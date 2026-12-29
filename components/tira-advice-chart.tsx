import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";

import { AppIcon, useStuTorPalette } from "@/components/stutor-ui";
import { formatTiraDate, scheduleItemsForTiraWeek, type TiraScheduleContext, type TiraWeekDay } from "@/lib/tira-schedule-context";

export function TiraAdviceChart({ items, weekDays }: { items: TiraScheduleContext[]; weekDays: TiraWeekDay[] }) {
  const palette = useStuTorPalette();
  const grouped = scheduleItemsForTiraWeek(items, weekDays);
  const total = weekDays.reduce((count, day) => count + (grouped.get(day.dateKey)?.length || 0), 0);
  const weekKeys = new Set(weekDays.map((day) => day.dateKey));
  const priorityCount = items.filter((item) => weekKeys.has(item.dateKey) && (item.type === "exam" || item.tag === "exam" || item.tag === "deadline")).length;

  return (
    <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <View style={styles.header}>
        <View style={[styles.icon, { backgroundColor: palette.accentSoft }]}>
          <AppIcon name="lightbulb" color={palette.accent} size={18} />
        </View>
        <View style={styles.headerCopy}>
          <Text style={[styles.eyebrow, { color: palette.accent }]}>ADVICE MODE</Text>
          <Text style={[styles.title, { color: palette.text }]}>Your next 7 days</Text>
        </View>
        <Text style={[styles.count, { color: palette.muted }]}>{total} {total === 1 ? "item" : "items"}</Text>
      </View>
      {total ? (
        <View style={styles.chart}>
          {weekDays.map((day) => {
            const dayItems = grouped.get(day.dateKey) || [];
            return (
              <View key={day.dateKey} style={[styles.dayRow, { borderTopColor: palette.border }]}>
                <View style={styles.dayRail}>
                  <Text style={[styles.dayShort, { color: palette.text }]}>{day.shortLabel}</Text>
                  <Text style={[styles.dayDate, { color: palette.muted }]}>{formatTiraDate(day.dateKey)}</Text>
                </View>
                <View style={styles.dayItems}>
                  {dayItems.length ? dayItems.map((item) => {
                    const priority = item.type === "exam" || item.tag === "exam" || item.tag === "deadline";
                    return (
                      <View key={item.id} style={[styles.event, { backgroundColor: priority ? palette.error + "12" : palette.cardAlt, borderColor: priority ? palette.error + "66" : palette.border }]}>
                        <View style={[styles.eventDot, { backgroundColor: priority ? palette.error : palette.accent }]} />
                        <View style={styles.eventCopy}>
                          <Text numberOfLines={1} style={[styles.eventTitle, { color: palette.text }]}>{item.title}</Text>
                          <Text numberOfLines={1} style={[styles.eventMeta, { color: priority ? palette.error : palette.muted }]}>{priority ? (item.type === "exam" || item.tag === "exam" ? "Exam" : "Deadline") : item.tag === "class" ? "Class" : "Routine"} · {item.time}</Text>
                        </View>
                      </View>
                    );
                  }) : <Text style={[styles.emptyDay, { color: palette.muted }]}>Open</Text>}
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="Open schedule to add an upcoming event" onPress={() => router.push("/(tabs)/schedule")} style={[styles.empty, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
          <AppIcon name="event-available" color={palette.accent} size={19} />
          <View style={styles.emptyCopy}>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>No upcoming events yet</Text>
            <Text style={[styles.emptyBody, { color: palette.muted }]}>Add an exam, deadline, or routine so TIRA can guide your week.</Text>
          </View>
          <AppIcon name="arrow-forward" color={palette.accent} size={17} />
        </Pressable>
      )}
      {priorityCount ? <Text style={[styles.footer, { color: palette.muted }]}>{priorityCount} priority {priorityCount === 1 ? "item" : "items"} will be called out first.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 21, padding: 14, gap: 11 },
  header: { flexDirection: "row", alignItems: "center", gap: 9 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  headerCopy: { flex: 1, gap: 2 },
  eyebrow: { fontSize: 9, letterSpacing: 1, fontWeight: "900" },
  title: { fontSize: 16, fontWeight: "900" },
  count: { fontSize: 10, fontWeight: "800" },
  chart: { gap: 0 },
  dayRow: { flexDirection: "row", gap: 10, paddingVertical: 9, borderTopWidth: 1 },
  dayRail: { width: 56, gap: 2, paddingTop: 2 },
  dayShort: { fontSize: 11, fontWeight: "900" },
  dayDate: { fontSize: 9, fontWeight: "700" },
  dayItems: { flex: 1, gap: 5, minHeight: 25, justifyContent: "center" },
  event: { minHeight: 35, borderRadius: 11, borderWidth: 1, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 7 },
  eventDot: { width: 7, height: 7, borderRadius: 4 },
  eventCopy: { flex: 1, gap: 1 },
  eventTitle: { fontSize: 11, fontWeight: "900" },
  eventMeta: { fontSize: 9, fontWeight: "800" },
  emptyDay: { fontSize: 10, fontWeight: "700", paddingVertical: 5 },
  empty: { minHeight: 62, borderRadius: 15, borderWidth: 1, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 9 },
  emptyCopy: { flex: 1, gap: 2 },
  emptyTitle: { fontSize: 12, fontWeight: "900" },
  emptyBody: { fontSize: 10, lineHeight: 14, fontWeight: "600" },
  footer: { fontSize: 10, lineHeight: 14, fontWeight: "700", paddingHorizontal: 2 },
});
