import { Circle, Line, Polyline, Svg, Text as SvgText } from "react-native-svg";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Card, IconButton, useStuTorPalette } from "@/components/stutor-ui";
import { buildHomeworkDiaryMonthSeries } from "@/lib/homework-diary";
import type { HomeworkAssignment } from "@/lib/homework-and-finance";

function monthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

type HomeworkDiaryChartProps = {
  assignments: HomeworkAssignment[];
  monthKey: string;
  palette: ReturnType<typeof useStuTorPalette>;
  studentUniqueId?: string | null;
  studentName?: string;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
  onMonthPress?: () => void;
  onDayPress: (date: string) => void;
};

export default function HomeworkDiaryChart({
  assignments,
  monthKey,
  palette,
  studentUniqueId,
  studentName,
  onPrevious,
  onNext,
  onToday,
  onMonthPress,
  onDayPress,
}: HomeworkDiaryChartProps) {
  const series = buildHomeworkDiaryMonthSeries(assignments, monthKey, studentUniqueId);
  const { year, month, daysInMonth, chartEndDay, isCurrentMonth, assignedCount, points } = series;
  const width = 360;
  const height = 174;
  const left = 36;
  const right = 10;
  const top = 14;
  const bottom = 34;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maxCount = Math.max(1, ...points.map((point) => point.count));
  const scaleMax = Math.max(5, Math.ceil(maxCount / 5) * 5);
  const yTicks = Array.from({ length: 6 }, (_, index) => (scaleMax / 5) * index);
  const safeMonthLength = Math.max(1, daysInMonth);
  const xFor = (day: number) => left + (day / safeMonthLength) * plotWidth;
  const yFor = (count: number) => top + plotHeight - (count / scaleMax) * plotHeight;
  const linePoints = points.map((point) => `${xFor(point.day)},${yFor(point.count)}`).join(" ");
  const labels = Array.from(new Set([1, 5, 10, 15, 20, 25, daysInMonth].filter((day) => day > 0 && day <= daysInMonth)));
  const dotColor = (status: "completed" | "incomplete" | "partial") => status === "completed" ? palette.success : status === "partial" ? palette.warning : palette.error;

  return (
    <Card style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <View style={styles.monthHead}>
        <IconButton icon="chevron-left" label="Previous month" onPress={onPrevious} />
        <View style={styles.monthCopy}>
          <Text style={[styles.eyebrow, { color: palette.accent }]}>{studentName ? "HOMEWORK BY STUDENT" : "HOMEWORK ACTIVITY"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Show all homework for ${monthLabel(monthKey)}`} onPress={() => onMonthPress?.()}>
            <Text style={[styles.title, { color: palette.text }]}>{monthLabel(monthKey)}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onToday}>
            <Text style={[styles.monthHint, { color: palette.accent }]}>Return to this month</Text>
          </Pressable>
        </View>
        <IconButton icon="chevron-right" label="Next month" onPress={onNext} />
      </View>
      <View style={styles.chartHeader}>
        <Text style={[styles.caption, { color: palette.muted }]}>
          {studentName ? `${studentName} · ` : ""}{isCurrentMonth ? `Through day ${chartEndDay} · ${daysInMonth} days` : `${daysInMonth} days`}
        </Text>
        <Text style={[styles.caption, { color: palette.muted }]}>{assignedCount} assigned</Text>
      </View>
      <View style={styles.chartPlot}>
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
          <Line x1={left} y1={top} x2={left} y2={top + plotHeight} stroke={palette.border} strokeWidth="1" />
          <Line x1={left} y1={top + plotHeight} x2={width - right} y2={top + plotHeight} stroke={palette.border} strokeWidth="1" />
          {yTicks.map((tick) => (
            <Line key={`grid-${tick}`} x1={left} y1={yFor(tick)} x2={width - right} y2={yFor(tick)} stroke={`${palette.border}88`} strokeDasharray={tick === 0 ? undefined : "4 4"} strokeWidth="1" />
          ))}
          {yTicks.map((tick) => (
            <SvgText key={`y-${tick}`} x="5" y={yFor(tick) + 3} fill={palette.muted} fontSize="8">{Math.round(tick)}</SvgText>
          ))}
          {labels.map((day) => (
            <SvgText key={day} x={xFor(day)} y={height - 15} fill={palette.muted} fontSize="7.5" textAnchor="middle">
              {`${new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short" })} ${day}`}
            </SvgText>
          ))}
          <Polyline points={linePoints} fill="none" stroke={palette.accent} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
          {points.filter((point) => point.status).map((point) => (
            <Circle key={point.day} cx={xFor(point.day)} cy={yFor(point.count)} r="5" fill={dotColor(point.status!)} stroke={palette.card} strokeWidth="2" />
          ))}
        </Svg>
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          {points.filter((point) => point.status).map((point) => (
            <Pressable
              key={`hit-${point.day}`}
              accessibilityRole="button"
              accessibilityLabel={`Open homework for ${monthLabel(monthKey)} ${point.day}${studentName ? ` for ${studentName}` : ""}`}
              onPress={() => onDayPress(`${year}-${String(month).padStart(2, "0")}-${String(point.day).padStart(2, "0")}`)}
              style={[styles.chartDotHit, { left: `${(xFor(point.day) / width) * 100}%`, top: `${(yFor(point.count) / height) * 100}%` }]}
            />
          ))}
        </View>
      </View>
      {assignedCount === 0 ? (
        <Text style={[styles.emptyText, { color: palette.muted }]}>
          No homework activity for {studentName || "this month"} yet.
        </Text>
      ) : null}
      <View style={styles.legend}>
        <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: palette.success }]} /><Text style={[styles.legendText, { color: palette.muted }]}>Completed</Text></View>
        <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: palette.warning }]} /><Text style={[styles.legendText, { color: palette.muted }]}>Partial</Text></View>
        <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: palette.error }]} /><Text style={[styles.legendText, { color: palette.muted }]}>Incomplete</Text></View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 12, gap: 5 },
  chartPlot: { position: "relative", width: "100%", height: 174 },
  chartDotHit: { position: "absolute", width: 24, height: 24, marginLeft: -12, marginTop: -12 },
  monthHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  monthCopy: { flex: 1, alignItems: "center", gap: 3 },
  monthHint: { fontSize: 9, fontWeight: "900" },
  chartHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 },
  eyebrow: { fontSize: 9, fontWeight: "900", letterSpacing: 0.8 },
  title: { fontSize: 14, fontWeight: "900", marginTop: 2 },
  caption: { fontSize: 9, fontWeight: "800", flexShrink: 1 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "center" },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 9, fontWeight: "800" },
  emptyText: { fontSize: 10, lineHeight: 14, fontWeight: "700", textAlign: "center", paddingVertical: 4 },
});
