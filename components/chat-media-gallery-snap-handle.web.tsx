import type { KeyboardEvent } from "react";
import { View } from "react-native";
import type { ChatMediaGallerySnapHandleProps } from "./chat-media-gallery-snap-handle";

const SNAP_KEYS = new Set([
  "ArrowUp",
  "ArrowRight",
  "ArrowDown",
  "ArrowLeft",
  "Home",
  "End",
]);

export function ChatMediaGallerySnapHandle({
  panHandlers,
  selectedSnapIndex,
  snapCount,
  activeSnap,
  handleColor,
  onAccessibilityAction,
  onKeyboardSnap,
}: ChatMediaGallerySnapHandleProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!SNAP_KEYS.has(event.key)) return;
    event.preventDefault();
    onKeyboardSnap?.(event.key);
  };

  return (
    <div
      role="slider"
      aria-label="Resize photo and video gallery"
      aria-valuemin={0}
      aria-valuemax={snapCount - 1}
      aria-valuenow={selectedSnapIndex}
      aria-valuetext={`${activeSnap} height`}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      style={styles.handleTarget}
    >
      <View
        {...panHandlers}
        accessible={false}
        onAccessibilityAction={onAccessibilityAction}
        style={styles.handleHitArea}
      >
        <View style={[styles.handle, { backgroundColor: handleColor }]} />
      </View>
    </div>
  );
}

const styles = {
  handleTarget: {
    alignSelf: "center",
    width: 96,
    height: 30,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    outline: "none",
  } as const,
  handleHitArea: {
    alignSelf: "center",
    width: 96,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  } as const,
  handle: { width: 42, height: 4, borderRadius: 4 } as const,
};
