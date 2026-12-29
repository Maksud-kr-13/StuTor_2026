import { useCallback, useEffect, useRef } from "react";
import {
  Keyboard,
  Platform,
  type ScrollView,
  type TextInputProps,
  type ScrollViewInstance,
} from "react-native";

type ScrollViewRef = { current: ScrollViewInstance | null };

type ScrollResponder = {
  scrollResponderScrollNativeHandleToKeyboard?: (
    nodeHandle: number,
    additionalOffset: number,
    preventNegativeScrollOffset: boolean,
  ) => void;
};

/** Scrolls the focused native input above the software keyboard after the viewport changes. */
export function useFocusedInputReveal(scrollViewRef: ScrollViewRef, enabled = true) {
  const focusedTarget = useRef<number | undefined>(undefined);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const revealFocusedInput = useCallback(() => {
    const target = focusedTarget.current;
    if (target === undefined) return;
    const responder = scrollViewRef.current?.getScrollResponder() as ScrollResponder | null | undefined;
    responder?.scrollResponderScrollNativeHandleToKeyboard?.(target, 24, true);
  }, [scrollViewRef]);

  const scheduleReveal = useCallback((delay: number) => {
    if (revealTimer.current) clearTimeout(revealTimer.current);
    revealTimer.current = setTimeout(revealFocusedInput, delay);
  }, [revealFocusedInput]);

  const onInputFocus = useCallback<NonNullable<TextInputProps["onFocus"]>>((event) => {
    if (Platform.OS === "web") return;
    const nativeEvent = (event as unknown as { nativeEvent?: { target?: number } }).nativeEvent;
    const target = Number(nativeEvent?.target);
    if (!Number.isFinite(target)) return;
    focusedTarget.current = target;
    scheduleReveal(Platform.OS === "android" ? 300 : 220);
  }, [scheduleReveal]);

  useEffect(() => {
    if (!enabled) {
      focusedTarget.current = undefined;
      if (revealTimer.current) clearTimeout(revealTimer.current);
      return;
    }
    if (Platform.OS === "web") return;
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const subscription = Keyboard.addListener(showEvent, () => {
      scheduleReveal(Platform.OS === "ios" ? 260 : 80);
    });
    return () => {
      subscription.remove();
      if (revealTimer.current) clearTimeout(revealTimer.current);
    };
  }, [enabled, scheduleReveal]);

  return onInputFocus;
}
