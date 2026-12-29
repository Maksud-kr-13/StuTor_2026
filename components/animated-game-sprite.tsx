import { useEffect } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from "react-native-reanimated";

import { hasUsableBoardDimensions } from "@/lib/bounce-breaker-render";

export type GameSpriteMotion = {
  x?: number;
  y: number;
  opacity?: number;
  ttl?: number;
  laser?: boolean;
};

export type RegisterGameSprite = (id: number, motion: SharedValue<GameSpriteMotion> | null) => void;

type AnimatedGameSpriteProps = {
  id: number;
  initial: GameSpriteMotion;
  register: RegisterGameSprite;
  style: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  positionMode?: "xy" | "y";
  /** When present, use transforms instead of changing Yoga left/top every frame. */
  boardWidth?: number;
  boardHeight?: number;
  fillColor?: string;
  laserColor?: string;
  accessibilityLabel?: string;
};

/** A stable React sprite whose changing position/opacity/color is driven by a Reanimated shared value. */
export function AnimatedGameSprite({
  id,
  initial,
  register,
  style,
  children,
  positionMode = "xy",
  boardWidth,
  boardHeight,
  fillColor,
  laserColor,
  accessibilityLabel,
}: AnimatedGameSpriteProps) {
  const motion = useSharedValue<GameSpriteMotion>(initial);
  const usePixelTransform = positionMode === "xy" && hasUsableBoardDimensions(boardWidth ?? 0, boardHeight ?? 0);

  useEffect(() => {
    motion.value = initial;
    register(id, motion);
    return () => register(id, null);
  }, [id, initial, motion, register]);

  const animatedStyle = useAnimatedStyle(() => ({
    ...(usePixelTransform
      ? {
          left: 0,
          top: 0,
          transform: [
            { translateX: (motion.value.x ?? 0) * (boardWidth ?? 0) },
            { translateY: motion.value.y * (boardHeight ?? 0) },
          ],
        }
      : {
          ...(positionMode === "xy" ? { left: `${(motion.value.x ?? 0) * 100}%` } : {}),
          top: `${Math.max(positionMode === "y" ? -18 : 0, motion.value.y * 100)}%`,
        }),
    opacity: motion.value.opacity ?? motion.value.ttl ?? 1,
    ...(fillColor ? { backgroundColor: motion.value.laser ? laserColor ?? fillColor : fillColor } : {}),
  }), [boardHeight, boardWidth, positionMode, usePixelTransform]);

  return (
    <Animated.View
      accessibilityLabel={accessibilityLabel}
      pointerEvents="none"
      style={[style, animatedStyle]}
    >
      {children}
    </Animated.View>
  );
}
