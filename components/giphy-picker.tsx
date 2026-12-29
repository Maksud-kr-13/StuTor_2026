import { Image as ExpoImage } from "expo-image";
import * as Network from "expo-network";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  ActivityIndicator,
  Animated,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GiphySnapHandle } from "@/components/giphy-snap-handle";
import { AppIcon, useStuTorPalette } from "@/components/stutor-ui";
import { getApiBaseUrl } from "@/constants/oauth";
import { giphySearchRetryDelay, shouldRetryGiphySearch } from "@/lib/giphy-retry-policy";
import { trpc } from "@/lib/trpc";
import { getGiphyAspectRatio } from "@/lib/giphy-picker-layout";
import {
  getGiphyPickerLayout,
  GIPHY_TILE_ASPECT_RATIO,
} from "@/lib/giphy-picker-layout";
import {
  getGiphySheetChromeMetrics,
  getGiphySheetMetrics,
  getNearestGiphySheetSnapPoint,
  GIPHY_SHEET_SNAP_POINTS,
  type GiphySheetSnapPoint,
} from "@/lib/giphy-sheet-layout";

export type GiphyPickerItem = {
  id: string;
  type: "gif" | "sticker";
  title: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
};

type PickerMode = "emoji" | "gif" | "sticker";

type GiphyPickerProps = {
  visible: boolean;
  onClose: () => void;
  onSelect: (item: GiphyPickerItem) => void;
  onSelectEmoji: (emoji: string) => void;
};

const EMOJI_OPTIONS = [
  { emoji: "😀", label: "grinning face" },
  { emoji: "😃", label: "smiling face" },
  { emoji: "😄", label: "smile" },
  { emoji: "😁", label: "beaming face" },
  { emoji: "😆", label: "laughing" },
  { emoji: "😅", label: "smile sweat" },
  { emoji: "😂", label: "tears of joy" },
  { emoji: "🤣", label: "rofl" },
  { emoji: "🥲", label: "smiling tear" },
  { emoji: "😊", label: "blush" },
  { emoji: "😍", label: "heart eyes" },
  { emoji: "🥰", label: "smiling hearts" },
  { emoji: "😘", label: "kiss" },
  { emoji: "😎", label: "cool" },
  { emoji: "🤔", label: "thinking" },
  { emoji: "🫡", label: "salute" },
  { emoji: "🤗", label: "hug" },
  { emoji: "🥳", label: "celebration" },
  { emoji: "😮", label: "surprised" },
  { emoji: "😭", label: "crying" },
  { emoji: "🙏", label: "thanks please" },
  { emoji: "👏", label: "clap" },
  { emoji: "🙌", label: "hooray" },
  { emoji: "👍", label: "thumbs up" },
  { emoji: "👀", label: "eyes" },
  { emoji: "💪", label: "strong" },
  { emoji: "🫶", label: "heart hands" },
  { emoji: "❤️", label: "red heart" },
  { emoji: "💙", label: "blue heart" },
  { emoji: "✨", label: "sparkles" },
  { emoji: "🎉", label: "party" },
  { emoji: "🔥", label: "fire" },
  { emoji: "🌟", label: "star" },
  { emoji: "✅", label: "check" },
  { emoji: "💡", label: "idea" },
  { emoji: "📚", label: "books study" },
  { emoji: "📝", label: "memo notes" },
  { emoji: "🎓", label: "graduation" },
  { emoji: "🧠", label: "brain" },
  { emoji: "☕", label: "coffee" },
  { emoji: "🌈", label: "rainbow" },
  { emoji: "🤝", label: "handshake" },
];

const INITIAL_RESULT_LIMIT = 24;

export function GiphyPicker({
  visible,
  onClose,
  onSelect,
  onSelectEmoji,
}: GiphyPickerProps) {
  const palette = useStuTorPalette();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { isTablet, columns, maxWidth } = getGiphyPickerLayout(width);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const expandedWindowSize = useRef({ width, height });
  const [androidResizeDelta, setAndroidResizeDelta] = useState(0);
  const androidResizeHeight =
    Platform.OS === "android" ? androidResizeDelta : 0;
  const keyboardSpace = keyboardVisible
    ? Math.max(
        0,
        keyboardHeight - (Platform.OS === "android" ? androidResizeHeight : 0),
      )
    : 0;
  const availableHeight = Math.max(0, height - keyboardSpace);
  const sheetBottomInset = keyboardVisible ? 0 : Math.max(insets.bottom, 0);
  const sheetMetrics = useMemo(
    () =>
      getGiphySheetMetrics({
        height: availableHeight,
        topInset: insets.top,
        bottomInset: sheetBottomInset,
      }),
    [availableHeight, insets.top, sheetBottomInset],
  );
  const [activeSnap, setActiveSnap] = useState<GiphySheetSnapPoint>("half");
  const activeSnapRef = useRef<GiphySheetSnapPoint>("half");
  const sheetHeight = useRef(
    new Animated.Value(sheetMetrics.snapHeights.half),
  ).current;
  const currentHeight = useRef(sheetMetrics.snapHeights.half);
  const dragStartHeight = useRef(sheetMetrics.snapHeights.half);
  const isDragging = useRef(false);
  const wasVisible = useRef(false);
  const [mode, setMode] = useState<PickerMode>("emoji");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const isDebouncing = query.trim() !== debouncedQuery;
  const apiBaseUrl = getApiBaseUrl();
  const nativeApiUnavailable = Platform.OS !== "web" && !apiBaseUrl;

  const setSnapPoint = useCallback(
    (snapPoint: GiphySheetSnapPoint) => {
      const nextHeight = sheetMetrics.snapHeights[snapPoint];
      activeSnapRef.current = snapPoint;
      currentHeight.current = nextHeight;
      setActiveSnap(snapPoint);
      sheetHeight.stopAnimation();
      Animated.spring(sheetHeight, {
        toValue: nextHeight,
        damping: 26,
        stiffness: 230,
        mass: 0.85,
        useNativeDriver: false,
      }).start();
    },
    [sheetHeight, sheetMetrics],
  );

  const finishDrag = useCallback(
    (heightAtRelease: number) => {
      isDragging.current = false;
      setSnapPoint(
        getNearestGiphySheetSnapPoint(heightAtRelease, sheetMetrics),
      );
    },
    [setSnapPoint, sheetMetrics],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        // This responder is attached only to the handle hit area. The media list
        // keeps ownership of its own vertical scrolling gestures.
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          isDragging.current = true;
          dragStartHeight.current = currentHeight.current;
          sheetHeight.stopAnimation();
        },
        onPanResponderMove: (_event, gestureState) => {
          const nextHeight = Math.min(
            sheetMetrics.maxHeight,
            Math.max(
              sheetMetrics.minHeight,
              dragStartHeight.current - gestureState.dy,
            ),
          );
          currentHeight.current = nextHeight;
          sheetHeight.setValue(nextHeight);
        },
        onPanResponderRelease: (_event, gestureState) =>
          finishDrag(dragStartHeight.current - gestureState.dy),
        onPanResponderTerminate: (_event, gestureState) =>
          finishDrag(dragStartHeight.current - gestureState.dy),
      }),
    [finishDrag, sheetHeight, sheetMetrics],
  );

  useEffect(() => {
    if (!visible) {
      wasVisible.current = false;
      return;
    }
    if (wasVisible.current) return;
    wasVisible.current = true;
    activeSnapRef.current = "half";
    setActiveSnap("half");
    currentHeight.current = sheetMetrics.snapHeights.half;
    sheetHeight.setValue(sheetMetrics.snapHeights.half);
  }, [sheetHeight, sheetMetrics.snapHeights.half, visible]);

  useEffect(() => {
    if (!visible || isDragging.current) return;
    const nextHeight = sheetMetrics.snapHeights[activeSnapRef.current];
    currentHeight.current = nextHeight;
    sheetHeight.setValue(nextHeight);
  }, [sheetHeight, sheetMetrics, visible]);

  useEffect(() => {
    if (!keyboardVisible) {
      expandedWindowSize.current = { width, height };
      setAndroidResizeDelta(0);
      return;
    }
    setAndroidResizeDelta(
      Math.max(0, expandedWindowSize.current.height - height),
    );
  }, [height, keyboardVisible, width]);

  useEffect(() => {
    if (!visible || mode === "emoji") return;
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [mode, query, visible]);

  const search = trpc.giphy.search.useInfiniteQuery(
    {
      type: mode === "sticker" ? "sticker" : "gif",
      query: debouncedQuery,
      limit: INITIAL_RESULT_LIMIT,
    },
    {
      enabled: visible && mode !== "emoji" && !isDebouncing && !nativeApiUnavailable,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      staleTime: 90_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) =>
        shouldRetryGiphySearch(failureCount, error.data?.code),
      retryDelay: giphySearchRetryDelay,
      refetchOnReconnect: true,
    },
  );
  const refetchGiphySearch = search.refetch;

  useEffect(() => {
    if (!visible || mode === "emoji" || nativeApiUnavailable) return;
    const refetch = () => void refetchGiphySearch();

    if (Platform.OS === "web") {
      window.addEventListener("online", refetch);
      return () => window.removeEventListener("online", refetch);
    }

    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refetch();
    });
    const networkSubscription = Network.addNetworkStateListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) refetch();
    });
    return () => {
      appStateSubscription.remove();
      networkSubscription.remove();
    };
  }, [mode, nativeApiUnavailable, refetchGiphySearch, visible]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSubscription = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates.height);
      setKeyboardVisible(true);
    });
    const hideSubscription = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      setKeyboardVisible(false);
    });
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  const closePicker = () => {
    setQuery("");
    setDebouncedQuery("");
    setMode("emoji");
    onClose();
  };

  const selectMode = (nextMode: PickerMode) => {
    setMode(nextMode);
    setQuery("");
    setDebouncedQuery("");
  };

  const handleQueryChange = (nextQuery: string) => {
    setQuery(nextQuery);
  };

  const handleHandleAccessibilityAction = ({
    nativeEvent,
  }: {
    nativeEvent: { actionName: string };
  }) => {
    const currentIndex = GIPHY_SHEET_SNAP_POINTS.findIndex(
      (point) => point.id === activeSnapRef.current,
    );
    if (nativeEvent.actionName === "increment") {
      const nextPoint =
        GIPHY_SHEET_SNAP_POINTS[
          Math.min(GIPHY_SHEET_SNAP_POINTS.length - 1, currentIndex + 1)
        ];
      if (nextPoint) setSnapPoint(nextPoint.id);
    }
    if (nativeEvent.actionName === "decrement") {
      const nextPoint = GIPHY_SHEET_SNAP_POINTS[Math.max(0, currentIndex - 1)];
      if (nextPoint) setSnapPoint(nextPoint.id);
    }
  };

  const handleHandleKeyDown = (key: string) => {
    const currentIndex = GIPHY_SHEET_SNAP_POINTS.findIndex(
      (point) => point.id === activeSnapRef.current,
    );
    const direction =
      key === "ArrowUp" || key === "ArrowRight"
        ? 1
        : key === "ArrowDown" || key === "ArrowLeft"
          ? -1
          : key === "Home"
            ? -currentIndex
            : key === "End"
              ? GIPHY_SHEET_SNAP_POINTS.length - 1 - currentIndex
              : 0;
    if (!direction) return;
    const nextPoint =
      GIPHY_SHEET_SNAP_POINTS[
        Math.min(
          GIPHY_SHEET_SNAP_POINTS.length - 1,
          Math.max(0, currentIndex + direction),
        )
      ];
    if (nextPoint) setSnapPoint(nextPoint.id);
  };
  const items = search.data?.pages.flatMap((page) => page.items) || [];
  const loadNextPage = () => {
    if (search.hasNextPage && !search.isFetchingNextPage) {
      void search.fetchNextPage();
    }
  };
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredEmojis = normalizedQuery
    ? EMOJI_OPTIONS.filter(
        (item) =>
          item.label.includes(normalizedQuery) ||
          item.emoji.includes(normalizedQuery),
      )
    : EMOJI_OPTIONS;
  const giphyErrorMessage = search.error?.message.toLocaleLowerCase() || "";
  const isMissingGiphyKey =
    giphyErrorMessage.includes("not configured yet") ||
    false;
  const isInvalidGiphyKey = giphyErrorMessage.includes("not configured correctly");
  const isRateLimited = search.error?.data?.code === "TOO_MANY_REQUESTS";
  const isGiphyUpstreamUnavailable = search.error?.data?.code === "BAD_GATEWAY";
  const giphyMediaLabel = mode === "sticker" ? "GIPHY stickers" : "GIFs";
  const searchPlaceholder =
    mode === "emoji"
      ? "Search emojis"
      : mode === "gif"
        ? "Search GIFs"
        : "Search GIPHY stickers";
  const selectedSnapIndex = GIPHY_SHEET_SNAP_POINTS.findIndex(
    (point) => point.id === activeSnap,
  );
  const sheetChrome = useMemo(
    () =>
      getGiphySheetChromeMetrics({
        sheetHeight: sheetMetrics.snapHeights[activeSnap],
        width,
        columns,
      }),
    [activeSnap, columns, sheetMetrics.snapHeights, width],
  );
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={closePicker}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={
          Platform.OS === "ios"
            ? "padding"
            : Platform.OS === "android"
              ? "height"
              : undefined
        }
      >
        <View style={[styles.backdrop, isTablet && styles.tabletBackdrop]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closePicker}
            accessibilityLabel="Close emoji, GIF, and sticker picker"
          />
          <Animated.View
            style={[
              styles.sheet,
              isTablet && styles.tabletSheet,
              {
                backgroundColor: palette.card,
                height: sheetHeight,
                maxWidth,
                marginBottom: isTablet ? 0 : sheetBottomInset,
                paddingHorizontal: sheetChrome.sheetPaddingHorizontal,
                paddingTop: sheetChrome.sheetPaddingTop,
                paddingBottom: sheetChrome.sheetPaddingBottom,
                gap: sheetChrome.gap,
              },
            ]}
          >
            <GiphySnapHandle
              panHandlers={panResponder.panHandlers}
              selectedSnapIndex={selectedSnapIndex}
              snapCount={GIPHY_SHEET_SNAP_POINTS.length}
              activeSnap={activeSnap}
              handleColor={palette.border}
              onAccessibilityAction={handleHandleAccessibilityAction}
              onKeyboardSnap={handleHandleKeyDown}
            />
            <View
              style={[
                styles.searchRow,
                { marginBottom: sheetChrome.searchCategoryGap },
              ]}
            >
              <View
                style={[
                  styles.searchBox,
                  {
                    minHeight: sheetChrome.searchHeight,
                    paddingHorizontal: sheetChrome.searchPaddingHorizontal,
                    gap: sheetChrome.searchGap,
                    backgroundColor: palette.cardAlt,
                  },
                ]}
              >
                <AppIcon name="search" color={palette.muted} size={18} />
                <TextInput
                  value={query}
                  onChangeText={handleQueryChange}
                  maxLength={50}
                  placeholder={searchPlaceholder}
                  placeholderTextColor={palette.muted}
                  style={[
                    styles.searchInput,
                    {
                      fontSize: 13,
                      paddingVertical: sheetChrome.searchInputPaddingVertical,
                      color: palette.text,
                    },
                  ]}
                  returnKeyType="search"
                  autoCorrect={false}
                  accessibilityRole="search"
                  accessibilityLabel={searchPlaceholder}
                />
                {query ? (
                  <Pressable
                    onPress={() => handleQueryChange("")}
                    accessibilityRole="button"
                    accessibilityLabel="Clear picker search"
                    hitSlop={8}
                    style={styles.clearButton}
                  >
                    <AppIcon name="close" color={palette.muted} size={17} />
                  </Pressable>
                ) : null}
              </View>
              <Pressable
                onPress={closePicker}
                accessibilityRole="button"
                accessibilityLabel="Close emoji, GIF, and sticker picker"
                style={[
                  styles.closeButton,
                  { backgroundColor: palette.cardAlt },
                ]}
              >
                <AppIcon name="close" color={palette.muted} size={18} />
              </Pressable>
            </View>
            <View
              style={[
                styles.categoryRail,
                {
                  padding: sheetChrome.categoryRailPadding,
                  gap: sheetChrome.categoryRailGap,
                  backgroundColor: palette.cardAlt,
                },
              ]}
            >
              {(
                [
                  { id: "emoji", label: "Emoji", icon: "mood" },
                  { id: "sticker", label: "Stickers", icon: "auto-awesome" },
                  { id: "gif", label: "GIFs", icon: "movie" },
                ] as const
              ).map((tab) => (
                <Pressable
                  key={tab.id}
                  onPress={() => selectMode(tab.id)}
                  accessibilityRole="tab"
                  accessibilityLabel={`Show ${tab.label}`}
                  accessibilityState={{ selected: mode === tab.id }}
                  style={[
                    styles.categoryTab,
                    {
                      minHeight: sheetChrome.categoryTabHeight,
                      gap: sheetChrome.categoryTabGap,
                    },
                    mode === tab.id && { backgroundColor: palette.accent },
                  ]}
                >
                  <AppIcon
                    name={tab.icon}
                    color={mode === tab.id ? "#FFFFFF" : palette.muted}
                    size={17}
                  />
                  <Text
                    style={[
                      styles.categoryTabText,
                      { fontSize: 13 },
                      { color: mode === tab.id ? "#FFFFFF" : palette.muted },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View
              style={[styles.content, { minHeight: sheetChrome.mediaBudget }]}
            >
              {mode === "emoji" ? (
                filteredEmojis.length ? (
                  <FlatList
                    data={filteredEmojis}
                    key="emoji-grid"
                    keyExtractor={(item) => item.label}
                    numColumns={6}
                    columnWrapperStyle={[
                      styles.emojiRow,
                      { gap: sheetChrome.gridGap },
                    ]}
                    contentContainerStyle={[
                      styles.emojiGrid,
                      { gap: sheetChrome.gridGap },
                    ]}
                    showsVerticalScrollIndicator={false}
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="always"
                    renderItem={({ item }) => (
                      <Pressable
                        onPress={() => onSelectEmoji(item.emoji)}
                        accessibilityRole="button"
                        accessibilityLabel={`Insert ${item.label}`}
                        style={({ pressed }) => [
                          styles.emojiTile,
                          {
                            height: 36,
                            borderRadius: 10,
                          },
                          {
                            backgroundColor: pressed
                              ? palette.accentSoft
                              : palette.cardAlt,
                          },
                        ]}
                      >
                        <Text style={[styles.emojiText, { fontSize: 22 }]}>
                          {item.emoji}
                        </Text>
                      </Pressable>
                    )}
                  />
                ) : (
                  <View style={styles.state}>
                    <AppIcon
                      name="search-off"
                      color={palette.accent}
                      size={26}
                    />
                    <Text style={[styles.stateText, { color: palette.text }]}>
                      No emojis found
                    </Text>
                    <Text style={[styles.stateHint, { color: palette.muted }]}>
                      Try a feeling or a study word.
                    </Text>
                  </View>
                )
              ) : isDebouncing || (search.isFetching && !items.length) ? (
                <View style={styles.state}>
                  <ActivityIndicator color={palette.accent} />
                  <Text style={[styles.stateText, { color: palette.muted }]}>
                    Finding something fun…
                  </Text>
                </View>
              ) : nativeApiUnavailable ? (
                <View style={styles.state} accessibilityRole="alert">
                  <AppIcon name="cloud-off" color={palette.error} size={26} />
                  <Text style={[styles.stateText, { color: palette.text }]}>GIFs and stickers need the app API URL</Text>
                  <Text style={[styles.stateHint, { color: palette.muted }]}>This installed build was created without its HTTPS API configuration. Rebuild it after EXPO_PUBLIC_API_BASE_URL is set.</Text>
                </View>
              ) : search.isError ? (
                <View style={styles.state}>
                  <AppIcon name="cloud-off" color={palette.error} size={26} />
                  <Text style={[styles.stateText, { color: palette.text }]}>
                    {isMissingGiphyKey
                      ? "GIPHY search isn’t configured yet"
                      : isInvalidGiphyKey
                        ? "GIPHY configuration needs attention"
                      : isRateLimited
                        ? "Please wait a moment"
                        : isGiphyUpstreamUnavailable
                          ? `${giphyMediaLabel} are temporarily unavailable`
                          : `Couldn’t load ${giphyMediaLabel.toLocaleLowerCase()}`}
                  </Text>
                  <Text style={[styles.stateHint, { color: palette.muted }]}>
                    {isMissingGiphyKey
                      ? "GIPHY search is not configured on the StuTor server. Please try again later."
                      : isInvalidGiphyKey
                        ? "The StuTor server could not authenticate with GIPHY. Please try again later."
                      : isRateLimited
                        ? "You’ve searched a lot. Try again shortly."
                        : isGiphyUpstreamUnavailable
                          ? "The StuTor server could not load media from GIPHY. Try again shortly."
                          : "Check your connection and try again."}
                  </Text>
                  <Pressable
                    onPress={() => void search.refetch()}
                    style={[
                      styles.retryButton,
                      { borderColor: palette.accent },
                    ]}
                  >
                    <Text style={[styles.retryText, { color: palette.accent }]}>
                      Try again
                    </Text>
                  </Pressable>
                </View>
              ) : !items.length ? (
                <View style={styles.state}>
                  <AppIcon
                    name="auto-awesome"
                    color={palette.accent}
                    size={26}
                  />
                  <Text style={[styles.stateText, { color: palette.text }]}>
                    No {mode === "gif" ? "GIFs" : "stickers"} found
                  </Text>
                  <Text style={[styles.stateHint, { color: palette.muted }]}>
                    Try a different search.
                  </Text>
                </View>
              ) : (
                <FlatList
                  data={items}
                  key={`${mode}-grid-${columns}`}
                  keyExtractor={(item) => `${item.type}-${item.id}`}
                  numColumns={columns}
                  columnWrapperStyle={[
                    styles.gridRow,
                    { gap: sheetChrome.gridGap },
                  ]}
                  contentContainerStyle={[
                    styles.grid,
                    { gap: sheetChrome.gridGap },
                  ]}
                  scrollEnabled
                  onEndReached={loadNextPage}
                  onEndReachedThreshold={0.55}
                  ListFooterComponent={
                    search.isFetchingNextPage ? (
                      <View style={styles.gridFooter} accessibilityLabel="Loading more GIFs and stickers">
                        <ActivityIndicator color={palette.accent} />
                      </View>
                    ) : search.isFetchNextPageError ? (
                      <View style={styles.gridFooter}>
                        <Pressable onPress={loadNextPage} accessibilityRole="button" accessibilityLabel="Retry loading more GIPHY results">
                          <Text style={[styles.sectionAction, { color: palette.accent }]}>Retry loading</Text>
                        </Pressable>
                      </View>
                    ) : undefined
                  }
                  showsVerticalScrollIndicator={false}
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  renderItem={({ item }) => (
                    <Pressable
                      onPress={() => {
                        onSelect(item);
                        closePicker();
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Send ${item.type} ${item.title || "from GIPHY"}`}
                      style={[styles.tile, { maxWidth: `${100 / columns}%`, aspectRatio: getGiphyAspectRatio(item.width, item.height) }]}
                    >
                      <ExpoImage
                        source={{ uri: item.previewUrl || item.url }}
                        contentFit="contain"
                        transition={140}
                        cachePolicy="disk"
                        style={styles.tileImage}
                      />
                      <View style={styles.tileShade}>
                        <AppIcon name="send" color="#FFFFFF" size={15} />
                      </View>
                    </Pressable>
                  )}
                />
              )}
            </View>
            <Text
              style={[styles.attribution, { color: palette.muted }]}
              accessibilityLabel="Powered by GIPHY"
            >
              {mode === "emoji"
                ? "Tap an emoji to add it to your message."
                : "GIFs and stickers powered by GIPHY · shared as lightweight links."}
            </Text>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "#02061799",
  },
  tabletBackdrop: { justifyContent: "center", paddingHorizontal: 24 },
  sheet: {
    minHeight: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 16,
    paddingTop: 0,
    gap: 8,
    overflow: "hidden",
  },
  tabletSheet: { width: "100%", alignSelf: "center", borderRadius: 28 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  clearButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBox: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    fontSize: 13,
    fontWeight: "700",
    paddingVertical: 4,
  },
  content: { flex: 1, minHeight: 0 },
  emojiGrid: { gap: 6, paddingBottom: 4 },
  emojiRow: { justifyContent: "space-between", gap: 6 },
  emojiTile: {
    flex: 1,
    maxWidth: 54,
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  emojiText: { fontSize: 25 },
  grid: { gap: 8, paddingBottom: 4 },
  gridRow: { gap: 8, alignItems: "flex-start" },
  gridFooter: {
    alignItems: "center",
    paddingTop: 4,
    paddingBottom: 4,
  },
  gridFooterButton: {
    minHeight: 32,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  tile: {
    flex: 1,
    aspectRatio: GIPHY_TILE_ASPECT_RATIO,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#101828",
  },
  tileImage: { width: "100%", height: "100%" },
  tileShade: {
    position: "absolute",
    right: 6,
    bottom: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#101828CC",
    alignItems: "center",
    justifyContent: "center",
  },
  state: {
    flex: 1,
    minHeight: 130,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 24,
  },
  stateText: { fontSize: 14, fontWeight: "900", textAlign: "center" },
  stateHint: { fontSize: 11, fontWeight: "700", textAlign: "center" },
  retryButton: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  retryText: { fontSize: 11, fontWeight: "900" },
  categoryRail: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 15,
    gap: 4,
  },
  categoryTab: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  categoryTabText: { fontSize: 13, fontWeight: "900" },
  sectionAction: { fontSize: 12, fontWeight: "900" },
  attribution: { fontSize: 9, fontWeight: "700", textAlign: "center" },
});
