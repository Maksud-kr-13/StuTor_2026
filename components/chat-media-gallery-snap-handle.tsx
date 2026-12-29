import { StyleSheet, View, type PanResponderInstance } from "react-native";

export type ChatMediaGallerySnapHandleProps = {
  panHandlers: PanResponderInstance["panHandlers"];
  selectedSnapIndex: number;
  snapCount: number;
  activeSnap: string;
  handleColor: string;
  onAccessibilityAction: (event: {
    nativeEvent: { actionName: string };
  }) => void;
  onKeyboardSnap?: (key: string) => void;
};

export function ChatMediaGallerySnapHandle({
  panHandlers,
  selectedSnapIndex,
  snapCount,
  activeSnap,
  handleColor,
  onAccessibilityAction,
}: ChatMediaGallerySnapHandleProps) {
  return (
    <View
      {...panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Resize photo and video gallery"
      accessibilityHint="Drag up or down to change the gallery height"
      accessibilityValue={{
        min: 0,
        max: snapCount - 1,
        now: selectedSnapIndex,
        text: `${activeSnap} height`,
      }}
      accessibilityActions={[
        { name: "increment", label: "Increase gallery height" },
        { name: "decrement", label: "Decrease gallery height" },
      ]}
      onAccessibilityAction={onAccessibilityAction}
      hitSlop={{ top: 8, bottom: 8, left: 24, right: 24 }}
      style={styles.handleHitArea}
    >
      <View style={[styles.handle, { backgroundColor: handleColor }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  handleHitArea: {
    alignSelf: "center",
    width: 96,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  handle: { width: 42, height: 4, borderRadius: 4 },
});
