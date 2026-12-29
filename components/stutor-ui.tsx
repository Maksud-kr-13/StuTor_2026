import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { ActivityIndicator, Animated as NativeAnimated, Image, ImageBackground, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View, Platform, type StyleProp, type ViewStyle } from "react-native";
import { useEffect, useRef, useState } from "react";
import { useSegments } from "expo-router";
import Animated, { Easing, SlideInDown, SlideOutDown } from "react-native-reanimated";
import { type Edge } from "react-native-safe-area-context";

import { ExternalLink } from "@/components/external-link";
import { ScreenContainer } from "@/components/screen-container";
import { useStuTor, useStuTorTheme } from "@/lib/stutor-state";
import { SUPPORT_KORI_URL } from "@/lib/support-link";
import { initials, readableTextOn, screenAccent, screenForeground, STUTOR_THEMES, type StuTorPalette } from "@/lib/stutor-utils";
import { getResponsiveLayout } from "@/lib/responsive-layout";
import type { StockAvatarId } from "@/lib/profile-visual-utils";
import { useStutorConnectivity } from "@/lib/stutor-connectivity";

const stockAvatarSheet = require("../assets/images/profile-avatars/six-stock-avatars.png");
const stutorLogo = require("../assets/images/stutor-logo.png");
const stockAvatarSlots: Record<StockAvatarId, { x: number; y: number }> = {
  scholar: { x: 120, y: 80 }, creative: { x: 720, y: 80 }, builder: { x: 1320, y: 80 },
  explorer: { x: 120, y: 570 }, researcher: { x: 720, y: 570 }, mentor: { x: 1320, y: 570 },
};

export function useStuTorPalette(): StuTorPalette {
  const theme = useStuTorTheme();
  return STUTOR_THEMES[theme];
}

export function StuTorScreen({ children, keyboardAware = false }: { children: React.ReactNode; keyboardAware?: boolean }) {
  const palette = useStuTorPalette();
  const connectivity = useStutorConnectivity();
  const { width, height } = useWindowDimensions();
  const platform = Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web";
  const layout = getResponsiveLayout(width, height, platform);
  const segments = useSegments();
  const settingsOptionScreen = ["settings", "sound", "manual", "privacy", "change-password", "change-phone", "blocked-accounts", "redeem"].includes(segments[segments.length - 1] || "");
  const screenEdges: Edge[] = segments[0] !== "(tabs)"
    ? ["top", "bottom", "left", "right"]
    : layout.navigation === "top"
      ? ["left", "right", "bottom"]
      : layout.navigation === "rail"
        ? ["top", "bottom", "right"]
        : ["top", "left", "right"];
  const previouslyOffline = useRef(connectivity.status === "offline");
  const [showOnlineNotice, setShowOnlineNotice] = useState(false);
  useEffect(() => {
    if (connectivity.status === "offline") {
      previouslyOffline.current = true;
      setShowOnlineNotice(false);
      return;
    }
    if (connectivity.status === "connected" && previouslyOffline.current) {
      previouslyOffline.current = false;
      setShowOnlineNotice(true);
    }
  }, [connectivity.status]);
  useEffect(() => {
    if (!showOnlineNotice) return;
    const timeout = setTimeout(() => setShowOnlineNotice(false), 2500);
    return () => clearTimeout(timeout);
  }, [showOnlineNotice]);
  const showOfflineNotice = connectivity.status === "offline";
  return (
    <ScreenContainer edges={screenEdges} className="p-0">
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={keyboardAware && Platform.OS === "ios" ? "padding" : undefined}>
      <Animated.View
        entering={settingsOptionScreen ? SlideInDown.duration(260).easing(Easing.out(Easing.cubic)) : undefined}
        exiting={settingsOptionScreen ? SlideOutDown.duration(260).easing(Easing.in(Easing.cubic)) : undefined}
        style={[styles.screen, { backgroundColor: palette.background }]}
      >
        <ThemeTexture palette={palette} />
        <View pointerEvents="none" style={[styles.textureOrb, { backgroundColor: palette.texture, top: -90, right: -70 }]} />
        <View pointerEvents="none" style={[styles.textureOrb, styles.textureOrbSmall, { backgroundColor: palette.accent2, bottom: 120, left: -82 }]} />
        <View style={[styles.content, { maxWidth: layout.maxContentWidth, paddingHorizontal: layout.screenInset, paddingTop: 0 }]}>
          {showOfflineNotice ? (
            <View pointerEvents="none" accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[styles.connectionStatus, styles.offlineStatus]}>
              <View style={styles.connectionStatusDot} />
              <Text style={styles.connectionStatusText}>{"You're offline"}</Text>
            </View>
          ) : null}
          {showOnlineNotice ? (
            <View pointerEvents="none" accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.connectionStatus, styles.onlineStatus]}>
              <View style={styles.connectionStatusDot} />
              <Text style={styles.connectionStatusText}>{"You're online now"}</Text>
            </View>
          ) : null}
          {children}
        </View>
      </Animated.View>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

export function AppIcon({ name, size = 22, color }: { name: React.ComponentProps<typeof MaterialIcons>["name"]; size?: number; color?: string }) {
  const palette = useStuTorPalette();
  return <MaterialIcons name={name} size={size} color={color || palette.text} />;
}

export function StuTorWordmark({ width = 118, height = 42 }: { width?: number; height?: number }) {
  const palette = useStuTorPalette();
  const fontSize = Math.min(height * 0.76, width * 0.29);
  return <Text accessibilityLabel="StuTor wordmark" numberOfLines={1} style={{ width, height, textAlign: "center", textAlignVertical: "center", includeFontPadding: false, fontSize, fontWeight: "900", letterSpacing: -0.7 }}>
    <Text style={{ color: palette.text }}>Stu</Text><Text style={{ color: palette.accent }}>Tor</Text>
  </Text>;
}

export function StuTorLogo({ size = 52 }: { size?: number }) {
  const palette = useStuTorPalette();
  return <View accessibilityLabel="StuTor mark" style={{ width: size, height: size, borderRadius: size * 0.24, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.cardAlt, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
    <Image source={stutorLogo} resizeMode="cover" accessibilityLabel="StuTor monogram" style={{ width: size, height: size }} />
  </View>;
}

export function Avatar({ name, tint, uri, stockAvatarId, size = 44, isOnline = false, previewable = false }: { name: string; tint: string; uri?: string; stockAvatarId?: StockAvatarId; size?: number; isOnline?: boolean; previewable?: boolean }) {
  const [failedUri, setFailedUri] = useState<string>();
  const [previewOpen, setPreviewOpen] = useState(false);
  const renderFace = (faceSize: number, rounded = true) => uri && failedUri !== uri ? (
    <Image source={{ uri }} onError={() => setFailedUri(uri)} resizeMode="cover" style={{ width: faceSize, height: faceSize, borderRadius: rounded ? faceSize / 2 : 18 }} />
  ) : stockAvatarId ? (
    <StockAvatar stockAvatarId={stockAvatarId} size={faceSize} />
  ) : (
    <View style={{ width: faceSize, height: faceSize, borderRadius: rounded ? faceSize / 2 : 18, backgroundColor: tint, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: faceSize * 0.31 }}>{initials(name)}</Text>
    </View>
  );
  const avatar = <View accessibilityLabel={isOnline ? `${name}, online` : name} style={{ width: size, height: size, position: "relative" }}>{renderFace(size)}{isOnline ? <View accessibilityLabel="Online" style={{ position: "absolute", right: -1, bottom: -1, width: Math.max(10, size * 0.27), height: Math.max(10, size * 0.27), borderRadius: Math.max(5, size * 0.135), backgroundColor: "#31C46C", borderWidth: 2, borderColor: "#FFFFFF" }} /> : null}</View>;
  return <>
    {previewable ? <Pressable accessibilityRole="button" accessibilityLabel={`View ${name}'s profile picture`} onPress={() => setPreviewOpen(true)}>{avatar}</Pressable> : avatar}
    {previewable ? <Modal visible={previewOpen} transparent animationType="fade" onRequestClose={() => setPreviewOpen(false)}><View style={avatarStyles.backdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setPreviewOpen(false)} accessibilityLabel="Close profile picture" /><View style={avatarStyles.viewer}><Text numberOfLines={1} style={avatarStyles.viewerTitle}>{name}</Text><View style={avatarStyles.imageFrame}>{renderFace(260)}</View><Pressable accessibilityRole="button" accessibilityLabel="Close profile picture" onPress={() => setPreviewOpen(false)} style={avatarStyles.close}><Text style={avatarStyles.closeText}>×</Text></Pressable></View></View></Modal> : null}
  </>;
}

const avatarStyles = StyleSheet.create({ backdrop: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#020617CC" }, viewer: { position: "relative", alignItems: "center", gap: 12, padding: 16, borderRadius: 24, backgroundColor: "#14254BEE" }, viewerTitle: { maxWidth: 260, color: "#FFFFFF", fontSize: 14, fontWeight: "900" }, imageFrame: { width: 260, height: 260, borderRadius: 130, overflow: "hidden", alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#FFFFFF33" }, close: { position: "absolute", top: 8, right: 8, width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: "#00000055" }, closeText: { color: "#FFFFFF", fontSize: 25, lineHeight: 27, fontWeight: "400" } });

function StockAvatar({ stockAvatarId, size }: { stockAvatarId: StockAvatarId; size: number }) {
  const slot = stockAvatarSlots[stockAvatarId];
  const scale = size / 480;
  return <View style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden", backgroundColor: "#F6EBE6" }}><Image source={stockAvatarSheet} resizeMode="stretch" style={{ position: "absolute", width: 1920 * scale, height: 1229 * scale, left: -slot.x * scale, top: -slot.y * scale }} /></View>;
}

export function ProfileBanner({ color, uri, height = 116, style, children, previewable = false }: { color?: string; uri?: string; height?: number; style?: StyleProp<ViewStyle>; children?: React.ReactNode; previewable?: boolean }) {
  const fallbackColor = color || "#415B9C";
  const [previewOpen, setPreviewOpen] = useState(false);
  const bannerStyle = [{ height, backgroundColor: fallbackColor }, style];
  const banner = uri ? <ImageBackground source={{ uri }} resizeMode="cover" style={bannerStyle}>{children}</ImageBackground> : <View style={bannerStyle}>{children}</View>;
  return <>
    {previewable ? <Pressable accessibilityRole="button" accessibilityLabel="View profile banner" onPress={() => setPreviewOpen(true)}>{banner}</Pressable> : banner}
    {previewable ? <Modal visible={previewOpen} transparent animationType="fade" onRequestClose={() => setPreviewOpen(false)}><View style={bannerPreviewStyles.backdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setPreviewOpen(false)} accessibilityRole="button" accessibilityLabel="Close profile banner" /><View style={bannerPreviewStyles.viewer}><View style={[bannerPreviewStyles.imageFrame, { backgroundColor: fallbackColor }]}>{uri ? <Image source={{ uri }} resizeMode="cover" style={StyleSheet.absoluteFill} /> : null}</View><Pressable accessibilityRole="button" accessibilityLabel="Close profile banner" onPress={() => setPreviewOpen(false)} style={bannerPreviewStyles.close}><Text style={bannerPreviewStyles.closeText}>×</Text></Pressable></View></View></Modal> : null}
  </>;
}

const bannerPreviewStyles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: "center", justifyContent: "center", padding: 18, backgroundColor: "#020617CC" },
  viewer: { position: "relative", width: "100%", maxWidth: 520, padding: 8, borderRadius: 22, backgroundColor: "#14254BEE" },
  imageFrame: { width: "100%", height: 190, borderRadius: 16, overflow: "hidden" },
  close: { position: "absolute", top: 12, right: 12, width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: "#00000066" },
  closeText: { color: "#FFFFFF", fontSize: 26, lineHeight: 28, fontWeight: "400" },
});

export function Card({ children, style, index = 0, animate = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; index?: number; animate?: boolean }) {
  const palette = useStuTorPalette();
  const [entrance] = useState(() => new NativeAnimated.Value(!animate || index === 0 ? 1 : 0));
  useEffect(() => {
    if (!animate || index === 0) return;
    entrance.setValue(0);
    const animation = NativeAnimated.timing(entrance, { toValue: 1, duration: 190, delay: Math.min(index, 5) * 34, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [entrance, index]);
  const entranceStyle = { opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] };
  return <NativeAnimated.View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }, animate ? entranceStyle : null, style]}>{children}</NativeAnimated.View>;
}

export function IconButton({ icon, onPress, label, filled = false, fillColor, customIcon, style }: { icon?: React.ComponentProps<typeof MaterialIcons>["name"]; onPress: () => void; label: string; filled?: boolean; fillColor?: string; customIcon?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const palette = useStuTorPalette();
  const actionText = readableTextOn(palette.accent, [palette.text, palette.card]);
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.iconButton, style, { backgroundColor: filled ? (fillColor || palette.accent) : palette.card, borderColor: filled ? (fillColor || palette.accent) : palette.border, opacity: pressed ? 0.72 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] }]}>{customIcon || (icon ? <AppIcon name={icon} size={21} color={filled ? (fillColor ? "#FFFFFF" : actionText) : palette.text} /> : null)}</Pressable>;
}

export function PrimaryButton({ label, onPress, icon, disabled = false, compact = false, loading = false, accessibilityLabel }: { label: string; onPress: () => void; icon?: React.ComponentProps<typeof MaterialIcons>["name"]; disabled?: boolean; compact?: boolean; loading?: boolean; accessibilityLabel?: string }) {
  const palette = useStuTorPalette();
  const actionText = readableTextOn(palette.accent, [palette.text, palette.card]);
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel || label} disabled={disabled || loading} onPress={onPress} style={({ pressed }) => [styles.primaryButton, compact && styles.compactButton, { backgroundColor: palette.accent, opacity: disabled ? 0.45 : pressed ? 0.76 : 1, transform: [{ scale: pressed && !disabled ? 0.98 : 1 }] }]}>
    {loading ? <ActivityIndicator size="small" color={actionText} /> : icon ? <AppIcon name={icon} color={actionText} size={19} /> : null}
    <Text style={[styles.primaryLabel, compact && styles.compactLabel, { color: actionText }]}>{label}</Text>
  </Pressable>;
}

function ThemeTexture({ palette }: { palette: StuTorPalette }) {
  const wash = { backgroundColor: palette.texture };
  const accent = { backgroundColor: palette.accent2 };
  const texture = palette.name === "Black" ? <><View style={[styles.blackRibbon, wash]} /><View style={[styles.blackRing, { borderColor: palette.accent }]} /><View style={[styles.blackLine, accent]} /><View style={[styles.blackDot, styles.blackDotOne, accent]} /><View style={[styles.blackDot, styles.blackDotTwo, wash]} /><View style={[styles.blackDot, styles.blackDotThree, accent]} /></>
    : palette.name === "Autumn" ? <><View style={[styles.autumnLeaf, styles.autumnLeafOne, wash]} /><View style={[styles.autumnLeaf, styles.autumnLeafTwo, accent]} /><View style={[styles.autumnLeaf, styles.autumnLeafThree, { backgroundColor: palette.accent }]} /><View style={[styles.autumnLeaf, styles.autumnLeafFour, wash]} /><View style={[styles.autumnStem, { backgroundColor: palette.accent }]} /></>
    : palette.name === "Blossom" ? <><View style={[styles.sakuraBranch, { backgroundColor: palette.accent2 }]} /><View style={[styles.sakuraBranch, styles.sakuraBranchTwo, { backgroundColor: palette.accent2 }]} /><SakuraBloom style={styles.blossomFlowerOne} color={palette.accent} /><SakuraBloom style={styles.blossomFlowerTwo} color={palette.accent2} /><View style={[styles.sakuraPetal, styles.sakuraPetalOne, wash]} /><View style={[styles.sakuraPetal, styles.sakuraPetalTwo, accent]} /><View style={[styles.sakuraPetal, styles.sakuraPetalThree, { backgroundColor: palette.accent }]} /><View style={[styles.sakuraPetal, styles.sakuraPetalFour, wash]} /><View style={[styles.sakuraPetal, styles.sakuraPetalFive, accent]} /></>
    : palette.name === "Mountain" ? <><View style={[styles.mountainSkyGlow, { backgroundColor: palette.accent2 }]} /><View style={[styles.mountainPeak, styles.mountainBack, accent]} /><View style={[styles.mountainPeak, styles.mountainFront, wash]} /><View style={[styles.mountainHill, { backgroundColor: palette.accent }]} /><View style={[styles.mountainHill, styles.mountainHillBack, accent]} /><View style={[styles.mountainSun, { backgroundColor: palette.accent2 }]} /><View style={[styles.mountainTrail, { borderColor: palette.accent2 }]} /><PineTree style={styles.pineTreeOne} color={palette.accent2} /><PineTree style={styles.pineTreeTwo} color={palette.accent} /><PineTree style={styles.pineTreeThree} color={palette.accent2} /></>
    : palette.name === "Cyber punk" ? <><View style={[styles.cyberBeam, wash]} /><View style={[styles.cyberBeam, styles.cyberBeamTwo, accent]} /><View style={[styles.cyberGrid, { borderColor: palette.accent2 }]} /><View style={[styles.cyberDot, styles.cyberDotOne, { backgroundColor: palette.accent }]} /><View style={[styles.cyberDot, styles.cyberDotTwo, accent]} /><View style={[styles.cyberBracket, { borderColor: palette.accent }]} /></>
    : <><View style={[styles.monsoonCloud, wash]} /><View style={[styles.monsoonCloud, styles.monsoonCloudSmall, accent]} /><View style={[styles.monsoonStormCloud, { backgroundColor: palette.accent2 }]} /><View style={[styles.rain, styles.rainOne, { backgroundColor: palette.accent }]} /><View style={[styles.rain, styles.rainTwo, { backgroundColor: palette.accent2 }]} /><View style={[styles.rain, styles.rainThree, { backgroundColor: palette.texture }]} /><View style={[styles.rain, styles.rainFour, accent]} /><View style={[styles.rain, styles.rainFive, wash]} /><View style={[styles.monsoonLightning, { backgroundColor: palette.accent2 }]} /><View style={[styles.monsoonRipple, { borderColor: palette.accent }]} /><View style={[styles.monsoonRipple, styles.monsoonRippleTwo, { borderColor: palette.accent2 }]} /></>;
  return <View pointerEvents="none" style={[styles.textureLayer, palette.name === "Blossom" ? styles.blossomTextureLayer : null]}>{texture}</View>;
}

function SakuraBloom({ style, color }: { style: StyleProp<ViewStyle>; color: string }) {
  return <View style={[styles.flowerDoodle, style]}><View style={[styles.flowerPetal, styles.flowerPetalTop, { backgroundColor: color }]} /><View style={[styles.flowerPetal, styles.flowerPetalRight, { backgroundColor: color }]} /><View style={[styles.flowerPetal, styles.flowerPetalBottom, { backgroundColor: color }]} /><View style={[styles.flowerPetal, styles.flowerPetalLeft, { backgroundColor: color }]} /><View style={[styles.flowerPetal, styles.flowerPetalDiagonal, { backgroundColor: color }]} /><View style={[styles.flowerCenter, { backgroundColor: "#FFFFFF" }]} /></View>;
}

function PineTree({ style, color }: { style: StyleProp<ViewStyle>; color: string }) {
  return <View style={[styles.pineTree, style]}><View style={[styles.pineCanopy, { backgroundColor: color }]} /><View style={[styles.pineTrunk, { backgroundColor: color }]} /></View>;
}

export function SectionTitle({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: React.ReactNode }) {
  const palette = useStuTorPalette();
  return <View style={styles.sectionHead}><View style={styles.sectionCopy}>{eyebrow ? <Text style={[styles.eyebrow, { color: screenAccent(palette) }]}>{eyebrow}</Text> : null}<Text style={[styles.sectionTitle, { color: screenForeground(palette) }]}>{title}</Text></View>{action}</View>;
}

export function SupportCard({ compact = false }: { compact?: boolean }) {
  const palette = useStuTorPalette();
  const [entrance] = useState(() => new NativeAnimated.Value(0));
  const [pulse] = useState(() => new NativeAnimated.Value(1));
  useEffect(() => {
    const appear = NativeAnimated.timing(entrance, { toValue: 1, duration: 420, useNativeDriver: true });
    const breathe = NativeAnimated.loop(NativeAnimated.sequence([
      NativeAnimated.delay(1700),
      NativeAnimated.timing(pulse, { toValue: 1.045, duration: 700, useNativeDriver: true }),
      NativeAnimated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
    ]));
    appear.start();
    breathe.start();
    return () => { appear.stop(); breathe.stop(); };
  }, [entrance, pulse]);
  return <ExternalLink href={SUPPORT_KORI_URL} asChild>
    <Pressable accessibilityRole="button" accessibilityLabel="Support StuTor on SupportKori" style={({ pressed }) => ({ opacity: pressed ? 0.84 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}>
      <NativeAnimated.View style={{ opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
      <Card style={[styles.supportCard, compact && styles.supportCardCompact, { backgroundColor: palette.cardAlt, borderColor: palette.accent }]}>
        <View style={styles.supportHeader}>
          <NativeAnimated.View style={[styles.supportIcon, { backgroundColor: palette.accent }, { transform: [{ scale: pulse }] }]}><AppIcon name="volunteer-activism" color="#FFFFFF" size={22} /></NativeAnimated.View>
          <View style={styles.supportCopy}>
            <View style={styles.supportEyebrowRow}><Text style={[styles.supportEyebrow, { color: palette.accent }]}>SUPPORT STUTOR</Text><View style={[styles.supportTag, { backgroundColor: palette.accentSoft }]}><Text style={[styles.supportTagText, { color: palette.accent }]}>OPTIONAL</Text></View></View>
            <Text style={[styles.supportTitle, { color: palette.text }]}>Keep the next feature moving</Text>
            <Text style={[styles.supportBody, { color: palette.muted }]}>A small gesture helps me keep StuTor thoughtful, reliable, and rewarding for learners.</Text>
          </View>
        </View>
        <View style={[styles.supportButton, { backgroundColor: palette.text }]}>
          <AppIcon name="favorite" color={palette.background} size={18} />
          <Text style={[styles.supportButtonText, { color: palette.background }]}>Buy me a coffee</Text>
          <AppIcon name="open-in-new" color={palette.background} size={17} />
        </View>
        <View style={styles.supportMetaRow}><Text style={[styles.supportNote, { color: palette.muted }]}>Support the maker, no pressure</Text><Text style={[styles.supportNote, { color: palette.muted }]}>Opens in browser ↗</Text></View>
      </Card>
      </NativeAnimated.View>
    </Pressable>
  </ExternalLink>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: "hidden" },
  logoLockup: { alignItems: "center", justifyContent: "center" },
  logoLockupWithWordmark: { gap: 8 },
  logoTile: { alignItems: "center", justifyContent: "center", borderWidth: 2, shadowColor: "#000", shadowOpacity: .22, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 7, overflow: "hidden" },
  logoWordmark: { fontSize: 24, lineHeight: 27, fontWeight: "900", letterSpacing: -0.8 },
  content: { flex: 1, paddingTop: 8, width: "100%", maxWidth: 1180, minWidth: 0, alignSelf: "center" },
  connectionStatus: { position: "absolute", top: 8, left: 8, zIndex: 20, elevation: 20, alignSelf: "flex-start", minHeight: 26, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 13, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  offlineStatus: { backgroundColor: "#B42318" },
  onlineStatus: { backgroundColor: "#15803D" },
  connectionStatusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#FFFFFF" },
  connectionStatusText: { color: "#FFFFFF", fontSize: 11, lineHeight: 14, fontWeight: "800" },
  textureOrb: { position: "absolute", width: 250, height: 250, borderRadius: 125, opacity: 0.14 },
  textureOrbSmall: { width: 180, height: 180, borderRadius: 90, opacity: 0.12 },
  textureLayer: { ...StyleSheet.absoluteFill, overflow: "hidden", opacity: 0.08 },
  blackRibbon: { position: "absolute", width: 420, height: 58, top: 126, left: -100, transform: [{ rotate: "-20deg" }], borderRadius: 30 },
  blackRing: { position: "absolute", width: 230, height: 230, borderRadius: 115, borderWidth: 22, bottom: -86, right: -48 },
  blackLine: { position: "absolute", width: 2, height: 340, top: 240, left: 62, transform: [{ rotate: "24deg" }] },
  blackDot: { position: "absolute", width: 7, height: 7, borderRadius: 4 },
  blackDotOne: { top: 278, left: 110 },
  blackDotTwo: { top: 342, left: 142 },
  blackDotThree: { bottom: 168, right: 74 },
  autumnLeaf: { position: "absolute", width: 128, height: 54, borderTopLeftRadius: 128, borderBottomRightRadius: 128 },
  autumnLeafOne: { top: 80, right: -35, transform: [{ rotate: "38deg" }] },
  autumnLeafTwo: { top: 254, left: -48, transform: [{ rotate: "-38deg" }] },
  autumnLeafThree: { bottom: 114, right: 18, transform: [{ rotate: "104deg" }], width: 74, height: 34 },
  autumnLeafFour: { top: 438, left: 42, transform: [{ rotate: "-118deg" }], width: 62, height: 30 },
  autumnStem: { position: "absolute", height: 220, width: 4, top: 116, right: 64, transform: [{ rotate: "-28deg" }] },
  blossomBloom: { position: "absolute", width: 112, height: 112, borderRadius: 56 },
  blossomOne: { top: 32, right: -38 },
  blossomTwo: { top: 90, right: 42 },
  blossomThree: { bottom: 136, left: -36 },
  blossomFour: { bottom: 302, right: -14 },
  blossomStem: { position: "absolute", width: 3, height: 240, bottom: 88, left: 84, transform: [{ rotate: "-34deg" }] },
  blossomTextureLayer: { opacity: 0.05 },
  flowerDoodle: { position: "absolute", width: 42, height: 42 },
  blossomFlowerOne: { top: 216, left: 18, transform: [{ rotate: "-14deg" }] },
  blossomFlowerTwo: { bottom: 92, right: 28, transform: [{ rotate: "18deg" }], transformOrigin: "center" },
  flowerPetal: { position: "absolute", width: 21, height: 21, borderRadius: 11 },
  flowerPetalTop: { left: 11, top: 0 },
  flowerPetalRight: { right: 0, top: 11 },
  flowerPetalBottom: { left: 11, bottom: 0 },
  flowerPetalLeft: { left: 0, top: 11 },
  flowerPetalDiagonal: { left: 5, top: 5, width: 17, height: 17 },
  flowerCenter: { position: "absolute", width: 11, height: 11, borderRadius: 6, left: 16, top: 16 },
  sakuraBranch: { position: "absolute", width: 260, height: 5, borderRadius: 5, top: 120, right: -72, transform: [{ rotate: "-24deg" }] },
  sakuraBranchTwo: { top: 214, right: -118, transform: [{ rotate: "22deg" }], width: 205, height: 3 },
  sakuraPetal: { position: "absolute", width: 19, height: 26, borderRadius: 15 },
  sakuraPetalOne: { top: 112, left: 35, transform: [{ rotate: "-18deg" }] },
  sakuraPetalTwo: { top: 312, right: 38, transform: [{ rotate: "38deg" }] },
  sakuraPetalThree: { top: 406, left: 56, transform: [{ rotate: "-32deg" }] },
  sakuraPetalFour: { bottom: 135, right: 86, transform: [{ rotate: "19deg" }] },
  sakuraPetalFive: { bottom: 242, left: 18, transform: [{ rotate: "-48deg" }] },
  mountainPeak: { position: "absolute", width: 260, height: 260, transform: [{ rotate: "45deg" }] },
  mountainSkyGlow: { position: "absolute", width: 280, height: 120, borderRadius: 120, top: -52, right: -52 },
  mountainBack: { top: 72, right: -88 },
  mountainFront: { bottom: -130, left: -74 },
  mountainSun: { position: "absolute", width: 64, height: 64, borderRadius: 32, top: 74, left: 46 },
  mountainHill: { position: "absolute", width: 360, height: 118, borderRadius: 180, bottom: -62, right: -90 },
  mountainHillBack: { width: 310, height: 100, bottom: 12, right: 6 },
  mountainTrail: { position: "absolute", width: 180, height: 90, borderTopWidth: 3, borderRadius: 100, bottom: 115, right: -28, transform: [{ rotate: "-24deg" }] },
  pineTree: { position: "absolute", width: 42, height: 84, alignItems: "center" },
  pineCanopy: { width: 42, height: 42, transform: [{ rotate: "45deg" }], borderRadius: 5, marginTop: 8 },
  pineTrunk: { width: 6, height: 32, borderRadius: 4, marginTop: -3 },
  pineTreeOne: { bottom: 34, left: 24, transform: [{ scale: .75 }] },
  pineTreeTwo: { bottom: 26, left: 78, transform: [{ scale: 1.05 }] },
  pineTreeThree: { bottom: 20, left: 138, transform: [{ scale: .62 }] },
  cyberBeam: { position: "absolute", width: 450, height: 25, top: 175, left: -112, transform: [{ rotate: "-28deg" }], borderRadius: 20 },
  cyberBeamTwo: { top: 480, left: 28, transform: [{ rotate: "-28deg" }] },
  cyberGrid: { position: "absolute", width: 270, height: 270, borderWidth: 1, top: 320, right: -78, transform: [{ rotate: "45deg" }] },
  cyberDot: { position: "absolute", width: 10, height: 10, borderRadius: 2 },
  cyberDotOne: { top: 112, right: 58 },
  cyberDotTwo: { top: 156, right: 94 },
  cyberBracket: { position: "absolute", width: 54, height: 54, right: 34, bottom: 118, borderTopWidth: 3, borderRightWidth: 3 },
  monsoonCloud: { position: "absolute", width: 252, height: 108, borderRadius: 64, top: 72, right: -74 },
  monsoonCloudSmall: { width: 126, height: 80, borderRadius: 48, top: 38, right: 80 },
  monsoonStormCloud: { position: "absolute", width: 186, height: 76, borderRadius: 48, top: 118, right: -42 },
  rain: { position: "absolute", height: 138, width: 7, borderRadius: 7, transform: [{ rotate: "22deg" }] },
  rainOne: { top: 184, right: 78 },
  rainTwo: { top: 292, right: 32 },
  rainThree: { top: 490, left: 46 },
  rainFour: { top: 394, right: 148, height: 84, width: 5 },
  rainFive: { top: 552, right: 74, height: 96, width: 5 },
  monsoonLightning: { position: "absolute", width: 7, height: 94, top: 188, right: 94, borderRadius: 4, transform: [{ rotate: "26deg" }] },
  monsoonRipple: { position: "absolute", width: 118, height: 38, borderWidth: 3, borderRadius: 60, bottom: 92, left: 24 },
  monsoonRippleTwo: { width: 82, height: 28, bottom: 148, left: 144, borderWidth: 2 },
  card: { borderWidth: 1, borderRadius: 24, padding: 16, shadowColor: "#0B1428", shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
  iconButton: { height: 42, width: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  primaryButton: { minHeight: 52, borderRadius: 17, paddingHorizontal: 20, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  compactButton: { minHeight: 40, borderRadius: 13, paddingHorizontal: 14 },
  primaryLabel: { color: "#FFFFFF", fontSize: 16, fontWeight: "800", flexShrink: 1, minWidth: 0, textAlign: "center" },
  compactLabel: { fontSize: 14 },
  sectionHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12 },
  sectionCopy: { flex: 1 },
  eyebrow: { fontSize: 11, fontWeight: "900", letterSpacing: 1.2, textTransform: "uppercase", marginBottom: 4 },
  sectionTitle: { fontSize: 23, lineHeight: 28, fontWeight: "800", letterSpacing: -0.45 },
  supportCard: { padding: 17, gap: 13, borderWidth: 1.5 },
  supportCardCompact: { padding: 15 },
  supportHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  supportIcon: { width: 42, height: 42, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  supportCopy: { flex: 1, gap: 4 },
  supportEyebrowRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 7 },
  supportEyebrow: { fontSize: 10, letterSpacing: 1, fontWeight: "900" },
  supportTag: { borderRadius: 7, paddingHorizontal: 6, paddingVertical: 3 },
  supportTagText: { fontSize: 8, letterSpacing: 0.6, fontWeight: "900" },
  supportTitle: { fontSize: 17, lineHeight: 22, fontWeight: "900" },
  supportBody: { fontSize: 12, lineHeight: 18, fontWeight: "600" },
  supportButton: { minHeight: 48, borderRadius: 15, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  supportButtonText: { fontSize: 14, fontWeight: "900", flex: 1 },
  supportMetaRow: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  supportNote: { flexShrink: 1, fontSize: 10, lineHeight: 15, fontWeight: "700" },
});
