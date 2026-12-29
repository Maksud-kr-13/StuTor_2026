import { useEffect, useState } from "react";
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { StuTorLogo, useStuTorPalette } from "@/components/stutor-ui";

export function StuTorLoadingScreen({ profileRestoreIssue = false, onRetry }: { profileRestoreIssue?: boolean; onRetry?: () => void }) {
  const palette = useStuTorPalette();
  const insets = useSafeAreaInsets();
  const nativeDriver = Platform.OS !== "web";
  const [markOpacity] = useState(() => new Animated.Value(0));
  const [markScale] = useState(() => new Animated.Value(0.96));
  const [markY] = useState(() => new Animated.Value(5));
  const [wordmarkOpacity] = useState(() => new Animated.Value(0));
  const [wordmarkScale] = useState(() => new Animated.Value(0.94));
  const [wordmarkY] = useState(() => new Animated.Value(8));

  useEffect(() => {
    const revealMark = Animated.parallel([
      Animated.timing(markOpacity, { toValue: 1, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }),
      Animated.timing(markScale, { toValue: 1, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }),
      Animated.timing(markY, { toValue: 0, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }),
    ]);
    const morphToWordmark = Animated.parallel([
      Animated.timing(markOpacity, { toValue: 0.82, duration: 700, easing: Easing.inOut(Easing.cubic), useNativeDriver: nativeDriver }),
      Animated.timing(markScale, { toValue: 0.9, duration: 700, easing: Easing.inOut(Easing.cubic), useNativeDriver: nativeDriver }),
      Animated.timing(markY, { toValue: -3, duration: 700, easing: Easing.inOut(Easing.cubic), useNativeDriver: nativeDriver }),
      Animated.timing(wordmarkOpacity, { toValue: 1, duration: 760, easing: Easing.inOut(Easing.cubic), useNativeDriver: nativeDriver }),
      Animated.timing(wordmarkScale, { toValue: 1, duration: 760, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }),
      Animated.timing(wordmarkY, { toValue: 0, duration: 760, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }),
    ]);
    const reveal = Animated.sequence([
      revealMark,
      Animated.delay(250),
      morphToWordmark,
      Animated.delay(500),
    ]);

    reveal.start();
    return () => reveal.stop();
  }, [markOpacity, markScale, markY, nativeDriver, wordmarkOpacity, wordmarkScale, wordmarkY]);

  return (
    <View style={[styles.root, { backgroundColor: palette.background, paddingTop: 28 + insets.top, paddingBottom: 28 + insets.bottom }]} accessibilityRole="progressbar" accessibilityLabel="Loading StuTor">
      <View style={styles.brandStage}>
        <Animated.View style={{ opacity: markOpacity, transform: [{ translateY: markY }, { scale: markScale }] }}>
          <StuTorLogo size={78} />
        </Animated.View>
        <Animated.Text accessibilityLabel="StuTor wordmark" style={[styles.wordmark, styles.word, { opacity: wordmarkOpacity, transform: [{ translateY: wordmarkY }, { scale: wordmarkScale }] }]}>
          <Text style={{ color: palette.text }}>Stu</Text><Text style={{ color: palette.accent }}>Tor</Text>
        </Animated.Text>
      </View>

      {profileRestoreIssue ? (
        <View style={styles.recovery} accessibilityLiveRegion="polite">
          <Text style={[styles.recoveryText, { color: palette.muted }]}>Your account is still signed in. We couldn’t load your profile yet; StuTor will keep retrying.</Text>
          {onRetry ? <Pressable accessibilityRole="button" onPress={onRetry} style={[styles.retryButton, { borderColor: palette.accent }]}><Text style={[styles.retryText, { color: palette.accent }]}>Retry now</Text></Pressable> : null}
        </View>
      ) : null}

      <Text style={[styles.credit, { color: palette.muted, bottom: 16 + insets.bottom }]}>by Maksud Khan Rafi</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 14 },
  brandStage: { width: 190, minHeight: 140, alignItems: "center", justifyContent: "center", gap: 8 },
  recovery: { maxWidth: 360, alignItems: "center", gap: 12 },
  recoveryText: { fontSize: 14, lineHeight: 20, textAlign: "center" },
  retryButton: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 20, paddingVertical: 9 },
  retryText: { fontSize: 14, fontWeight: "700" },
  wordmark: { height: 50, textAlign: "center", textAlignVertical: "center" },
  word: { fontSize: 40, fontWeight: "900", letterSpacing: -1.5, includeFontPadding: false },
  credit: { position: "absolute", bottom: 16, fontSize: 10, fontWeight: "700", letterSpacing: 0.6 },
});
