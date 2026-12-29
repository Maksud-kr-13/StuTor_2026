import type { BottomTabBarButtonProps } from "expo-router/js-tabs";
import * as Haptics from "expo-haptics";
import { useRef, useState } from "react";
import { Animated, Pressable } from "react-native";

export function HapticTab(props: BottomTabBarButtonProps) {
  const [scale] = useState(() => new Animated.Value(1));
  const hovered = useRef(false);
  const animate = (value: number, duration = 140) => Animated.timing(scale, { toValue: value, duration, useNativeDriver: true }).start();
  const pressableProps = { ...(props as any) };
  delete pressableProps.href;
  delete pressableProps.pressColor;
  delete pressableProps.pressOpacity;
  return (
    <Animated.View style={{ flex: 1, transform: [{ scale }] }}>
      <Pressable
        {...pressableProps}
        onHoverIn={() => {
          hovered.current = true;
          animate(1.02, 110);
        }}
        onHoverOut={() => {
          hovered.current = false;
          animate(1, 130);
        }}
        onPressIn={(ev) => {
          animate(0.96, 90);
          if (process.env.EXPO_OS === "ios") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          props.onPressIn?.(ev);
        }}
        onPressOut={(ev) => {
          animate(hovered.current ? 1.02 : 1, 120);
          props.onPressOut?.(ev);
        }}
      />
    </Animated.View>
  );
}
