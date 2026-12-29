import { StyleSheet, View, type PanResponderInstance } from "react-native";

export type GiphySnapHandleProps = {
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

export function GiphySnapHandle({
  panHandlers,
  selectedSnapIndex,
  snapCount,
  activeSnap,
  handleColor,
  onAccessibilityAction,
}: GiphySnapHandleProps) {
  return (
    <View
      {...panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Resize emoji, GIF, and sticker picker"
      accessibilityHint="Drag up or down to change the picker height"
      accessibilityValue={{
        min: 0,
        max: snapCount - 1,
        now: selectedSnapIndex,
        text: `${activeSnap} height`,
      }}
      accessibilityActions={[
        { name: "increment", label: "Increase picker height" },
        { name: "decrement", label: "Decrease picker height" },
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
