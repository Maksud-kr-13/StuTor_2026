import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ChatMediaGallerySnapHandle } from "@/components/chat-media-gallery-snap-handle";
import { AppIcon, useStuTorPalette } from "@/components/stutor-ui";
import { nativeChatMediaGalleryDriver } from "@/lib/chat-media-gallery-native";
import {
  addSelectedMedia,
  formatMediaDuration,
  mediaSelectionIssue,
  normalizeRemainingSlots,
  removeSelectedMedia,
  unknownSizeCopy,
} from "@/lib/chat-media-gallery-utils";
import type {
  ChatMediaGalleryAccess,
  ChatMediaGalleryAlbum,
  ChatMediaGalleryAsset,
  ChatMediaGalleryDriver,
  ChatMediaGalleryFilter,
  SelectedChatMedia,
} from "@/lib/chat-media-gallery-types";
import { webChatMediaGalleryDriver } from "@/lib/chat-media-gallery-web";
import {
  CHAT_MEDIA_GALLERY_SNAP_POINTS,
  getChatMediaGallerySheetMetrics,
  getNearestChatMediaGallerySnapPoint,
  type ChatMediaGallerySnapPoint,
} from "@/lib/chat-media-gallery-layout";

export type { SelectedChatMedia } from "@/lib/chat-media-gallery-types";

export type ChatMediaGalleryProps = {
  visible: boolean;
  onClose: () => void;
  onConfirm: (assets: SelectedChatMedia[]) => Promise<void> | void;
  remainingSlots?: number;
  /** Optional remount-equivalent scope for callers that keep a gallery mounted per contact. */
  accountScopeKey?: string;
  /** Dependency injection is intentionally narrow so deterministic tests never read a device library. */
  driver?: ChatMediaGalleryDriver;
};

type AccessState = ChatMediaGalleryAccess | { status: "checking" } | null;

const FILTERS: { id: ChatMediaGalleryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "photos", label: "Photos" },
  { id: "videos", label: "Videos" },
];

function isReady(
  access: AccessState,
): access is Extract<ChatMediaGalleryAccess, { status: "ready" }> {
  return access?.status === "ready";
}

function asGalleryAsset(asset: SelectedChatMedia): ChatMediaGalleryAsset {
  return { ...asset, previewUri: asset.uri };
}

function mergeGallerySelection(
  existing: readonly ChatMediaGalleryAsset[],
  incoming: readonly ChatMediaGalleryAsset[],
  maxSelection: number,
): ChatMediaGalleryAsset[] {
  return addSelectedMedia(
    existing,
    incoming,
    maxSelection,
  ) as ChatMediaGalleryAsset[];
}

export function ChatMediaGallery({
  visible,
  onClose,
  onConfirm,
  remainingSlots,
  accountScopeKey,
  driver = Platform.OS === "web"
    ? webChatMediaGalleryDriver
    : nativeChatMediaGalleryDriver,
}: ChatMediaGalleryProps) {
  const palette = useStuTorPalette();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const maxSelection = normalizeRemainingSlots(remainingSlots);
  const isWeb = Platform.OS === "web";
  // Keep the chooser visually predictable and give each thumbnail real space.
  const columns = 3;
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const expandedWindowSize = useRef({ width, height });
  const [androidResizeHeight, setAndroidResizeHeight] = useState(0);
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
      getChatMediaGallerySheetMetrics({
        height: availableHeight,
        topInset: insets.top,
        bottomInset: sheetBottomInset,
      }),
    [availableHeight, insets.top, sheetBottomInset],
  );
  const [activeSnap, setActiveSnap] =
    useState<ChatMediaGallerySnapPoint>("half");
  const activeSnapRef = useRef<ChatMediaGallerySnapPoint>("half");
  const sheetHeight = useRef(
    new Animated.Value(sheetMetrics.snapHeights.half),
  ).current;
  const currentHeight = useRef(sheetMetrics.snapHeights.half);
  const dragStartHeight = useRef(sheetMetrics.snapHeights.half);
  const isDragging = useRef(false);
  const wasVisible = useRef(false);
  const visibleRef = useRef(visible);
  const sessionGeneration = useRef(0);
  const queryGeneration = useRef(0);
  const fallbackAttemptedSession = useRef<number | null>(null);
  const [access, setAccess] = useState<AccessState>(null);
  const [albums, setAlbums] = useState<ChatMediaGalleryAlbum[]>([]);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [albumId, setAlbumId] = useState<string | undefined>();
  const [albumsOpen, setAlbumsOpen] = useState(false);
  const [filter, setFilter] = useState<ChatMediaGalleryFilter>("all");
  const [assets, setAssets] = useState<ChatMediaGalleryAsset[]>([]);
  const [selected, setSelected] = useState<ChatMediaGalleryAsset[]>([]);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [endCursor, setEndCursor] = useState<string | undefined>();
  const [pageLoading, setPageLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resolutionError, setResolutionError] = useState<string | null>(null);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const pickerOperationSession = useRef<number | null>(null);
  const confirmOperationSession = useRef<number | null>(null);
  const [failedThumbs, setFailedThumbs] = useState<Set<string>>(
    () => new Set(),
  );

  visibleRef.current = visible;

  const currentSession = useCallback(
    (generation: number) =>
      visibleRef.current && sessionGeneration.current === generation,
    [],
  );
  const currentQuery = useCallback(
    (session: number, query: number) =>
      currentSession(session) && queryGeneration.current === query,
    [currentSession],
  );

  const resetGalleryOperations = useCallback(() => {
    pickerOperationSession.current = null;
    confirmOperationSession.current = null;
    setPickerBusy(false);
    setConfirmBusy(false);
    setPageLoading(false);
  }, []);

  const setSnapPoint = useCallback(
    (snapPoint: ChatMediaGallerySnapPoint) => {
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
        getNearestChatMediaGallerySnapPoint(heightAtRelease, sheetMetrics),
      );
    },
    [setSnapPoint, sheetMetrics],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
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

  useEffect(() => {
    if (!keyboardVisible) {
      expandedWindowSize.current = { width, height };
      setAndroidResizeHeight(0);
      return;
    }
    setAndroidResizeHeight(
      Math.max(0, expandedWindowSize.current.height - height),
    );
  }, [height, keyboardVisible, width]);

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

  const initializeLibrary = useCallback(
    async (session: number) => {
      setAccess({ status: "checking" });
      setPageError(null);
      setLibraryError(null);
      try {
        const nextAccess = await driver.getAccess();
        if (!currentSession(session)) return;
        setAccess(nextAccess);
        if (nextAccess.status !== "ready") return;
        try {
          const nextAlbums = await driver.getAlbums();
          if (currentSession(session)) setAlbums(nextAlbums);
        } catch {
          if (currentSession(session)) {
            setAlbums([]);
            setLibraryError(
              "Albums could not be listed, but you can still choose media with the system picker.",
            );
          }
        }
      } catch {
        if (currentSession(session)) {
          setAccess({
            status: "unavailable",
            message: "The photo library is unavailable right now.",
          });
        }
      }
    },
    [currentSession, driver],
  );

  useEffect(() => {
    resetGalleryOperations();
    visibleRef.current = visible;
    if (!visible) {
      visibleRef.current = false;
      sessionGeneration.current += 1;
      queryGeneration.current += 1;
      fallbackAttemptedSession.current = null;
      setAccess(null);
      setAssets([]);
      setAlbums([]);
      setEndCursor(undefined);
      setHasNextPage(false);
      setPageError(null);
      setLibraryError(null);
      setActionError(null);
      setResolutionError(null);
      setAlbumsOpen(false);
      setSelected([]);
      setFailedThumbs(new Set());
      return;
    }
    Keyboard.dismiss();
    const session = ++sessionGeneration.current;
    queryGeneration.current += 1;
    fallbackAttemptedSession.current = null;
    setSelected([]);
    setFilter("all");
    setAlbumId(undefined);
    setAlbumsOpen(false);
    setActionError(null);
    setResolutionError(null);
    if (!isWeb) void initializeLibrary(session);
    else
      setAccess({
        status: "unavailable",
        message: "Browsers cannot enumerate a private photo library.",
      });
    return () => {
      visibleRef.current = false;
      sessionGeneration.current += 1;
      queryGeneration.current += 1;
    };
  }, [accountScopeKey, initializeLibrary, isWeb, resetGalleryOperations, visible]);

  const fetchPage = useCallback(
    async (
      session: number,
      query: number,
      after: string | undefined,
      replace: boolean,
    ) => {
      setPageLoading(true);
      setPageError(null);
      try {
        const page = await driver.getPage({ filter, albumId, after });
        if (!currentQuery(session, query)) return;
        setAssets((previous) => {
          if (replace) return page.assets;
          const known = new Set(previous.map((asset) => asset.id));
          return [
            ...previous,
            ...page.assets.filter((asset) => !known.has(asset.id)),
          ];
        });
        setEndCursor(page.endCursor);
        setHasNextPage(page.hasNextPage);
      } catch {
        if (currentQuery(session, query))
          setPageError(
            "We couldn’t load this part of your gallery. Try again.",
          );
      } finally {
        if (currentQuery(session, query)) setPageLoading(false);
      }
    },
    [albumId, currentQuery, driver, filter],
  );

  useEffect(() => {
    if (!visible || isWeb || !isReady(access)) return;
    const session = sessionGeneration.current;
    const query = ++queryGeneration.current;
    setAssets([]);
    setEndCursor(undefined);
    setHasNextPage(false);
    setFailedThumbs(new Set());
    void fetchPage(session, query, undefined, true);
  }, [access, fetchPage, isWeb, visible]);

  const closeGallery = useCallback(() => {
    sessionGeneration.current += 1;
    queryGeneration.current += 1;
    resetGalleryOperations();
    setSelected([]);
    onClose();
  }, [onClose, resetGalleryOperations]);

  const handleToggle = useCallback(
    (asset: ChatMediaGalleryAsset) => {
      setActionError(null);
      setSelected((previous) => {
        if (previous.some((item) => item.id === asset.id))
          return removeSelectedMedia(previous, asset.id);
        try {
          return mergeGallerySelection(previous, [asset], maxSelection);
        } catch (error) {
          setActionError(
            error instanceof Error ? error.message : "Choose fewer files.",
          );
          return previous;
        }
      });
    },
    [maxSelection],
  );

  const handleOpenPicker = useCallback(
    async (reason: "manual" | "fallback" = "manual") => {
      const availableSlots = Math.max(0, maxSelection - selected.length);
      if (pickerOperationSession.current !== null || pickerBusy || availableSlots <= 0) return;
      const session = sessionGeneration.current;
      if (reason === "fallback") {
        if (fallbackAttemptedSession.current === session) return;
        fallbackAttemptedSession.current = session;
      }
      pickerOperationSession.current = session;
      setPickerBusy(true);
      setActionError(null);
      setResolutionError(null);
      try {
        const picked = await driver.openPicker(availableSlots);
        if (!currentSession(session)) return;
        if (picked.length) {
          setSelected((previous) =>
            mergeGallerySelection(
              previous,
              picked.map(asGalleryAsset),
              maxSelection,
            ),
          );
        }
      } catch (error) {
        if (currentSession(session)) {
          setActionError(
            error instanceof Error
              ? error.message
              : "We couldn’t add those files.",
          );
        }
      } finally {
        if (pickerOperationSession.current === session) {
          pickerOperationSession.current = null;
          if (currentSession(session)) setPickerBusy(false);
        }
      }
    },
    [currentSession, driver, maxSelection, pickerBusy, selected.length],
  );

  useEffect(() => {
    if (
      !visible ||
      isWeb ||
      !access ||
      access.status === "checking" ||
      access.status === "ready"
    ) {
      return;
    }
    void handleOpenPicker("fallback");
  }, [access, handleOpenPicker, isWeb, visible]);

  useEffect(() => {
    if (
      !visible ||
      isWeb ||
      !pageError ||
      assets.length > 0 ||
      !isReady(access)
    ) {
      return;
    }
    void handleOpenPicker("fallback");
  }, [access, assets.length, handleOpenPicker, isWeb, pageError, visible]);

  const handleConfirm = useCallback(async () => {
    if (!selected.length || confirmOperationSession.current !== null || confirmBusy) return;
    const session = sessionGeneration.current;
    confirmOperationSession.current = session;
    setConfirmBusy(true);
    setActionError(null);
    setResolutionError(null);
    let resolved: SelectedChatMedia[];
    try {
      resolved = await Promise.all(
        selected.map((asset) => driver.resolveAsset(asset)),
      );
    } catch (error) {
      if (currentSession(session)) {
        setResolutionError(
          "Some selected media is not available as a local file. Choose photos/videos with the system picker or remove the unavailable item.",
        );
        setActionError(
          error instanceof Error
            ? error.message
            : "We couldn’t resolve those files.",
        );
        confirmOperationSession.current = null;
        setConfirmBusy(false);
      }
      return;
    }
    if (!currentSession(session)) return;
    try {
      const issue = mediaSelectionIssue(resolved, maxSelection);
      if (issue) throw new Error(issue);
      await onConfirm(resolved);
      if (currentSession(session)) closeGallery();
    } catch (error) {
      if (currentSession(session)) {
        setActionError(
          error instanceof Error
            ? error.message
            : "We couldn’t prepare those files.",
        );
      }
    } finally {
      if (confirmOperationSession.current === session) {
        confirmOperationSession.current = null;
        if (currentSession(session)) setConfirmBusy(false);
      }
    }
  }, [
    closeGallery,
    confirmBusy,
    currentSession,
    driver,
    maxSelection,
    onConfirm,
    selected,
  ]);

  const handleManageAccess = useCallback(async () => {
    if (pickerOperationSession.current !== null) return;
    const session = sessionGeneration.current;
    pickerOperationSession.current = session;
    setActionError(null);
    setResolutionError(null);
    setPickerBusy(true);
    try {
      await driver.manageAccess();
      if (currentSession(session)) void initializeLibrary(session);
    } catch {
      if (currentSession(session)) {
        setActionError(
          "Access settings could not be opened. You can still choose files with the system picker.",
        );
      }
    } finally {
      if (pickerOperationSession.current === session) {
        pickerOperationSession.current = null;
        if (currentSession(session)) setPickerBusy(false);
      }
    }
  }, [currentSession, driver, initializeLibrary]);

  const retryAccess = useCallback(() => {
    if (!visible) return;
    void initializeLibrary(sessionGeneration.current);
  }, [initializeLibrary, visible]);

  const loadNextPage = useCallback(() => {
    if (pageLoading || !hasNextPage || !endCursor) return;
    void fetchPage(
      sessionGeneration.current,
      queryGeneration.current,
      endCursor,
      false,
    );
  }, [endCursor, fetchPage, hasNextPage, pageLoading]);

  const retryPage = useCallback(() => {
    if (!visible || !isReady(access)) return;
    void fetchPage(
      sessionGeneration.current,
      queryGeneration.current,
      undefined,
      true,
    );
  }, [access, fetchPage, visible]);

  const selectedSizeHint = useMemo(() => unknownSizeCopy(selected), [selected]);
  const selectedIds = useMemo(
    () => new Set(selected.map((asset) => asset.id)),
    [selected],
  );
  const selectedAlbumTitle = albumId
    ? albums.find((album) => album.id === albumId)?.title || "Album"
    : "Recents";

  const chooseAlbum = (nextAlbumId: string | undefined) => {
    setAlbumId(nextAlbumId);
    setAlbumsOpen(false);
  };

  const handleSnapAccessibilityAction = ({
    nativeEvent,
  }: {
    nativeEvent: { actionName: string };
  }) => {
    const currentIndex = CHAT_MEDIA_GALLERY_SNAP_POINTS.findIndex(
      (point) => point.id === activeSnapRef.current,
    );
    if (nativeEvent.actionName === "increment") {
      const nextPoint =
        CHAT_MEDIA_GALLERY_SNAP_POINTS[
          Math.min(CHAT_MEDIA_GALLERY_SNAP_POINTS.length - 1, currentIndex + 1)
        ];
      if (nextPoint) setSnapPoint(nextPoint.id);
    }
    if (nativeEvent.actionName === "decrement") {
      const nextPoint =
        CHAT_MEDIA_GALLERY_SNAP_POINTS[Math.max(0, currentIndex - 1)];
      if (nextPoint) setSnapPoint(nextPoint.id);
    }
  };

  const handleSnapKeyboard = (key: string) => {
    const currentIndex = CHAT_MEDIA_GALLERY_SNAP_POINTS.findIndex(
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
              ? CHAT_MEDIA_GALLERY_SNAP_POINTS.length - 1 - currentIndex
              : 0;
    if (!direction) return;
    const nextPoint =
      CHAT_MEDIA_GALLERY_SNAP_POINTS[
        Math.min(
          CHAT_MEDIA_GALLERY_SNAP_POINTS.length - 1,
          Math.max(0, currentIndex + direction),
        )
      ];
    if (nextPoint) setSnapPoint(nextPoint.id);
  };

  const renderAsset = ({ item }: { item: ChatMediaGalleryAsset }) => {
    const isSelected = selectedIds.has(item.id);
    const failed = failedThumbs.has(item.id);
    const duration = formatMediaDuration(item.durationSeconds);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${isSelected ? "Remove" : "Select"} ${item.kind === "video" ? "video" : "photo"} ${item.name}`}
        accessibilityState={{ selected: isSelected }}
        onPress={() => handleToggle(item)}
        style={({ pressed }) => [
          styles.tile,
          {
            borderColor: isSelected ? palette.accent : palette.border,
            backgroundColor: palette.cardAlt,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        {!failed && (item.previewUri || item.uri) ? (
          <Image
            source={{ uri: item.previewUri || item.uri }}
            resizeMode="cover"
            style={styles.tileImage}
            onError={() =>
              setFailedThumbs((previous) => new Set(previous).add(item.id))
            }
          />
        ) : (
          <View style={styles.fallbackThumb}>
            <AppIcon
              name={item.kind === "video" ? "movie" : "image"}
              color={palette.muted}
              size={26}
            />
          </View>
        )}
        <View style={styles.tileShade} />
        {item.kind === "video" ? (
          <View style={styles.videoBadge}>
            <AppIcon name="play-arrow" color="#FFFFFF" size={12} />
            {duration ? (
              <Text style={styles.videoDuration}>{duration}</Text>
            ) : null}
          </View>
        ) : null}
        <View
          style={[
            styles.selectionBadge,
            {
              backgroundColor: isSelected ? palette.accent : "#02061766",
            },
            !isSelected && styles.selectionBadgeEmpty,
          ]}
        >
          {isSelected ? (
            <Text style={styles.selectionNumber}>
              {selected.findIndex((asset) => asset.id === item.id) + 1}
            </Text>
          ) : null}
        </View>
      </Pressable>
    );
  };

  const renderNativeBody = () => {
    if (access?.status === "checking") {
      return (
        <GalleryState
          icon="photo-library"
          title="Checking your gallery"
          detail="Photo and video access is requested only while this picker is open."
          busy
        />
      );
    }
    if (access?.status === "denied" || access?.status === "unavailable") {
      return (
        <GalleryState
          icon={access.status === "denied" ? "photo-library" : "cloud-off"}
          title={
            access.status === "denied"
              ? "Gallery access is off"
              : "Gallery unavailable"
          }
          detail={access.message}
          actionLabel="Choose photos/videos"
          actionBusy={pickerBusy || maxSelection <= 0}
          onAction={() => void handleOpenPicker()}
          secondaryLabel={
            access.status === "denied" ? "Manage access" : "Try again"
          }
          onSecondary={
            access.status === "denied"
              ? () => void handleManageAccess()
              : retryAccess
          }
        />
      );
    }
    if (pageError && !assets.length) {
      return (
        <GalleryState
          icon="refresh"
          title="Gallery didn’t load"
          detail={`${pageError} You can use the system picker without granting broad file access.`}
          actionLabel="Choose photos/videos"
          actionBusy={pickerBusy || maxSelection <= 0}
          onAction={() => void handleOpenPicker()}
          secondaryLabel="Try again"
          onSecondary={retryPage}
        />
      );
    }
    if (libraryError && !assets.length && !pageLoading) {
      return (
        <GalleryState
          icon="photo-library"
          title="Albums unavailable"
          detail={libraryError}
          actionLabel="Choose photos/videos"
          actionBusy={pickerBusy || maxSelection <= 0}
          onAction={() => void handleOpenPicker()}
          secondaryLabel="Try again"
          onSecondary={retryAccess}
        />
      );
    }
    return (
      <View style={styles.bodyStack}>
        {libraryError ? (
          <View
            style={[
              styles.inlineNotice,
              { backgroundColor: palette.cardAlt, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.inlineNoticeText, { color: palette.muted }]}>
              {libraryError}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose photos or videos with the system picker"
              onPress={() => void handleOpenPicker()}
              disabled={pickerBusy || maxSelection <= 0}
            >
              <Text style={[styles.retryText, { color: palette.accent }]}>
                Choose photos/videos
              </Text>
            </Pressable>
          </View>
        ) : null}
        <FlatList
          style={styles.list}
          key={`${filter}-${albumId || "recent"}-${columns}`}
          data={assets}
          numColumns={columns}
          keyExtractor={(item) => item.id}
          renderItem={renderAsset}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={styles.gridContent}
          onEndReached={loadNextPage}
          onEndReachedThreshold={0.65}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            pageLoading ? undefined : (
              <GalleryState
                icon="photo-library"
                title="No matching media"
                detail="Try another album or filter."
                actionLabel="Choose photos/videos"
                actionBusy={pickerBusy || maxSelection <= 0}
                onAction={() => void handleOpenPicker()}
              />
            )
          }
          ListFooterComponent={
            pageLoading ? (
              <ActivityIndicator
                color={palette.accent}
                style={styles.footerSpinner}
              />
            ) : pageError ? (
              <View style={styles.inlineRecovery}>
                <Text style={[styles.retryText, { color: palette.error }]}>
                  {pageError}
                </Text>
                <View style={styles.inlineRecoveryActions}>
                  <Pressable
                    onPress={retryPage}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading media"
                    style={[
                      styles.stateSecondary,
                      { borderColor: palette.border },
                    ]}
                  >
                    <Text
                      style={[
                        styles.stateSecondaryText,
                        { color: palette.accent },
                      ]}
                    >
                      Try again
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleOpenPicker()}
                    disabled={pickerBusy || maxSelection <= 0}
                    accessibilityRole="button"
                    accessibilityLabel="Choose photos or videos with the system picker"
                    style={[
                      styles.stateSecondary,
                      {
                        borderColor: palette.border,
                        opacity: pickerBusy ? 0.55 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.stateSecondaryText,
                        { color: palette.accent },
                      ]}
                    >
                      Choose photos/videos
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : undefined
          }
        />
      </View>
    );
  };

  const body = isWeb ? (
    <GalleryState
      icon="public"
      title="Choose photos or videos"
      detail="Browsers cannot enumerate a private photo library. Use the system picker; nothing is added until you confirm."
      actionLabel="Choose photos/videos"
      actionBusy={pickerBusy}
      onAction={() => void handleOpenPicker()}
    />
  ) : (
    renderNativeBody()
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={closeGallery}
    >
      <KeyboardAvoidingView
        style={styles.modalRoot}
        behavior={
          Platform.OS === "ios"
            ? "padding"
            : Platform.OS === "android"
              ? "height"
              : undefined
        }
      >
        <View style={styles.backdrop}>
          <Pressable
            accessibilityLabel="Close photo and video gallery"
            onPress={closeGallery}
            style={StyleSheet.absoluteFill}
          />
          <Animated.View
            style={[
              styles.sheet,
              {
                backgroundColor: palette.card,
                height: sheetHeight,
                marginBottom: sheetBottomInset,
                paddingBottom: 10,
              },
            ]}
          >
            <ChatMediaGallerySnapHandle
              panHandlers={panResponder.panHandlers}
              selectedSnapIndex={CHAT_MEDIA_GALLERY_SNAP_POINTS.findIndex(
                (point) => point.id === activeSnap,
              )}
              snapCount={CHAT_MEDIA_GALLERY_SNAP_POINTS.length}
              activeSnap={activeSnap}
              handleColor={palette.border}
              onAccessibilityAction={handleSnapAccessibilityAction}
              onKeyboardSnap={handleSnapKeyboard}
            />
            <View style={styles.header}>
              <View style={styles.headerActions}>
                {!isWeb && access?.status === "ready" && access.limited ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Manage gallery access"
                    onPress={() => void handleManageAccess()}
                    style={[
                      styles.manageButton,
                      { borderColor: palette.border },
                    ]}
                  >
                    <AppIcon name="tune" size={15} color={palette.accent} />
                    <Text
                      style={[styles.manageText, { color: palette.accent }]}
                    >
                      Manage access
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cancel gallery"
                  onPress={closeGallery}
                  style={[
                    styles.closeButton,
                    { backgroundColor: palette.cardAlt },
                  ]}
                >
                  <AppIcon name="close" color={palette.muted} size={18} />
                </Pressable>
              </View>
            </View>

            {!isWeb ? (
              <>
                <View style={styles.controlRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Choose album, currently ${selectedAlbumTitle}`}
                    onPress={() => setAlbumsOpen((open) => !open)}
                    style={[
                      styles.albumButton,
                      {
                        backgroundColor: palette.cardAlt,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <AppIcon
                      name="photo-library"
                      color={palette.accent}
                      size={16}
                    />
                    <Text
                      numberOfLines={1}
                      style={[styles.albumButtonText, { color: palette.text }]}
                    >
                      {selectedAlbumTitle}
                    </Text>
                    <AppIcon
                      name={albumsOpen ? "expand-less" : "expand-more"}
                      color={palette.muted}
                      size={17}
                    />
                  </Pressable>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterRow}
                  >
                    {FILTERS.map((item) => (
                      <Pressable
                        key={item.id}
                        accessibilityRole="tab"
                        accessibilityLabel={`Show ${item.label}`}
                        accessibilityState={{ selected: filter === item.id }}
                        onPress={() => setFilter(item.id)}
                        style={[
                          styles.filterButton,
                          {
                            borderColor: palette.border,
                            backgroundColor:
                              filter === item.id
                                ? palette.accent
                                : palette.cardAlt,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterText,
                            {
                              color:
                                filter === item.id ? "#FFFFFF" : palette.muted,
                            },
                          ]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
                {albumsOpen ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.albumMenu}
                  >
                    <Pressable
                      onPress={() => chooseAlbum(undefined)}
                      accessibilityRole="button"
                      style={[
                        styles.albumOption,
                        {
                          borderColor: palette.border,
                          backgroundColor: !albumId
                            ? palette.accentSoft
                            : palette.cardAlt,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.albumOptionText,
                          { color: !albumId ? palette.accent : palette.text },
                        ]}
                      >
                        Recents
                      </Text>
                    </Pressable>
                    {albums.map((album) => (
                      <Pressable
                        key={album.id}
                        onPress={() => chooseAlbum(album.id)}
                        accessibilityRole="button"
                        style={[
                          styles.albumOption,
                          {
                            borderColor: palette.border,
                            backgroundColor:
                              albumId === album.id
                                ? palette.accentSoft
                                : palette.cardAlt,
                          },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.albumOptionText,
                            {
                              color:
                                albumId === album.id
                                  ? palette.accent
                                  : palette.text,
                            },
                          ]}
                        >
                          {album.title}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : null}
              </>
            ) : null}

            <View style={styles.body}>{body}</View>
            {actionError ? (
              <Text
                accessibilityRole="alert"
                style={[styles.errorText, { color: palette.error }]}
              >
                {actionError}
              </Text>
            ) : null}
            {resolutionError ? (
              <View style={styles.resolutionRecovery}>
                <Text
                  accessibilityRole="alert"
                  style={[styles.errorText, { color: palette.error }]}
                >
                  {resolutionError}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Choose photos or videos with the system picker"
                  onPress={() => void handleOpenPicker()}
                  disabled={pickerBusy || maxSelection <= selected.length}
                  style={[
                    styles.stateSecondary,
                    {
                      borderColor: palette.border,
                      opacity: pickerBusy ? 0.55 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.stateSecondaryText,
                      { color: palette.accent },
                    ]}
                  >
                    Choose photos/videos
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {selected.length ? (
              <View style={styles.footer}>
                <View style={styles.selectionSummary}>
                  <Text style={[styles.selectedTitle, { color: palette.text }]}>
                    {selected.length} selected
                  </Text>
                  {selectedSizeHint ? (
                    <Text style={[styles.sizeHint, { color: palette.muted }]}>
                      {selectedSizeHint}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear selected media"
                  onPress={() => setSelected([])}
                  style={styles.clearButton}
                >
                  <Text style={[styles.clearText, { color: palette.accent }]}>Clear</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Next to review ${selected.length} selected media`}
                  accessibilityHint="Opens the chat review screen with a caption and Send button."
                  disabled={confirmBusy || maxSelection <= 0}
                  onPress={() => void handleConfirm()}
                  style={[
                    styles.confirmButton,
                    {
                      backgroundColor: palette.accent,
                      opacity: confirmBusy ? 0.45 : 1,
                    },
                  ]}
                >
                  {confirmBusy ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.confirmText}>Next</Text>
                  )}
                  {!confirmBusy ? <AppIcon name="arrow-forward" color="#FFFFFF" size={17} /> : null}
                </Pressable>
              </View>
            ) : null}
            {!selected.length && maxSelection <= 0 ? (
              <Text style={[styles.limitText, { color: palette.muted }]}>
                There is no room for another attachment in this message.
              </Text>
            ) : null}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function GalleryState({
  icon,
  title,
  detail,
  busy,
  actionLabel,
  actionBusy,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  icon: React.ComponentProps<typeof AppIcon>["name"];
  title: string;
  detail: string;
  busy?: boolean;
  actionLabel?: string;
  actionBusy?: boolean;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  const palette = useStuTorPalette();
  return (
    <View style={styles.state}>
      {busy ? (
        <ActivityIndicator color={palette.accent} />
      ) : (
        <AppIcon name={icon} color={palette.accent} size={28} />
      )}
      <Text style={[styles.stateTitle, { color: palette.text }]}>{title}</Text>
      <Text style={[styles.stateDetail, { color: palette.muted }]}>
        {detail}
      </Text>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          disabled={actionBusy}
          style={[
            styles.stateAction,
            { backgroundColor: palette.accent, opacity: actionBusy ? 0.55 : 1 },
          ]}
        >
          {actionBusy ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <AppIcon name="photo-library" color="#FFFFFF" size={17} />
          )}
          <Text style={styles.stateActionText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
      {secondaryLabel && onSecondary ? (
        <Pressable
          accessibilityRole="button"
          onPress={onSecondary}
          style={[styles.stateSecondary, { borderColor: palette.border }]}
        >
          <Text style={[styles.stateSecondaryText, { color: palette.accent }]}>
            {secondaryLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1 },
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "#02061799",
  },
  sheet: {
    minHeight: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 10,
    paddingTop: 7,
    gap: 6,
    overflow: "hidden",
  },
  handle: {
    alignSelf: "center",
    width: 42,
    height: 4,
    borderRadius: 3,
    marginBottom: 3,
  },
  header: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 7 },
  manageButton: {
    minHeight: 32,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  manageText: { fontSize: 10, fontWeight: "900" },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  controlRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  albumButton: {
    minHeight: 34,
    maxWidth: 145,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  albumButtonText: { flexShrink: 1, fontSize: 11, fontWeight: "900" },
  filterRow: { gap: 5, alignItems: "center" },
  filterButton: {
    minHeight: 32,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  filterText: { fontSize: 10, fontWeight: "900" },
  albumMenu: { gap: 6, paddingBottom: 2 },
  albumOption: {
    maxWidth: 170,
    minHeight: 30,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  albumOptionText: { fontSize: 10, fontWeight: "800" },
  body: { flex: 1, minHeight: 0 },
  bodyStack: { flex: 1, minHeight: 0, gap: 5 },
  list: { flex: 1, minHeight: 0 },
  gridContent: { gap: 3, paddingBottom: 4 },
  gridRow: { gap: 3 },
  tile: {
    flex: 1,
    aspectRatio: 1,
    minWidth: 0,
    borderRadius: 8,
    overflow: "hidden",
    borderWidth: 1,
  },
  tileImage: { width: "100%", height: "100%" },
  fallbackThumb: { flex: 1, alignItems: "center", justifyContent: "center" },
  tileShade: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "#02061718",
  },
  videoBadge: {
    position: "absolute",
    left: 6,
    bottom: 6,
    minHeight: 23,
    borderRadius: 8,
    paddingHorizontal: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    backgroundColor: "#020617B8",
  },
  videoDuration: { color: "#FFFFFF", fontSize: 9, fontWeight: "900" },
  selectionBadge: {
    position: "absolute",
    right: 5,
    top: 5,
    width: 21,
    height: 21,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  selectionBadgeEmpty: { borderWidth: 1, borderColor: "#FFFFFFCC" },
  selectionNumber: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  footerSpinner: { paddingVertical: 10 },
  retryInline: {
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  retryText: { fontSize: 10, fontWeight: "800", textAlign: "center" },
  state: {
    flex: 1,
    minHeight: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 28,
  },
  stateTitle: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: "900",
    textAlign: "center",
  },
  stateDetail: {
    maxWidth: 330,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  stateAction: {
    minHeight: 42,
    borderRadius: 13,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 3,
  },
  stateActionText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  stateSecondary: {
    minHeight: 36,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  stateSecondaryText: { fontSize: 11, fontWeight: "900" },
  inlineNotice: {
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 9,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  inlineNoticeText: {
    flex: 1,
    minWidth: 0,
    fontSize: 9,
    lineHeight: 13,
    fontWeight: "700",
  },
  inlineRecovery: {
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  inlineRecoveryActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    flexWrap: "wrap",
  },
  selectionSummary: { flex: 1, minWidth: 0, gap: 2 },
  selectedTitle: { fontSize: 11, fontWeight: "900" },
  clearText: { fontSize: 10, fontWeight: "900" },
  clearButton: { minHeight: 40, alignItems: "center", justifyContent: "center", paddingHorizontal: 7 },
  sizeHint: { fontSize: 9, lineHeight: 13, fontWeight: "700" },
  errorText: { fontSize: 10, lineHeight: 14, fontWeight: "800" },
  resolutionRecovery: { alignItems: "center", gap: 6 },
  footer: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 6 },
  confirmButton: {
    minWidth: 96,
    minHeight: 46,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 14,
  },
  confirmText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  limitText: {
    fontSize: 10,
    lineHeight: 14,
    textAlign: "center",
    fontWeight: "700",
  },
});
