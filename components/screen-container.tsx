import { View, type ViewProps } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { cn } from "@/lib/utils";
import { useStuTor } from "@/lib/stutor-state";
import { STUTOR_THEMES } from "@/lib/stutor-utils";

export interface ScreenContainerProps extends ViewProps {
  /** Device edges that protect tappable content from system bars and cutouts. */
  edges?: Edge[];
  /** Tailwind className for the content area. */
  className?: string;
  /** Additional className for the outer background layer. */
  containerClassName?: string;
  /** Additional className for the inner safe-area layer. */
  safeAreaClassName?: string;
}

/** Paint the whole window with StuTor's palette while keeping content safe. */
export function ScreenContainer({
  children,
  edges = ["top", "bottom", "left", "right"],
  className,
  containerClassName,
  safeAreaClassName,
  style,
  ...props
}: ScreenContainerProps) {
  const { theme } = useStuTor();
  const palette = STUTOR_THEMES[theme];
  return (
    <View
      className={cn("flex-1", containerClassName)}
      {...props}
      style={{ flex: 1, minHeight: 0, backgroundColor: palette.background }}
    >
      <SafeAreaView
        edges={edges}
        className={cn("flex-1", safeAreaClassName)}
        style={[{ flex: 1, minHeight: 0, backgroundColor: palette.background }, style]}
      >
        <View className={cn("flex-1", className)} style={{ flex: 1, minHeight: 0 }}>{children}</View>
      </SafeAreaView>
    </View>
  );
}
