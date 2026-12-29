import { Tabs } from "expo-router";
import { memo, useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Keyboard, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import type { BottomTabBarProps } from "expo-router/js-tabs";

import { HapticTab } from "@/components/haptic-tab";
import { useStuTor } from "@/lib/stutor-state";
import { getStuTorFirebaseAuth } from "@/lib/firebase-client";
import { readableTextOn, STUTOR_THEMES } from "@/lib/stutor-utils";
import { getResponsiveLayout, type NavigationPlatform } from "@/lib/responsive-layout";
import { uniqueUnreadPersonCount } from "@/lib/unread-utils";
import { connectionNotificationCount } from "@/lib/connection-notification-badge";

function platformForLayout(): NavigationPlatform {
  if (Platform.OS === "ios" || Platform.OS === "android") return Platform.OS;
  return "web";
}

const MorphTabContent = memo(function MorphTabContent({ focused, colors, options, color, label, badge, badgeText, activeIndicatorForeground, horizontal, isRail }: any) {
  const [morph] = useState(() => new Animated.Value(focused ? 1 : 0));
  useEffect(() => {
    Animated.timing(morph, { toValue: focused ? 1 : 0, duration: 180, useNativeDriver: true }).start();
  }, [focused, morph]);
  const baseWidth = isRail ? 48 : horizontal ? 40 : 48;
  const expandedWidth = isRail ? 58 : horizontal ? 52 : 66;
  // Width is a layout property and cannot be animated smoothly on the native driver.
  // Keep layout stable and morph the indicator with a native-driver scale instead.
  const indicatorScaleX = morph.interpolate({ inputRange: [0, 1], outputRange: [1, expandedWidth / baseWidth] });
  const contentScale = morph.interpolate({ inputRange: [0, 1], outputRange: [1, 1.075] });
  return (
    <Animated.View style={[styles.itemContent, horizontal && styles.horizontalItemContent, isRail && styles.railItemContent, { transform: [{ scale: contentScale }] }]}>
      <View style={[styles.iconIndicator, horizontal && styles.horizontalIndicator, isRail && styles.railIndicator, { width: baseWidth }]}>
        {options.tabBarIcon ? options.tabBarIcon({ focused, color: focused ? colors.accent : color, size: 23 }) : <MaterialIcons name="circle" color={focused ? colors.accent : color} size={23} />}
        {badge !== undefined ? <View style={[styles.badge, { backgroundColor: colors.error }]}><Text style={[styles.badgeLabel, { color: badgeText }]}>{badge}</Text></View> : null}
      </View>
      <Text numberOfLines={1} style={[styles.itemLabel, horizontal && styles.horizontalLabel, isRail && styles.railLabel, { color: focused ? colors.accent : colors.muted }]}>{label}</Text>
      <Animated.View pointerEvents="none" style={[styles.activeMarker, horizontal && styles.horizontalActiveMarker, isRail && styles.railActiveMarker, { backgroundColor: colors.accent, opacity: morph, transform: [{ scaleX: indicatorScaleX }] }]} />
    </Animated.View>
  );
});

function AdaptiveTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { theme } = useStuTor();
  const colors = STUTOR_THEMES[theme];
  const { width, height } = useWindowDimensions();
  const layout = getResponsiveLayout(width, height, platformForLayout());
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [dockMotion] = useState(() => new Animated.Value(0));
  const isRail = layout.navigation === "rail";
  const isTop = layout.navigation === "top";
  const horizontal = isTop || layout.navigation === "bottom-horizontal";
  const activeIndicatorForeground = readableTextOn(colors.accent, [colors.text, colors.background, "#FFFFFF"]);
  const badgeText = readableTextOn(colors.error, ["#FFFFFF", colors.text, colors.background]);
  const edgePadding = horizontal ? Math.max(insets.left, insets.right, 12) : 12;
  const bottomInset = insets.bottom;
  const activeRoute = state.routes[state.index];
  const settingsIsFullScreen = activeRoute?.name === "profile" && (activeRoute.params as Record<string, unknown> | undefined)?.fullscreenSettings === "1";

  useEffect(() => {
    if (Platform.OS === "web") return;
    const show = Platform.OS === "ios"
      ? Keyboard.addListener("keyboardWillShow", () => setKeyboardVisible(true))
      : Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Platform.OS === "ios"
      ? Keyboard.addListener("keyboardWillHide", () => setKeyboardVisible(false))
      : Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    dockMotion.stopAnimation();
    dockMotion.setValue(reduceMotion ? 1 : 0);
    if (reduceMotion) return;
    Animated.timing(dockMotion, { toValue: 1, duration: 260, useNativeDriver: true }).start();
  }, [dockMotion, isRail, isTop, reduceMotion]);

  const dockOffset = dockMotion.interpolate({ inputRange: [0, 1], outputRange: [isRail ? -12 : 8, 0] });

  return (
    <View
      accessibilityLabel="Primary navigation"
      style={[
        styles.frame,
        isRail ? [styles.railFrame, { paddingTop: insets.top, paddingBottom: bottomInset, backgroundColor: colors.nav, borderRightColor: colors.border }] :
          isTop ? [styles.topFrame, { paddingTop: insets.top, paddingHorizontal: edgePadding, backgroundColor: colors.background }] :
            [styles.bottomFrame, { paddingBottom: bottomInset, paddingHorizontal: edgePadding, backgroundColor: colors.background }],
        settingsIsFullScreen ? styles.hiddenForSettings : null,
        keyboardVisible && !isRail && !isTop ? styles.hiddenForKeyboard : null,
      ]}
    >
      <Animated.View
        style={[
          styles.dock,
          isRail ? [styles.railDock, { backgroundColor: colors.nav }] :
            isTop ? [styles.topDock, { backgroundColor: colors.card, borderColor: colors.border }] :
              [styles.bottomDock, { backgroundColor: colors.card, borderColor: colors.border }],
          { opacity: dockMotion, transform: [{ translateX: isRail ? dockOffset : 0 }, { translateY: isRail ? 0 : dockOffset }] },
        ]}
      >
        {state.routes.map((route: any, index: number) => {
          if (route.name === "gamification") return null;
          const { options } = descriptors[route.key];
          const focused = state.index === index;
          const title = options.title ?? route.name;
          const color = focused ? colors.accent : colors.muted;
          const label = typeof options.tabBarLabel === "string" ? options.tabBarLabel : title;
          const badge = options.tabBarBadge;
          const onPress = () => {
            const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };
          const onLongPress = () => emitter.emit({ type: "tabLongPress", target: route.key });
          const content = <MorphTabContent focused={focused} colors={colors} options={options} color={color} label={label} badge={badge} badgeText={badgeText} activeIndicatorForeground={activeIndicatorForeground} horizontal={horizontal} isRail={isRail} />;
          const buttonProps: any = {
            onPress,
            onLongPress,
            accessibilityRole: "tab",
            accessibilityLabel: options.tabBarAccessibilityLabel ?? label,
            accessibilityState: { selected: focused },
            testID: options.tabBarButtonTestID,
            style: styles.tabButton,
            children: content,
          };
          const button = options.tabBarButton
            ? options.tabBarButton(buttonProps)
            : <Pressable {...buttonProps} />;

          return (
            <View key={route.key} style={[styles.tabItem, isRail && styles.railItem]}>
              {button}
            </View>
          );
        })}
      </Animated.View>
    </View>
  );
}

export default function TabLayout() {
  const { theme, profile, contacts, requests, approvedConnectionRequestIds, seenConnectionRequestIds, seenConnectionApprovalIds, blockedAccounts, conversations, groups, groupConversations, seenMessageNotificationIds, gameUnlockRequests, dismissedGameUnlockRequestIds } = useStuTor();
  const colors = STUTOR_THEMES[theme];
  const { width, height } = useWindowDimensions();
  const platform = platformForLayout();
  const navigation = getResponsiveLayout(width, height, platform).navigation;
  const localUid = getStuTorFirebaseAuth()?.currentUser?.uid;
  const pendingGameUnlockReminderCount = profile?.role === "tutor" ? gameUnlockRequests.filter((request) => request.status === "pending" && !dismissedGameUnlockRequestIds.includes(request.id)).length : 0;
  const discoverNotificationCount = connectionNotificationCount({
    incomingRequests: requests,
    outgoingApprovals: approvedConnectionRequestIds,
    seenIncomingRequestIds: seenConnectionRequestIds,
    seenApprovalIds: seenConnectionApprovalIds,
    connectedUniqueIds: contacts.filter((contact) => contact.status === "connected").map((contact) => contact.uniqueId),
    blockedUniqueIds: blockedAccounts.map((account) => account.uniqueId),
  });
  const unreadPeople = uniqueUnreadPersonCount(
    contacts
      .filter((contact) => contact.status === "connected")
      .map((contact) => ({ personId: contact.uniqueId, personUid: contact.uid, messages: conversations[contact.id] || [] })),
    groups.map((group) => ({ conversationId: group.id, messages: groupConversations[group.id] || [] })),
    localUid,
    seenMessageNotificationIds,
  );

  return (
    <Tabs
      tabBar={(props) => <AdaptiveTabBar {...props} />}
      screenOptions={{
        // Screens switch immediately; the selected tab itself morphs with a spring.
        animation: "none",
        sceneStyle: { backgroundColor: colors.background },
        tabBarPosition: navigation === "top" ? "top" : navigation === "rail" ? "left" : "bottom",
        tabBarVariant: navigation === "rail" ? "material" : "uikit",
        tabBarLabelPosition: navigation === "bottom-horizontal" ? "beside-icon" : "below-icon",
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarBadgeStyle: { backgroundColor: colors.error, color: readableTextOn(colors.error, ["#FFFFFF", colors.text, colors.background]) },
        tabBarHideOnKeyboard: true,
        headerShown: false,
        tabBarButton: HapticTab as any,
        tabBarStyle: { backgroundColor: "transparent", borderTopWidth: 0, borderRightWidth: 0 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarAccessibilityLabel: "Home", tabBarButtonTestID: "tab-home", tabBarIcon: ({ color, focused }) => <MaterialIcons size={23} name={focused ? "home-filled" : "home"} color={color as string} /> }} />
      <Tabs.Screen name="discover" options={{ title: "Discover", tabBarAccessibilityLabel: "Discover", tabBarButtonTestID: "tab-discover", tabBarBadge: discoverNotificationCount ? (discoverNotificationCount > 99 ? "99+" : discoverNotificationCount) : undefined, tabBarIcon: ({ color, focused }) => <MaterialIcons size={23} name={focused ? "explore" : "explore"} color={color as string} /> }} />
      <Tabs.Screen name="messages" options={{ title: "Messages", tabBarAccessibilityLabel: "Messages", tabBarButtonTestID: "tab-messages", tabBarBadge: unreadPeople ? (unreadPeople > 99 ? "99+" : unreadPeople) : undefined, tabBarIcon: ({ color, focused }) => <MaterialIcons size={23} name={focused ? "forum" : "chat-bubble-outline"} color={color as string} /> }} />
      <Tabs.Screen name="schedule" options={{ title: "Schedule", tabBarAccessibilityLabel: "Schedule", tabBarButtonTestID: "tab-schedule", tabBarIcon: ({ color, focused }) => <MaterialIcons size={23} name={focused ? "calendar-month" : "calendar-today"} color={color as string} /> }} />
      <Tabs.Screen name="articles" options={{ title: "Articles", tabBarAccessibilityLabel: "Article Corner", tabBarButtonTestID: "tab-articles", tabBarIcon: ({ color, focused }) => <MaterialIcons size={23} name={focused ? "auto-stories" : "menu-book"} color={color as string} /> }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarAccessibilityLabel: "Profile", tabBarButtonTestID: "tab-profile", tabBarBadge: pendingGameUnlockReminderCount ? (pendingGameUnlockReminderCount > 99 ? "99+" : pendingGameUnlockReminderCount) : undefined, tabBarIcon: ({ color, focused }) => <MaterialIcons size={23} name={focused ? "person" : "person-outline"} color={color as string} /> }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  frame: { zIndex: 10, flexShrink: 0 },
  hiddenForSettings: { display: "none" },
  hiddenForKeyboard: { display: "none" },
  bottomFrame: { width: "100%", alignItems: "center" },
  topFrame: { width: "100%", alignItems: "center" },
  railFrame: { width: 78, flex: 1, borderRightWidth: StyleSheet.hairlineWidth },
  dock: { flexDirection: "row", alignItems: "center" },
  bottomDock: { width: "100%", maxWidth: 620, minHeight: 72, padding: 5, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth, shadowColor: "#000000", shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 5 }, elevation: 9 },
  topDock: { width: "100%", maxWidth: 860, minHeight: 64, padding: 5, borderRadius: 21, borderWidth: StyleSheet.hairlineWidth },
  railDock: { flex: 1, flexDirection: "column", justifyContent: "center", paddingHorizontal: 6, paddingVertical: 18, gap: 10 },
  tabItem: { flex: 1, minWidth: 48, minHeight: 48 },
  railItem: { flex: 0, width: "100%", minHeight: 66 },
  tabButton: { flex: 1, minWidth: 48, minHeight: 48, justifyContent: "center", borderRadius: 18 },
  itemContent: { alignItems: "center", justifyContent: "center", gap: 3, minHeight: 56, paddingHorizontal: 2, borderRadius: 18 },
  horizontalItemContent: { flexDirection: "row", gap: 8, paddingHorizontal: 11 },
  railItemContent: { minHeight: 64, gap: 3, paddingVertical: 4 },
  iconIndicator: { width: 48, height: 32, borderRadius: 12, alignItems: "center", justifyContent: "center", position: "relative" },
  horizontalIndicator: { width: 40, height: 38, borderRadius: 12 },
  railIndicator: { width: 48, height: 32, borderRadius: 12 },
  itemLabel: { fontSize: 10, lineHeight: 14, fontWeight: "700", textAlign: "center", includeFontPadding: false },
  horizontalLabel: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  railLabel: { fontSize: 10, lineHeight: 13, fontWeight: "700" },
  activeMarker: { width: 30, height: 4, borderRadius: 0, marginTop: 2 },
  horizontalActiveMarker: { width: 4, height: 24, borderRadius: 0, marginTop: 0, marginLeft: 3 },
  railActiveMarker: { width: 30, height: 4, borderRadius: 0, marginTop: 2 },
  badge: { position: "absolute", top: -3, right: -7, minWidth: 16, height: 16, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  badgeLabel: { fontSize: 9, lineHeight: 11, fontWeight: "900", includeFontPadding: false },
});
