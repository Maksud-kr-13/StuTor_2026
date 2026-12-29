import { memo, type ReactNode } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

export type TrafficPositionValues = Record<number, number>;

type MovingEntityProps = {
  entityId: number;
  initialY: number;
  positions: SharedValue<TrafficPositionValues>;
  roadHeight: number;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
  accessibilityLabel?: string;
};

export const TrafficRaiderMovingEntity = memo(function TrafficRaiderMovingEntity({
  entityId,
  initialY,
  positions,
  roadHeight,
  style,
  children,
  accessibilityLabel,
}: MovingEntityProps) {
  const positionStyle = useAnimatedStyle(() => {
    const y = positions.value[entityId] ?? initialY;
    return { top: Math.max(-0.18, y) * Math.max(1, roadHeight) };
  }, [entityId, initialY, roadHeight]);

  return (
    <Animated.View
      pointerEvents="none"
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}
      style={[style, positionStyle]}
    >
      {children}
    </Animated.View>
  );
});

type RoadMarkProps = {
  offset: SharedValue<number>;
  basePercent: number;
  multiplier?: number;
  period: number;
  subtractPercent: number;
  style: StyleProp<ViewStyle>;
};

export const TrafficRaiderRoadMark = memo(function TrafficRaiderRoadMark({
  offset,
  basePercent,
  multiplier = 1,
  period,
  subtractPercent,
  style,
}: RoadMarkProps) {
  const positionStyle = useAnimatedStyle(() => {
    const top = ((basePercent + offset.value * multiplier) % period) - subtractPercent;
    return { top: `${top}%` };
  }, [basePercent, multiplier, period, subtractPercent]);

  return <Animated.View pointerEvents="none" style={[style, positionStyle]} />;
});
