import { usePathname } from "expo-router";
import { NavigationBar } from "expo-navigation-bar";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect, type ReactNode } from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";

import { useStuTor } from "@/lib/stutor-state";
import { getStuTorSystemChrome } from "@/lib/system-chrome";

/** Paint the native root AND the React surface; Android's bars are transparent. */
export function StuTorAppSurface({ children }: { children: ReactNode }) {
  const { theme } = useStuTor();
  const pathname = usePathname();
  const { backgroundColor, iconStyle, hidden } = getStuTorSystemChrome(
    theme,
    pathname,
  );

  useEffect(() => {
    if (Platform.OS === "web") return;
    const applyChrome = () => {
      // Native window pixels are visible during transitions and outside safe content.
      void SystemUI.setBackgroundColorAsync(backgroundColor).catch(
        () => undefined,
      );
      StatusBar.setStyle(iconStyle);
      StatusBar.setHidden(hidden);
      if (Platform.OS === "android") {
        NavigationBar.setStyle(iconStyle);
        NavigationBar.setHidden(hidden);
      }
    };
    applyChrome();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") applyChrome();
    });
    return () => subscription.remove();
  }, [backgroundColor, hidden, iconStyle]);

  return (
    <View style={[styles.surface, { backgroundColor }]}>
      <StatusBar style={iconStyle} hidden={hidden} />
      {Platform.OS === "android" ? (
        <NavigationBar style={iconStyle} hidden={hidden} />
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ surface: { flex: 1 } });
