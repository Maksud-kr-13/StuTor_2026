import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  AppState,
  Platform,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputContentSizeChangeEvent,
} from "react-native";
import {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { chatComposerControls, chatComposerInputHeight } from "@/lib/chat-composer-utils";

const MIN_COMPOSER_INPUT_HEIGHT = 28;
const MAX_COMPOSER_INPUT_HEIGHT = 112;
const FIRST_LINE_CONTENT_HEIGHT = 20;
type DraftUpdate = SetStateAction<string>;

async function persistChatDraft(storageKey: string, draft: string): Promise<void> {
  try {
    if (draft.length > 0) await AsyncStorage.setItem(storageKey, draft);
    else await AsyncStorage.removeItem(storageKey);
  } catch {
    // Draft storage is best-effort; local typing must remain responsive.
  }
}

export type ChatComposerDraftHandle = {
  getDraft: () => string;
  setDraft: (value: DraftUpdate) => void;
  clearDraft: () => void;
};

export type ChatComposerDraftRenderState = {
  draft: string;
  updateDraft: (value: DraftUpdate) => void;
  composerInputRef: RefObject<TextInputInstance | null>;
  handleTextChange: (event: any) => void;
  handleTextChangeText: (value: string) => void;
  composerInputHeight: number;
  composerActionMorphStyle: any;
  composerInputScrollEnabled: boolean;
  composerControls: ReturnType<typeof chatComposerControls>;
  isComposing: boolean;
  handleComposerKeyPress: (event: any) => void;
  onContentSizeChange: (event: TextInputContentSizeChangeEvent) => void;
};

type ChatComposerDraftProps = {
  visible?: boolean;
  storageKey?: string;
  keyboardVisible: boolean;
  hasAttachment?: boolean;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  children: (state: ChatComposerDraftRenderState) => ReactNode;
};

/**
 * Keeps draft keystrokes, multiline measurement, and send/mic animation local to
 * the composer. The conversation screen only receives typing-presence updates;
 * its full message list is not reconciled for every character.
 */
export const ChatComposerDraft = forwardRef<ChatComposerDraftHandle, ChatComposerDraftProps>(
  function ChatComposerDraft(
    { visible = true, storageKey, keyboardVisible, hasAttachment = false, onDraftChange, onSend, children },
    ref,
  ) {
    const [draft, setDraftState] = useState("");
    const draftRef = useRef("");
    const onDraftChangeRef = useRef(onDraftChange);
    onDraftChangeRef.current = onDraftChange;
    const composerInputRef = useRef<TextInputInstance>(null);
    const restoreFocusAfterDraftRef = useRef(false);
    const lastTextInputEventCountRef = useRef<number | undefined>(undefined);
    const ignoreBeforeEventCountRef = useRef<number | undefined>(undefined);
    const ignoredTextEventCountRef = useRef<number | undefined>(undefined);
    const [composerInputHeight, setComposerInputHeight] = useState(MIN_COMPOSER_INPUT_HEIGHT);
    const baselineContentHeightRef = useRef(FIRST_LINE_CONTENT_HEIGHT);
    const [composerInputScrollEnabled, setComposerInputScrollEnabled] = useState(false);
    const [draftStorageHydrated, setDraftStorageHydrated] = useState(!storageKey);
    const draftStorageHydratedRef = useRef(!storageKey);
    const draftEditedRef = useRef(false);
    const composerActionMorphProgress = useSharedValue(0);

    const updateDraft = useCallback((value: DraftUpdate) => {
      const nextDraft = typeof value === "function" ? value(draftRef.current) : value;
      draftEditedRef.current = true;
      draftRef.current = nextDraft;
      setDraftState(nextDraft);
      onDraftChangeRef.current(nextDraft);
    }, []);

    const clearDraft = useCallback(() => {
      ignoreBeforeEventCountRef.current = lastTextInputEventCountRef.current;
      ignoredTextEventCountRef.current = undefined;
      updateDraft("");
    }, [updateDraft]);

    const handleTextChange = useCallback((event: any) => {
      const nextEventCount = Number(event?.nativeEvent?.eventCount);
      const ignoredEventCount = ignoreBeforeEventCountRef.current;
      if (!Number.isFinite(nextEventCount)) return;
      if (ignoredEventCount !== undefined && nextEventCount <= ignoredEventCount) {
        ignoredTextEventCountRef.current = nextEventCount;
        return;
      }
      ignoredTextEventCountRef.current = undefined;
      if (ignoredEventCount !== undefined) ignoreBeforeEventCountRef.current = undefined;
      lastTextInputEventCountRef.current = nextEventCount;
    }, []);

    const handleTextChangeText = useCallback((value: string) => {
      if (ignoredTextEventCountRef.current !== undefined) {
        ignoredTextEventCountRef.current = undefined;
        return;
      }
      // React Native Web can briefly drop the native selection when the
      // controlled draft and the typing-presence update reconcile together.
      // Remember that this edit started from a focused input and repair only
      // that specific transition; do not steal focus during navigation or
      // when a draft is restored from storage.
      if (composerInputRef.current?.isFocused?.()) restoreFocusAfterDraftRef.current = true;
      updateDraft(value);
    }, [updateDraft]);

    useImperativeHandle(ref, () => ({
      getDraft: () => draftRef.current,
      setDraft: updateDraft,
      clearDraft,
    }), [clearDraft, updateDraft]);

    useEffect(() => {
      let active = true;
      draftEditedRef.current = false;
      draftStorageHydratedRef.current = !storageKey;
      setDraftStorageHydrated(!storageKey);
      if (!storageKey) return () => { active = false; };

      void AsyncStorage.getItem(storageKey)
        .then((storedDraft) => {
          if (!active || draftEditedRef.current) return;
          const restoredDraft = storedDraft ?? "";
          draftRef.current = restoredDraft;
          setDraftState(restoredDraft);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!active) return;
          draftStorageHydratedRef.current = true;
          setDraftStorageHydrated(true);
        });

      return () => { active = false; };
    }, [storageKey]);

    useEffect(() => {
      if (!storageKey || !draftStorageHydrated) return;
      const timer = setTimeout(() => { void persistChatDraft(storageKey, draftRef.current); }, 250);
      return () => clearTimeout(timer);
    }, [draft, draftStorageHydrated, storageKey]);

    useEffect(() => {
      const key = storageKey;
      return () => {
        if (key && (draftStorageHydratedRef.current || draftEditedRef.current)) {
          void persistChatDraft(key, draftRef.current);
        }
      };
    }, [storageKey]);

    useEffect(() => {
      if (!storageKey) return;
      const subscription = AppState.addEventListener("change", (state) => {
        if (state !== "active" && (draftStorageHydratedRef.current || draftEditedRef.current)) {
          void persistChatDraft(storageKey, draftRef.current);
        }
      });
      return () => subscription.remove();
    }, [storageKey]);

    const composerControls = chatComposerControls(draft, keyboardVisible, hasAttachment);
    const isComposing = Boolean(draft.trim() || hasAttachment);
    const composerActionMorphStyle = useAnimatedStyle(() => {
      const progress = composerActionMorphProgress.value;
      return { width: 58 - progress * 10, height: 52 - progress * 4, borderRadius: 26 - progress * 2 };
    });

    useEffect(() => {
      if (draft.length === 0) {
        baselineContentHeightRef.current = FIRST_LINE_CONTENT_HEIGHT;
        setComposerInputHeight((current) => current === MIN_COMPOSER_INPUT_HEIGHT ? current : MIN_COMPOSER_INPUT_HEIGHT);
        setComposerInputScrollEnabled(false);
      }
    }, [draft.length]);

    useEffect(() => {
      if (!restoreFocusAfterDraftRef.current) return;
      restoreFocusAfterDraftRef.current = false;
      const frame = requestAnimationFrame(() => {
        if (!composerInputRef.current?.isFocused?.()) composerInputRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }, [draft]);

    useEffect(() => {
      composerActionMorphProgress.value = withTiming(isComposing ? 1 : 0, { duration: 230, easing: Easing.out(Easing.cubic) });
    }, [composerActionMorphProgress, isComposing]);

    useEffect(() => {
      if (!visible) composerInputRef.current?.blur();
    }, [visible]);

    const handleComposerKeyPress = useCallback((event: any) => {
      if (Platform.OS !== "web" || event.nativeEvent?.key !== "Enter" || event.nativeEvent?.shiftKey) return;
      event.preventDefault?.();
      if (draftRef.current.trim() || hasAttachment) onSend();
    }, [hasAttachment, onSend]);

    const onContentSizeChange = useCallback((event: TextInputContentSizeChangeEvent) => {
      const measuredHeight = Math.ceil(event.nativeEvent.contentSize?.height || 0);
      if (measuredHeight <= 0 || draftRef.current.length === 0) {
        if (measuredHeight > 0) baselineContentHeightRef.current = measuredHeight;
        setComposerInputHeight((current) => current === MIN_COMPOSER_INPUT_HEIGHT ? current : MIN_COMPOSER_INPUT_HEIGHT);
        setComposerInputScrollEnabled(false);
        return;
      }

      if (baselineContentHeightRef.current === 0) baselineContentHeightRef.current = measuredHeight;
      const nextHeight = chatComposerInputHeight(measuredHeight, baselineContentHeightRef.current);
      setComposerInputHeight((current) => current === nextHeight ? current : nextHeight);
      const shouldScroll = nextHeight >= MAX_COMPOSER_INPUT_HEIGHT;
      setComposerInputScrollEnabled((current) => current === shouldScroll ? current : shouldScroll);
    }, []);

    const renderState: ChatComposerDraftRenderState = {
      draft,
      updateDraft,
      composerInputRef,
      handleTextChange,
      handleTextChangeText,
      composerInputHeight,
      composerActionMorphStyle,
      composerInputScrollEnabled,
      composerControls,
      isComposing,
      handleComposerKeyPress,
      onContentSizeChange,
    };
    const content = children(renderState);

    return visible ? <>{content}</> : <View pointerEvents="none" style={styles.hidden}>{content}</View>;
  },
);

ChatComposerDraft.displayName = "ChatComposerDraft";

const styles = StyleSheet.create({
  hidden: { display: "none" },
});
