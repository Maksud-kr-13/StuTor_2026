import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { cancelAnimation, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { Avatar, useStuTorPalette } from "@/components/stutor-ui";
import type { StockAvatarId } from "@/lib/profile-visual-utils";

type Palette = ReturnType<typeof useStuTorPalette>;
type TypingPerson = {
  uniqueId?: string;
  name: string;
  tint?: string;
  uri?: string;
  avatarUri?: string;
  stockAvatarId?: StockAvatarId;
  isOnline?: boolean;
};
type TypingAvatarProps = {
  name: string; tint: string; uri?: string; stockAvatarId?: StockAvatarId;
  isOnline?: boolean; size?: number; palette: Palette;
};

export function ChatTypingAvatar({ name, tint, uri, stockAvatarId, isOnline = false, size = 32, palette }: TypingAvatarProps) {
  return <View style={[styles.avatar, { width: size, height: size }]}>
    <Avatar name={name} tint={tint} uri={uri} stockAvatarId={stockAvatarId} isOnline={isOnline} size={size} />
    <View style={[styles.presenceDot, { backgroundColor: palette.success, borderColor: palette.background }]} />
  </View>;
}

/** Three independently delayed pulses: render once, animate on the UI thread. */
function TypingDot({ index, color }: { index: number; color: string }) {
  const reducedMotion = useReducedMotion();
  const phase = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(phase);
    if (reducedMotion) { phase.value = 0.5; return; }
    phase.value = 0;
    phase.value = withDelay(index * 140, withRepeat(withSequence(
      withTiming(1, { duration: 180 }),
      withTiming(0, { duration: 220 }),
      withTiming(0, { duration: 620 }),
    ), -1, false));
    return () => cancelAnimation(phase);
  }, [index, phase, reducedMotion]);
  const style = useAnimatedStyle(() => ({
    opacity: reducedMotion ? 0.8 : 0.4 + phase.value * 0.6,
    transform: [{ translateY: reducedMotion ? 0 : -3 * phase.value }, { scale: reducedMotion ? 1 : 0.85 + 0.25 * phase.value }],
  }));
  return <Animated.View testID={`typing-dot-${index}`} style={[styles.dot, { backgroundColor: color }, style]} />;
}

type ChatTypingIndicatorProps = {
  people: TypingPerson[];
  palette: Palette;
  avatarName: string;
  avatarTint: string;
  avatarUri?: string;
  avatarStockAvatarId?: StockAvatarId;
  onOpenPerson?: (person: TypingPerson) => void;
};
export function ChatTypingIndicator({ people, palette, avatarName, avatarTint, avatarUri, avatarStockAvatarId, onOpenPerson }: ChatTypingIndicatorProps) {
  const reducedMotion = useReducedMotion();
  const visiblePeople = people.filter((person) => Boolean(person.name)).slice(0, 3);
  const count = people.length;
  if (!count) return null;
  const label = count === 1 ? `${people[0].name} is typing` : `${count} people are typing`;
  return <Animated.View testID="chat-typing-indicator" entering={reducedMotion ? undefined : FadeInDown.duration(150)} style={styles.row}
    accessibilityRole="text" accessibilityLabel={`${label}…`}>
    <View style={styles.avatarStack}>
      {visiblePeople.length ? visiblePeople.map((person, index) => <View key={`${person.name}-${index}`} style={[styles.stackedAvatar, index > 0 && styles.stackedAvatarOverlap]}>
        <Pressable disabled={!onOpenPerson || !person.uniqueId} accessibilityRole="button" accessibilityLabel={`Open ${person.name}'s profile`} onPress={() => onOpenPerson?.(person)}>
          <ChatTypingAvatar name={person.name} tint={person.tint || avatarTint} uri={person.avatarUri || person.uri} stockAvatarId={person.stockAvatarId} isOnline={person.isOnline} size={28} palette={palette} />
        </Pressable>
      </View>) : <ChatTypingAvatar name={avatarName} tint={avatarTint} uri={avatarUri} stockAvatarId={avatarStockAvatarId} size={28} palette={palette} />}
    </View>
    <View style={[styles.bubble, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
      <Text testID="typing-people-count" numberOfLines={1} style={[styles.names, { color: palette.muted }]}>{label}</Text>
      <View style={styles.dots} accessibilityLabel="Typing animation">
        <TypingDot index={0} color={palette.muted} />
        <TypingDot index={1} color={palette.muted} />
        <TypingDot index={2} color={palette.muted} />
      </View>
    </View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  row: { alignSelf: "flex-start", flexDirection: "row", alignItems: "flex-end", gap: 8, paddingVertical: 6, maxWidth: "88%" },
  avatarStack: { flexDirection: "row", alignItems: "flex-end", minWidth: 28 },
  stackedAvatar: { zIndex: 3 },
  stackedAvatarOverlap: { marginLeft: -10, zIndex: 2 },
  avatar: { position: "relative", alignItems: "center", justifyContent: "center" },
  presenceDot: { position: "absolute", right: -1, bottom: -1, width: 8, height: 8, borderRadius: 4, borderWidth: 2 },
  bubble: { minWidth: 122, minHeight: 42, borderRadius: 20, borderBottomLeftRadius: 7, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 7, gap: 2 },
  names: { fontSize: 11, fontWeight: "800", maxWidth: 220 },
  dots: { height: 16, flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
