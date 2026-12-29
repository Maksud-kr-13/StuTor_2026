import { Image as ExpoImage } from "expo-image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { runOnJS, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { galleryDragOffset, galleryEase, gallerySettleDuration, pagePresentation } from "@/lib/image-viewer-paging";
import {
  boundedTransform,
  clampScale,
  containFit,
  focalScaleTransform,
  pinchScaleTransform,
  type ImageSize,
  type ImageTransform,
  type ViewportSize,
} from "@/lib/image-viewer-gestures";

/** Structural shape intentionally accepts the chat route's AttachmentData without importing its private type. */
export type ImageViewerItem = {
  name: string;
  kind?: "image" | "file" | "voice";
  uri?: string;
  storagePath?: string;
  mimeType?: string;
  [key: string]: unknown;
};

type ZoomState = ImageTransform;
type Props = {
  items: ImageViewerItem[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onDownload: (attachment?: ImageViewerItem) => void;
  onForward: (attachment: ImageViewerItem) => void;
};

type SlideProps = {
  item: ImageViewerItem;
  itemKey: string;
  viewport: ViewportSize;
  initialTransform: ImageTransform;
  onTransformChange: (key: string, transform: ImageTransform) => void;
  onPagerLockChange: (itemKey: string, locked: boolean) => void;
  onToggleChrome: () => void;
  onShowChrome: () => void;
  onWebSwipePage: (direction: -1 | 1) => void;
  onWebPageDrag: (itemKey: string, deltaX: number) => void;
  onWebPageCancel: (itemKey: string) => void;
};

const INITIAL_TRANSFORM: ImageTransform = { scale: 1, translateX: 0, translateY: 0 };
const DOUBLE_TAP_SCALE = 2.5;
const IMAGE_BACKGROUND = "#05070D";

function PhotoSlide({ item, itemKey, viewport, initialTransform, onTransformChange, onPagerLockChange, onToggleChrome, onShowChrome, onWebSwipePage, onWebPageDrag, onWebPageCancel }: SlideProps) {
  const [imageSize, setImageSize] = useState<ImageSize>();
  const scale = useSharedValue(initialTransform.scale);
  const translateX = useSharedValue(initialTransform.translateX);
  const translateY = useSharedValue(initialTransform.translateY);
  const pinchStartScale = useSharedValue(initialTransform.scale);
  const pinchStartX = useSharedValue(initialTransform.translateX);
  const pinchStartY = useSharedValue(initialTransform.translateY);
  const pinchStartFocalX = useSharedValue(viewport.width / 2);
  const pinchStartFocalY = useSharedValue(viewport.height / 2);
  const panStartX = useSharedValue(initialTransform.translateX);
  const panStartY = useSharedValue(initialTransform.translateY);
  const pinchActiveUI = useSharedValue(false);
  const fittedImage = imageSize ? containFit(imageSize, viewport) : viewport;
  const webPointers = useRef(new Map<number, { x: number; y: number }>());
  const webStart = useRef<{ x: number; y: number; clientX?: number; clientY?: number; time: number; multi: boolean; pointerId: number } | undefined>(undefined);
  const webPinch = useRef<{ distance: number; focalX: number; focalY: number; base: ImageTransform } | undefined>(undefined);
  const webPan = useRef<{ pointerId: number; x: number; y: number; translateX: number; translateY: number } | undefined>(undefined);
  const webTap = useRef({ time: 0, x: 0, y: 0 });
  const webTapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const webFrame = useRef<number | null>(null);
  const webSurfaceRef = useRef<any>(null);
  const webWheelHandler = useRef<(event: any) => void>(() => undefined);

  const commitTransform = useCallback((transform: ImageTransform) => {
    onTransformChange(itemKey, transform);
  }, [itemKey, onTransformChange]);

  const boundedStyle = useAnimatedStyle(() => {
    const transform = boundedTransform(
      { scale: scale.value, translateX: translateX.value, translateY: translateY.value },
      fittedImage,
      viewport,
    );
    return {
      transform: [
        { translateX: transform.translateX },
        { translateY: transform.translateY },
        { scale: transform.scale },
      ],
    };
  }, [fittedImage.width, fittedImage.height, viewport.width, viewport.height]);

  const finishGesture = () => {
    "worklet";
    const shouldReset = scale.value <= 1.02;
    if (shouldReset) {
      scale.value = withTiming(1, { duration: 120 });
      translateX.value = withTiming(0, { duration: 120 });
      translateY.value = withTiming(0, { duration: 120 });
      runOnJS(commitTransform)({ scale: 1, translateX: 0, translateY: 0 });
      runOnJS(onPagerLockChange)(itemKey, false);
      return;
    }
    const transform = boundedTransform(
      { scale: scale.value, translateX: translateX.value, translateY: translateY.value },
      fittedImage,
      viewport,
    );
    scale.value = transform.scale;
    translateX.value = transform.translateX;
    translateY.value = transform.translateY;
    runOnJS(commitTransform)(transform);
    runOnJS(onPagerLockChange)(itemKey, true);
  };

  useEffect(() => {
    const transform = boundedTransform(
      { scale: scale.value, translateX: translateX.value, translateY: translateY.value },
      fittedImage,
      viewport,
    );
    scale.value = transform.scale;
    translateX.value = transform.translateX;
    translateY.value = transform.translateY;
    commitTransform(transform);
    onPagerLockChange(itemKey, transform.scale > 1.02);
  }, [commitTransform, fittedImage.height, fittedImage.width, onPagerLockChange, scale, translateX, translateY, viewport.height, viewport.width]);

  const finishPanGesture = () => {
    "worklet";
    if (pinchActiveUI.value) return;
    finishGesture();
  };

  const finishPinchGesture = () => {
    "worklet";
    pinchActiveUI.value = false;
    finishGesture();
  };

  const pinch = Gesture.Pinch()
    .onTouchesDown((event: any) => {
      "worklet";
      // Lock the native pager as soon as the second finger arrives, before a
      // thresholded pinch can otherwise be interpreted as a horizontal swipe.
      if (event.numberOfTouches >= 2) runOnJS(onPagerLockChange)(itemKey, true);
    })
    .onStart((event) => {
      "worklet";
      pinchActiveUI.value = true;
      pinchStartScale.value = scale.value;
      pinchStartX.value = translateX.value;
      pinchStartY.value = translateY.value;
      pinchStartFocalX.value = event.focalX;
      pinchStartFocalY.value = event.focalY;
    })
    .onUpdate((event) => {
      "worklet";
      const nextScale = clampScale(pinchStartScale.value * event.scale);
      const next = pinchScaleTransform(
        { scale: pinchStartScale.value, translateX: pinchStartX.value, translateY: pinchStartY.value },
        nextScale,
        pinchStartFocalX.value,
        pinchStartFocalY.value,
        event.focalX,
        event.focalY,
        viewport,
        fittedImage,
      );
      scale.value = next.scale;
      translateX.value = next.translateX;
      translateY.value = next.translateY;
    })
    .onFinalize(finishPinchGesture);

  const pan = Gesture.Pan()
    .maxPointers(1)
    .minDistance(2)
    .manualActivation(true)
    .onTouchesMove((_event: any, stateManager) => {
      "worklet";
      // Failing at scale 1 leaves one-finger horizontal paging to ScrollView;
      // a zoomed image claims the same pointer for native, UI-thread panning.
      if (scale.value > 1.02) stateManager.activate();
      else stateManager.fail();
    })
    .onStart(() => {
      "worklet";
      panStartX.value = translateX.value;
      panStartY.value = translateY.value;
    })
    .onUpdate((event) => {
      "worklet";
      if (scale.value <= 1.02) return;
      const bounds = boundedTransform(
        { scale: scale.value, translateX: panStartX.value + event.translationX, translateY: panStartY.value + event.translationY },
        fittedImage,
        viewport,
      );
      translateX.value = bounds.translateX;
      translateY.value = bounds.translateY;
    })
    .onFinalize(finishPanGesture);

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDistance(24)
    .maxDuration(320)
    .maxDelay(360)
    .onEnd((event, success) => {
      "worklet";
      if (!success) return;
      if (scale.value > 1.02) {
        scale.value = withTiming(1, { duration: 140 });
        translateX.value = withTiming(0, { duration: 140 });
        translateY.value = withTiming(0, { duration: 140 });
        runOnJS(commitTransform)({ scale: 1, translateX: 0, translateY: 0 });
        runOnJS(onPagerLockChange)(itemKey, false);
      } else {
        const next = focalScaleTransform(INITIAL_TRANSFORM, DOUBLE_TAP_SCALE, event.x, event.y, viewport, fittedImage);
        scale.value = withTiming(next.scale, { duration: 160 });
        translateX.value = withTiming(next.translateX, { duration: 160 });
        translateY.value = withTiming(next.translateY, { duration: 160 });
        runOnJS(commitTransform)(next);
        runOnJS(onPagerLockChange)(itemKey, true);
      }
      runOnJS(onShowChrome)();
    });
  const singleTap = Gesture.Tap()
    .maxDistance(24)
    .maxDuration(320)
    .onEnd((_event, success) => {
      "worklet";
      if (success) runOnJS(onToggleChrome)();
    });
  const tapGestures = Gesture.Exclusive(doubleTap, singleTap);
  const gesture = Gesture.Simultaneous(pinch, pan, tapGestures);

  const onImageLoad = (event: any) => {
    const width = Number(event.nativeEvent?.source?.width || 0);
    const height = Number(event.nativeEvent?.source?.height || 0);
    if (width > 0 && height > 0) setImageSize({ width, height });
  };

  const webPoint = (event: any) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const webPointerDown = (event: any) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const point = webPoint(event);
    webPointers.current.set(event.pointerId, point);
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Synthetic/non-capturable pointers still work while in bounds. */ }
    if (webPointers.current.size >= 2) {
      const pair = [...webPointers.current.values()].slice(-2);
      const dx = pair[1].x - pair[0].x; const dy = pair[1].y - pair[0].y;
      webStart.current = { ...(webStart.current || { x: point.x, y: point.y, time: Date.now(), pointerId: event.pointerId }), multi: true };
      webPinch.current = {
        distance: Math.max(1, Math.hypot(dx, dy)),
        focalX: (pair[0].x + pair[1].x) / 2,
        focalY: (pair[0].y + pair[1].y) / 2,
        base: { scale: scale.value, translateX: translateX.value, translateY: translateY.value },
      };
      webPan.current = undefined;
      onWebPageCancel(itemKey);
      onPagerLockChange(itemKey, true);
      event.preventDefault(); event.stopPropagation();
    } else {
      webStart.current = { x: point.x, y: point.y, clientX: event.clientX, clientY: event.clientY, time: Date.now(), multi: false, pointerId: event.pointerId };
      if (scale.value > 1.02) {
        webPan.current = { pointerId: event.pointerId, ...point, translateX: translateX.value, translateY: translateY.value };
        onPagerLockChange(itemKey, true);
        event.preventDefault(); event.stopPropagation();
      }
    }
  };
  const webPointerMove = (event: any) => {
    if (!webPointers.current.has(event.pointerId)) return;
    webPointers.current.set(event.pointerId, webPoint(event));
    const start = webStart.current;
    if (webPointers.current.size === 1 && start && !start.multi && scale.value <= 1.02) {
      // Screen coordinates stay stable while the slide itself moves under the finger.
      const dx = event.clientX - (start.clientX ?? start.x);
      const dy = event.clientY - (start.clientY ?? start.y);
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        if (webTapTimer.current) clearTimeout(webTapTimer.current);
        webTapTimer.current = undefined;
        webTap.current = { time: 0, x: 0, y: 0 };
        onWebPageDrag(itemKey, dx);
        event.preventDefault(); event.stopPropagation();
      }
      return;
    }
    if (webPointers.current.size < 2 && !(scale.value > 1.02 && webPan.current?.pointerId === event.pointerId)) return;
    event.preventDefault(); event.stopPropagation();
    if (webFrame.current !== null) return;
    webFrame.current = requestAnimationFrame(() => {
      webFrame.current = null;
      if (webPointers.current.size >= 2 && webPinch.current) {
        const pair = [...webPointers.current.values()].slice(-2);
        const dx = pair[1].x - pair[0].x; const dy = pair[1].y - pair[0].y;
        const focalX = (pair[0].x + pair[1].x) / 2; const focalY = (pair[0].y + pair[1].y) / 2;
        const transform = pinchScaleTransform(
          webPinch.current.base,
          clampScale(webPinch.current.base.scale * (Math.hypot(dx, dy) / webPinch.current.distance)),
          webPinch.current.focalX, webPinch.current.focalY, focalX, focalY, viewport, fittedImage,
        );
        scale.value = transform.scale; translateX.value = transform.translateX; translateY.value = transform.translateY;
      } else if (webPointers.current.size === 1 && webPan.current && webPointers.current.has(webPan.current.pointerId)) {
        const point = webPointers.current.get(webPan.current.pointerId)!;
        const transform = boundedTransform({ scale: scale.value, translateX: webPan.current.translateX + point.x - webPan.current.x, translateY: webPan.current.translateY + point.y - webPan.current.y }, fittedImage, viewport);
        scale.value = transform.scale; translateX.value = transform.translateX; translateY.value = transform.translateY;
      }
    });
  };
  const webToggleZoomAt = (x: number, y: number) => {
    if (scale.value > 1.02) {
      scale.value = withTiming(1, { duration: 150 }); translateX.value = withTiming(0, { duration: 150 }); translateY.value = withTiming(0, { duration: 150 });
      onTransformChange(itemKey, INITIAL_TRANSFORM); onPagerLockChange(itemKey, false);
    } else {
      const next = focalScaleTransform(INITIAL_TRANSFORM, DOUBLE_TAP_SCALE, x, y, viewport, fittedImage);
      scale.value = withTiming(next.scale, { duration: 180 }); translateX.value = withTiming(next.translateX, { duration: 180 }); translateY.value = withTiming(next.translateY, { duration: 180 });
      onTransformChange(itemKey, next); onPagerLockChange(itemKey, true);
    }
    onShowChrome();
  };
  const webPointerUp = (event: any) => {
    const point = webPoint(event); const start = webStart.current;
    const wasMulti = Boolean(start?.multi || webPointers.current.size > 1);
    webPointers.current.delete(event.pointerId);
    try { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* Capture may already be released by the browser. */ }
    if (wasMulti) {
      webPinch.current = undefined;
      if (webPointers.current.size === 1 && scale.value > 1.02) {
        const [pointerId, remaining] = [...webPointers.current.entries()][0];
        webPan.current = { pointerId, ...remaining, translateX: translateX.value, translateY: translateY.value };
      } else if (webPointers.current.size === 0) {
        webPan.current = undefined; webStart.current = undefined;
        onPagerLockChange(itemKey, scale.value > 1.02);
        const transform = boundedTransform({ scale: scale.value, translateX: translateX.value, translateY: translateY.value }, fittedImage, viewport);
        scale.value = transform.scale; translateX.value = transform.translateX; translateY.value = transform.translateY;
        onTransformChange(itemKey, transform);
      }
      event.preventDefault(); event.stopPropagation(); return;
    }
    webPan.current = undefined; webStart.current = undefined;
    if (!start) return;
    const dx = start.clientX === undefined ? point.x - start.x : event.clientX - start.clientX;
    const dy = start.clientY === undefined ? point.y - start.y : event.clientY - start.clientY;
    const moved = Math.hypot(dx, dy) > 10;
    if (scale.value > 1.02 && (moved || Date.now() - start.time > 420)) {
      const transform = boundedTransform({ scale: scale.value, translateX: translateX.value, translateY: translateY.value }, fittedImage, viewport);
      scale.value = transform.scale; translateX.value = transform.translateX; translateY.value = transform.translateY;
      onTransformChange(itemKey, transform); onPagerLockChange(itemKey, true); event.preventDefault(); event.stopPropagation(); return;
    }
    onPagerLockChange(itemKey, scale.value > 1.02);
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      onWebSwipePage(dx < 0 ? 1 : -1); event.preventDefault(); event.stopPropagation(); return;
    }
    onWebPageCancel(itemKey);
    if (Math.hypot(dx, dy) > 10 || Date.now() - start.time > 420) return;
    const now = Date.now(); const previous = webTap.current;
    if (now - previous.time < 300 && Math.hypot(point.x - previous.x, point.y - previous.y) < 38) {
      if (webTapTimer.current) clearTimeout(webTapTimer.current);
      webTapTimer.current = undefined; webTap.current = { time: 0, x: 0, y: 0 };
      webToggleZoomAt(point.x, point.y); event.preventDefault(); event.stopPropagation(); return;
    }
    webTap.current = { time: now, x: point.x, y: point.y };
    webTapTimer.current = setTimeout(() => { webTapTimer.current = undefined; onToggleChrome(); }, 300);
  };
  const webWheel = (event: any) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault(); event.stopPropagation();
    const current = { scale: scale.value, translateX: translateX.value, translateY: translateY.value };
    const nextScale = clampScale(current.scale * Math.exp(-event.deltaY * 0.01));
    const rect = event.currentTarget.getBoundingClientRect();
    const transform = focalScaleTransform(current, nextScale, event.clientX - rect.left, event.clientY - rect.top, viewport, fittedImage);
    scale.value = withTiming(transform.scale, { duration: 45 });
    translateX.value = withTiming(transform.translateX, { duration: 45 });
    translateY.value = withTiming(transform.translateY, { duration: 45 });
    onTransformChange(itemKey, transform); onPagerLockChange(itemKey, transform.scale > 1.02);
  };
  webWheelHandler.current = webWheel;
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const node = webSurfaceRef.current as HTMLElement | null;
    if (!node?.addEventListener) return;
    const handleWheel = (event: WheelEvent) => webWheelHandler.current(event);
    node.addEventListener("wheel", handleWheel, { passive: false });
    return () => node.removeEventListener("wheel", handleWheel);
  }, []);
  const webPointerCancel = (event: any) => {
    webPointers.current.delete(event.pointerId); webPinch.current = undefined; webPan.current = undefined; webStart.current = undefined;
    if (webPointers.current.size === 0) webTap.current = { time: 0, x: 0, y: 0 };
    onWebPageCancel(itemKey);
    onPagerLockChange(itemKey, scale.value > 1.02);
  };
  useEffect(() => () => {
    if (webFrame.current !== null) cancelAnimationFrame(webFrame.current);
    if (webTapTimer.current) clearTimeout(webTapTimer.current);
  }, []);

  const surface = (
    <View
      ref={webSurfaceRef}
      style={[styles.gestureSurface, Platform.OS === "web" && styles.webGestureSurface]}
      accessibilityRole="button"
      accessibilityLabel="Toggle photo viewer controls"
      {...(Platform.OS === "web" ? { onPointerDown: webPointerDown, onPointerMove: webPointerMove, onPointerUp: webPointerUp, onPointerCancel: webPointerCancel } as any : {})}
    >
      {item.uri ? (
        <Animated.View style={[styles.imageFrame, boundedStyle]}>
          <Image source={{ uri: item.uri }} resizeMode="contain" fadeDuration={0} onLoad={onImageLoad} style={styles.image} />
        </Animated.View>
      ) : (
        <View style={styles.missingImage}>
          <Text style={styles.missingImageText}>This image is still loading or is no longer available.</Text>
        </View>
      )}
    </View>
  );

  return Platform.OS === "web" ? surface : <GestureDetector gesture={gesture}>{surface}</GestureDetector>;
}

function stableItemKey(item: ImageViewerItem, itemIndex: number): string {
  return item.storagePath || item.uri || `image:${item.name || "unknown"}:${itemIndex}`;
}

function GalleryPage({ children, pageIndex, width, offset, reducedMotion }: {
  children: React.ReactNode;
  pageIndex: number;
  width: number;
  offset: SharedValue<number>;
  reducedMotion: boolean;
}) {
  const presentation = useAnimatedStyle(() => {
    const frame = pagePresentation(offset.value, pageIndex, width, reducedMotion);
    return { opacity: frame.opacity, transform: [{ scale: frame.scale }] };
  }, [pageIndex, width, reducedMotion]);
  return <View style={[styles.slide, { width: Math.max(1, width) }]}>
    <Animated.View style={[styles.pageReveal, presentation]}>{children}</Animated.View>
  </View>;
}

export function ImageZoomViewer({ items, index, onIndexChange, onClose, onDownload, onForward }: Props) {
  const insets = useSafeAreaInsets();
  const [viewerWidth, setViewerWidth] = useState(0);
  const [viewerHeight, setViewerHeight] = useState(0);
  const [activeIndex, setActiveIndex] = useState(Math.max(0, Math.min(index, Math.max(0, items.length - 1))));
  const [chromeVisible, setChromeVisible] = useState(true);
  const [optionsVisible, setOptionsVisible] = useState(false);
  const [pagerLocked, setPagerLocked] = useState(false);
  const galleryRef = useRef<ScrollViewInstance>(null);
  const zoomStates = useRef<Record<string, ZoomState>>({});
  const currentIndexRef = useRef(activeIndex);
  const currentWidthRef = useRef(0);

  const itemKeys = useMemo(() => items.map(stableItemKey), [items]);
  const current = items[activeIndex] || items[0];
  const viewport = { width: Math.max(1, viewerWidth), height: Math.max(1, viewerHeight) };
  const isZoomedAt = useCallback((targetIndex: number) => {
    const key = itemKeys[targetIndex];
    return key ? (zoomStates.current[key] || INITIAL_TRANSFORM).scale > 1.02 : false;
  }, [itemKeys]);

  useEffect(() => {
    const adjacent = [items[activeIndex - 1]?.uri, items[activeIndex]?.uri, items[activeIndex + 1]?.uri].filter(Boolean) as string[];
    if (adjacent.length) void ExpoImage.prefetch(adjacent);
  }, [activeIndex, items]);

  const reducedMotion = useReducedMotion();
  const pageOffset = useSharedValue(0);
  const webAnimation = useRef<number | null>(null);
  const webDrag = useRef<{ key: string; base: number } | null>(null);
  const positionedWidth = useRef(0);

  const cancelWebAnimation = useCallback(() => {
    if (webAnimation.current !== null) cancelAnimationFrame(webAnimation.current);
    webAnimation.current = null;
  }, []);
  useEffect(() => cancelWebAnimation, [cancelWebAnimation]);

  const commitIndex = useCallback((nextIndex: number) => {
    setPagerLocked(isZoomedAt(nextIndex));
    if (nextIndex === currentIndexRef.current) return;
    currentIndexRef.current = nextIndex;
    setActiveIndex(nextIndex);
    onIndexChange(nextIndex);
  }, [isZoomedAt, onIndexChange]);

  const setWebOffset = useCallback((offset: number) => {
    pageOffset.value = offset;
    galleryRef.current?.scrollTo({ x: offset, y: 0, animated: false });
  }, [pageOffset]);

  const selectIndex = useCallback((requestedIndex: number, animated: boolean) => {
    if (!items.length || !viewerWidth) return;
    const nextIndex = Math.max(0, Math.min(items.length - 1, requestedIndex));
    const target = viewerWidth * nextIndex;
    if (Platform.OS !== "web") {
      commitIndex(nextIndex);
      galleryRef.current?.scrollTo({ x: target, y: 0, animated: animated && !reducedMotion });
      return;
    }
    cancelWebAnimation();
    webDrag.current = null;
    const start = pageOffset.value;
    const duration = gallerySettleDuration(Math.abs(target - start), viewerWidth, reducedMotion);
    if (!animated || duration === 0) {
      setWebOffset(target);
      commitIndex(nextIndex);
      return;
    }
    let startedAt: number | undefined;
    const tick = (time: number) => {
      startedAt ??= time;
      const progress = Math.min(1, (time - startedAt) / duration);
      setWebOffset(start + (target - start) * galleryEase(progress));
      if (progress < 1) webAnimation.current = requestAnimationFrame(tick);
      else {
        webAnimation.current = null;
        commitIndex(nextIndex);
      }
    };
    webAnimation.current = requestAnimationFrame(tick);
  }, [cancelWebAnimation, commitIndex, items.length, pageOffset, reducedMotion, setWebOffset, viewerWidth]);

  useEffect(() => {
    const next = Math.max(0, Math.min(index, Math.max(0, items.length - 1)));
    // Internal page commits must not interrupt a scroll/settle with a second jump.
    if (next === currentIndexRef.current && positionedWidth.current === viewerWidth) return;
    cancelWebAnimation();
    webDrag.current = null;
    currentIndexRef.current = next;
    positionedWidth.current = viewerWidth;
    setActiveIndex(next);
    setPagerLocked(isZoomedAt(next));
    if (!viewerWidth) return;
    pageOffset.value = viewerWidth * next;
    const frame = requestAnimationFrame(() => galleryRef.current?.scrollTo({ x: viewerWidth * next, y: 0, animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [cancelWebAnimation, index, isZoomedAt, items.length, pageOffset, viewerWidth]);

  const onLayout = (event: any) => {
    const width = Math.max(1, event.nativeEvent.layout.width);
    const height = Math.max(1, event.nativeEvent.layout.height);
    currentWidthRef.current = width;
    setViewerWidth(width);
    setViewerHeight(height);
  };

  const onPagerLockChange = useCallback((key: string, locked: boolean) => {
    if (itemKeys[currentIndexRef.current] === key) setPagerLocked(locked);
  }, [itemKeys]);
  const onTransformChange = useCallback((key: string, transform: ImageTransform) => {
    zoomStates.current[key] = transform;
  }, []);
  const transformFor = useCallback((key: string): ImageTransform => zoomStates.current[key] || INITIAL_TRANSFORM, []);
  const onWebPageDrag = useCallback((key: string, deltaX: number) => {
    if (!viewerWidth || itemKeys[currentIndexRef.current] !== key || isZoomedAt(currentIndexRef.current)) return;
    if (!webDrag.current) {
      cancelWebAnimation();
      webDrag.current = { key, base: pageOffset.value };
    }
    if (webDrag.current.key !== key) return;
    // The gallery's content offset moves opposite to the finger's screen-space delta.
    setWebOffset(galleryDragOffset(webDrag.current.base, -deltaX, viewerWidth, items.length));
  }, [cancelWebAnimation, isZoomedAt, itemKeys, items.length, pageOffset, setWebOffset, viewerWidth]);
  const onWebPageCancel = useCallback((key: string) => {
    if (webDrag.current?.key !== key) return;
    selectIndex(currentIndexRef.current, true);
  }, [selectIndex]);
  const onPageScroll = useAnimatedScrollHandler({
    onScroll: (event) => { pageOffset.value = event.contentOffset.x; },
  });
  const onMomentumScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!viewerWidth || Platform.OS === "web") return;
    const next = Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.x / viewerWidth)));
    commitIndex(next);
  };

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root}>
        <View style={styles.viewer} onLayout={onLayout}>
          {items.length ? (
            <Animated.ScrollView
              ref={galleryRef}
              horizontal
              pagingEnabled={Platform.OS !== "web"}
              scrollEnabled={!pagerLocked}
              directionalLockEnabled
              nestedScrollEnabled
              decelerationRate="fast"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pagerContent}
              style={styles.pager}
              onMomentumScrollEnd={onMomentumScrollEnd}
              onScroll={onPageScroll}
              scrollEventThrottle={16}
            >
              {items.map((item, itemIndex) => {
                const key = itemKeys[itemIndex];
                return (
                  <GalleryPage key={key} pageIndex={itemIndex} width={viewerWidth} offset={pageOffset} reducedMotion={reducedMotion}>
                    <PhotoSlide
                      item={item}
                      itemKey={key}
                      viewport={viewport}
                      initialTransform={transformFor(key)}
                      onTransformChange={onTransformChange}
                      onPagerLockChange={onPagerLockChange}
                      onToggleChrome={() => setChromeVisible((visible) => !visible)}
                      onShowChrome={() => setChromeVisible(true)}
                      onWebSwipePage={(direction) => { if (Platform.OS === "web") selectIndex(itemIndex + direction, true); }}
                      onWebPageDrag={onWebPageDrag}
                      onWebPageCancel={onWebPageCancel}
                    />
                  </GalleryPage>
                );
              })}
            </Animated.ScrollView>
          ) : (
            <View style={styles.missingImage}><Text style={styles.missingImageText}>This image is no longer available on this device.</Text></View>
          )}

          {chromeVisible ? (
            <SafeAreaView pointerEvents="box-none" edges={["top"]} style={styles.headerSafeArea}>
              <View style={styles.header}>
                <Text numberOfLines={1} style={styles.count}>{items.length > 1 ? `${activeIndex + 1} / ${items.length}` : "Photo"}</Text>
                <View style={styles.actions}>
                  <Pressable onPress={() => setOptionsVisible(true)} style={styles.actionButton} accessibilityRole="button" accessibilityLabel="Open image options"><Text style={styles.actionGlyph}>⋮</Text></Pressable>
                  <Pressable onPress={() => onDownload(current)} style={styles.actionButton} accessibilityRole="button" accessibilityLabel="Download image"><Text style={styles.actionGlyph}>↓</Text></Pressable>
                  <Pressable onPress={onClose} style={styles.actionButton} accessibilityRole="button" accessibilityLabel="Close image viewer"><Text style={styles.actionGlyph}>×</Text></Pressable>
                </View>
              </View>
            </SafeAreaView>
          ) : null}

          {chromeVisible && items.length > 1 ? (
            <View pointerEvents="box-none" style={[styles.navigation, { bottom: Math.max(18, insets.bottom + 14) }]}>
              <Pressable onPress={() => selectIndex(activeIndex - 1, true)} disabled={activeIndex === 0} style={[styles.navButton, activeIndex === 0 && styles.disabled]} accessibilityRole="button" accessibilityLabel="Previous photo"><Text style={styles.navGlyph}>‹</Text></Pressable>
              <Pressable onPress={() => selectIndex(activeIndex + 1, true)} disabled={activeIndex === items.length - 1} style={[styles.navButton, activeIndex === items.length - 1 && styles.disabled]} accessibilityRole="button" accessibilityLabel="Next photo"><Text style={styles.navGlyph}>›</Text></Pressable>
            </View>
          ) : null}

          {optionsVisible ? (
            <View style={styles.optionsLayer}>
              <Pressable style={styles.optionsDismiss} onPress={() => setOptionsVisible(false)} accessibilityRole="button" accessibilityLabel="Close image options" />
              <View style={[styles.optionsSheet, { marginBottom: Math.max(14, insets.bottom + 8) }]}>
                <Text style={styles.optionsTitle}>Photo options</Text>
                <Pressable onPress={() => { setOptionsVisible(false); if (current) onForward(current); }} style={styles.optionItem} accessibilityRole="button" accessibilityLabel="Forward photo"><Text style={styles.optionGlyph}>↗</Text><Text style={styles.optionText}>Forward</Text></Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

export default ImageZoomViewer;

const styles = StyleSheet.create({
  root: { flex: 1 },
  viewer: { flex: 1, backgroundColor: IMAGE_BACKGROUND },
  pager: { flex: 1 },
  pageReveal: { flex: 1, width: "100%", height: "100%" },
  pagerContent: { flexGrow: 0, alignItems: "stretch" },
  slide: { height: "100%", minHeight: 1, alignItems: "center", justifyContent: "center" },
  gestureSurface: { flex: 1, width: "100%", minHeight: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  webGestureSurface: { touchAction: "none", userSelect: "none", WebkitUserSelect: "none", cursor: "grab" } as any,
  imageFrame: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center" },
  image: { width: "100%", height: "100%" },
  missingImage: { flex: 1, width: "100%", alignItems: "center", justifyContent: "center", padding: 28 },
  missingImageText: { color: "#FFFFFFAA", textAlign: "center", fontSize: 14, fontWeight: "700" },
  headerSafeArea: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 3 },
  header: { minHeight: 58, paddingHorizontal: 16, paddingBottom: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#05070DCC", borderBottomWidth: 1, borderBottomColor: "#FFFFFF24" },
  count: { color: "#FFFFFFCC", fontSize: 12, fontWeight: "800" },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  actionButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF22" },
  actionGlyph: { color: "#FFFFFF", fontSize: 25, lineHeight: 28, fontWeight: "700" },
  navigation: { position: "absolute", left: 14, right: 14, zIndex: 3, flexDirection: "row", justifyContent: "space-between" },
  navButton: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF22" },
  navGlyph: { color: "#FFFFFF", fontSize: 34, lineHeight: 36, fontWeight: "300" },
  disabled: { opacity: 0.3 },
  optionsLayer: { ...StyleSheet.absoluteFill, zIndex: 8, justifyContent: "flex-end" },
  optionsDismiss: { ...StyleSheet.absoluteFill, backgroundColor: "#00000066" },
  optionsSheet: { margin: 14, padding: 16, borderRadius: 22, backgroundColor: "#17233D", borderWidth: 1, borderColor: "#FFFFFF22", gap: 6 },
  optionsTitle: { color: "#FFFFFF99", fontSize: 11, fontWeight: "900", letterSpacing: 1, textTransform: "uppercase", marginBottom: 3 },
  optionItem: { minHeight: 50, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, backgroundColor: "#FFFFFF12" },
  optionGlyph: { color: "#FFFFFF", fontSize: 21 },
  optionText: { color: "#FFFFFF", fontSize: 15, fontWeight: "900" },
});
