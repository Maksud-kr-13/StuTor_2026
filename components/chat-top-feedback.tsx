import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeOutUp } from "react-native-reanimated";
import { AppIcon, useStuTorPalette } from "@/components/stutor-ui";
import type { ChatFeedback } from "@/lib/chat-feedback";

export function ChatTopFeedback({ notice }: { notice: ChatFeedback | null }) {
  const palette = useStuTorPalette();
  const color = notice?.kind === "error" ? palette.error : notice?.kind === "success" ? palette.success : palette.accent;
  return <View pointerEvents="none" collapsable={false} style={styles.overlay}>
    {notice ? <Animated.View key={notice.id} entering={FadeInDown.duration(130)} exiting={FadeOutUp.duration(110)}
      accessibilityRole="alert" accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: palette.card, borderColor: color }]}>
      <View style={[styles.icon, { backgroundColor: color + "20" }]}>
        <AppIcon name={notice.kind === "success" ? "check-circle" : notice.kind === "queued" ? "schedule" : "error-outline"} color={color} size={20} />
      </View>
      <Text numberOfLines={2} style={[styles.text, { color: palette.text }]}>{notice.text}</Text>
    </Animated.View> : null}
  </View>;
}

// StuTorScreen already applies the top safe-area inset; this overlay sits inside it.
const styles = StyleSheet.create({
  overlay: { position: "absolute", top: 8, left: 12, right: 12, alignItems: "center", zIndex: 100, elevation: 24 },
  banner: { width: "100%", maxWidth: 420, minHeight: 48, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 16, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 9, shadowColor: "#000000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 10, elevation: 24 },
  icon: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 18, fontWeight: "700" },
});
