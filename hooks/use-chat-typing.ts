import { useFocusEffect } from "expo-router";
import { AppState, Platform } from "react-native";
import { useCallback, useEffect, useRef } from "react";
import { createChatTypingLifecycle, type ChatTypingLifecycle } from "@/lib/chat-typing-lifecycle";

type UseChatTypingOptions = {
  scope?: string;
  enabled: boolean;
  online: boolean;
  connected: boolean;
  setTyping: (scope: string, typing: boolean, startedAt?: number) => void;
};

/** Keeps typing presence scoped to one focused, foreground, connected chat. */
export function useChatTyping({ scope, enabled, online, connected, setTyping }: UseChatTypingOptions) {
  const senderRef = useRef(setTyping);
  senderRef.current = setTyping;
  const controllerRef = useRef<ChatTypingLifecycle | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createChatTypingLifecycle({
      scope,
      sendTyping: (typingScope, typing, startedAt) => senderRef.current(typingScope, typing, startedAt),
    });
  }
  const controller = controllerRef.current;

  useEffect(() => controller.setSender((typingScope, typing, startedAt) => senderRef.current(typingScope, typing, startedAt)), [controller]);
  useEffect(() => controller.setScope(scope), [controller, scope]);
  useEffect(() => {
    controller.setEnabled(enabled);
    controller.setOnline(online);
    controller.setConnected(connected);
  }, [connected, controller, enabled, online]);

  useFocusEffect(useCallback(() => {
    controller.setFocused(true);
    return () => controller.setFocused(false);
  }, [controller]));

  useEffect(() => {
    const browserVisible = () => Platform.OS !== "web" || typeof document === "undefined" || document.visibilityState === "visible";
    const updateForeground = (state: string) => controller.setForeground(state === "active" && browserVisible());
    updateForeground(AppState.currentState ?? "unknown");
    const appStateSubscription = AppState.addEventListener("change", updateForeground);
    const updateBrowserVisibility = () => updateForeground(AppState.currentState ?? "unknown");
    const handleBrowserBlur = () => controller.setForeground(false);
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", updateBrowserVisibility);
      window.addEventListener("focus", updateBrowserVisibility);
      window.addEventListener("blur", handleBrowserBlur);
    }
    return () => {
      appStateSubscription.remove();
      if (Platform.OS === "web" && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", updateBrowserVisibility);
        window.removeEventListener("focus", updateBrowserVisibility);
        window.removeEventListener("blur", handleBrowserBlur);
      }
    };
  }, [controller]);

  useEffect(() => () => controller.dispose(), [controller]);

  return { edit: controller.edit, handleInputBlur: controller.handleInputBlur, stop: controller.stop };
}
