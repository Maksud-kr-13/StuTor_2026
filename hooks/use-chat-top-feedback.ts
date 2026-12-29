import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { useFocusEffect } from "expo-router";
import { createChatFeedbackController, type ChatFeedback } from "@/lib/chat-feedback";

export function useChatTopFeedback(scopeKey: string) {
  const [notice, setNotice] = useState<ChatFeedback | null>(null);
  const controller = useMemo(() => createChatFeedbackController(setNotice), []);
  useLayoutEffect(() => { controller.clear(); }, [controller, scopeKey]);
  useFocusEffect(useCallback(() => () => controller.clear(), [controller]));
  // Clearing, rather than permanently disposing, also permits StrictMode effect remounts.
  useLayoutEffect(() => () => controller.clear(), [controller]);
  return { notice, showFeedback: controller.show, clearFeedback: controller.clear };
}
