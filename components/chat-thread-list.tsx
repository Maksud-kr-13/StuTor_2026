import { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Platform, View, type FlatListProps } from "react-native";
import { isNearLatestChatOffset, type ChatListItem } from "../lib/chat-performance-utils";

type Props = FlatListProps<ChatListItem> & {
  onHistoryInteraction?: () => void;
  onManualScrollInteraction?: () => void;
};
type WebScrollableNode = { scrollToEnd?: (options?: { animated?: boolean }) => void; scrollTop: number; clientHeight: number; scrollHeight: number };
type FlatListWithScrollableNode = FlatList<ChatListItem> & { getScrollableNode?: () => WebScrollableNode | null };

/** Use the host ScrollView on Web (RNW FlatList scrollToEnd is unreliable after content hydration). */
export function scrollChatThreadToLatest(list: FlatList<ChatListItem> | null, animated = false) {
  if (!list) return;
  if (Platform.OS === "web") {
    const node = (list as FlatListWithScrollableNode).getScrollableNode?.();
    if (typeof node?.scrollToEnd === "function") { node.scrollToEnd({ animated }); return; }
  }
  list.scrollToEnd({ animated });
}

/** Upright chronological rows. For long history, measure/land on the true last row before reveal. */
export const ChatThreadList = forwardRef<FlatList<ChatListItem>, Props>(
  function ChatThreadList({ onHistoryInteraction, onManualScrollInteraction, style, onLayout, onContentSizeChange, onScroll, onScrollBeginDrag, onScrollToIndexFailed, maintainVisibleContentPosition, ...props }, ref) {
    const list = useRef<FlatList<ChatListItem>>(null);
    const [placed, setPlaced] = useState(false);
    const placedRef = useRef(false);
    const viewabilityHandlerRef = useRef(props.onViewableItemsChanged);
    viewabilityHandlerRef.current = props.onViewableItemsChanged;
    const onViewableItemsChanged = useRef<NonNullable<FlatListProps<ChatListItem>["onViewableItemsChanged"]>>((info) => {
      if (placedRef.current) viewabilityHandlerRef.current?.(info);
    }).current;
    const historyInteractionHandlerRef = useRef(onHistoryInteraction);
    historyInteractionHandlerRef.current = onHistoryInteraction;
    const manualScrollInteractionHandlerRef = useRef(onManualScrollInteraction);
    manualScrollInteractionHandlerRef.current = onManualScrollInteraction;
    const initial = useRef(true);
    const attempts = useRef(0);
    const scheduled = useRef(false);
    const viewport = useRef(0);
    const content = useRef(0);
    const previousMeasuredHeight = useRef(0);
    const stableHeightFrames = useRef(0);
    const frames = useRef<number[]>([]);
    const dataLength = props.data?.length ?? 0;
    const reveal = useCallback(() => { initial.current = false; placedRef.current = true; setPlaced(true); }, []);
    const placeInitially = useCallback(() => {
      if (!initial.current || scheduled.current || !dataLength) return;
      scheduled.current = true;
      const frame = requestAnimationFrame(() => {
        scheduled.current = false;
        if (!initial.current) return;
        const targetIndex = dataLength - 1;
        const initialCount = props.initialNumToRender ?? 10;
        if (Platform.OS === "web") {
          const node = (list.current as FlatListWithScrollableNode | null)?.getScrollableNode?.();
          const contentHeight = node?.scrollHeight ?? content.current;
          const viewportHeight = node?.clientHeight ?? viewport.current;
          const underMeasured = targetIndex >= initialCount && contentHeight <= viewportHeight + 2;
          if (underMeasured && attempts.current < 48) {
            attempts.current += 1;
            placeInitially();
            return;
          }
          if (underMeasured) { list.current?.scrollToIndex({ index: targetIndex, animated: false, viewPosition: 1 }); return; }
          scrollChatThreadToLatest(list.current, false);
          const verifyFrame = requestAnimationFrame(() => {
            const measured = (list.current as FlatListWithScrollableNode | null)?.getScrollableNode?.();
            const measuredHeight = measured?.scrollHeight ?? content.current;
            const measuredViewport = measured?.clientHeight ?? viewport.current;
            const offset = measured?.scrollTop ?? 0;
            const atLatest = Boolean(measured && isNearLatestChatOffset(offset, measuredHeight, measuredViewport, 4));
            if (measuredHeight > previousMeasuredHeight.current + 2) {
              previousMeasuredHeight.current = measuredHeight;
              stableHeightFrames.current = 0;
            } else {
              stableHeightFrames.current += 1;
            }
            const measurementSettled = targetIndex < initialCount || stableHeightFrames.current >= 4;
            if (atLatest && measurementSettled) { reveal(); return; }
            if (attempts.current < 48) { attempts.current += 1; placeInitially(); }
            else if (targetIndex >= initialCount) list.current?.scrollToIndex({ index: targetIndex, animated: false, viewPosition: 1 });
            else reveal();
          });
          frames.current.push(verifyFrame);
          return;
        }
        if (targetIndex >= initialCount) { list.current?.scrollToIndex({ index: targetIndex, animated: false, viewPosition: 1 }); return; }
        scrollChatThreadToLatest(list.current, false);
        if (content.current > 0 && content.current <= viewport.current) reveal();
      });
      frames.current.push(frame);
    }, [dataLength, props.initialNumToRender, reveal]);
    const handleScrollToIndexFailed = useCallback((info: { index: number; highestMeasuredFrameIndex: number; averageItemLength: number }) => {
      onScrollToIndexFailed?.(info);
      const targetIndex = (props.data?.length ?? 0) - 1;
      if (!initial.current || info.index !== targetIndex || attempts.current >= 8) return;
      attempts.current += 1;
      list.current?.scrollToOffset({ offset: Math.max(0, info.averageItemLength * targetIndex), animated: false });
      const frame = requestAnimationFrame(() => {
        if (initial.current) list.current?.scrollToIndex({ index: targetIndex, animated: false, viewPosition: 1 });
      });
      frames.current.push(frame);
    }, [onScrollToIndexFailed, props.data?.length]);
    const historyInteraction = useCallback(() => {
      reveal();
      historyInteractionHandlerRef.current?.();
    }, [reveal]);
    const manualScrollInteraction = useCallback(() => {
      historyInteraction();
      manualScrollInteractionHandlerRef.current?.();
    }, [historyInteraction]);
    const renderItem = useCallback<NonNullable<FlatListProps<ChatListItem>["renderItem"]>>((info) => (
      <View onStartShouldSetResponderCapture={() => { historyInteraction(); return false; }}>
        {props.renderItem?.(info) ?? null}
      </View>
    ), [historyInteraction, props.renderItem]);
    useEffect(() => () => { frames.current.forEach(cancelAnimationFrame); }, []);
    useEffect(() => {
      if (initial.current) { attempts.current = 0; previousMeasuredHeight.current = 0; stableHeightFrames.current = 0; }
      placeInitially();
    }, [dataLength, placeInitially]);

    const webInput = Platform.OS === "web" ? {
      onWheelCapture: manualScrollInteraction,
      onTouchMoveCapture: manualScrollInteraction,
    } : {};

    return <View
      style={style}
      {...webInput}
    >
      <FlatList
        {...props}
        onViewableItemsChanged={onViewableItemsChanged}
        renderItem={renderItem}
        ref={(instance) => {
          list.current = instance;
          if (typeof ref === "function") ref(instance);
          else if (ref) ref.current = instance;
        }}
        inverted={false}
        pointerEvents={placed || !props.data?.length ? "auto" : "none"}
        style={{ flex: 1, opacity: placed || !props.data?.length ? 1 : 0 }}
        maintainVisibleContentPosition={placed ? maintainVisibleContentPosition : undefined}
        onLayout={(event) => { viewport.current = event.nativeEvent.layout.height; onLayout?.(event); placeInitially(); }}
        onContentSizeChange={(width, height) => { content.current = height; onContentSizeChange?.(width, height); placeInitially(); }}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        onScroll={(event) => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          const initialCount = props.initialNumToRender ?? 10;
          const mayReveal = dataLength <= initialCount || (Platform.OS === "web"
            ? stableHeightFrames.current >= 4
            : contentSize.height > layoutMeasurement.height + 2);
          if (initial.current && mayReveal && isNearLatestChatOffset(contentOffset.y, contentSize.height, layoutMeasurement.height, 2)) reveal();
          onScroll?.(event);
        }}
        onScrollBeginDrag={(event) => { manualScrollInteraction(); onScrollBeginDrag?.(event); }}
      />
    </View>;
  },
);
