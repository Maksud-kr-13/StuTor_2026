import { router, useGlobalSearchParams, useSegments } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppIcon, Avatar, useStuTorPalette } from "@/components/stutor-ui";
import { subscribeToCloudflareInboxEvents } from "@/lib/cloudflare-chat";
import { CLOUDFLARE_INBOX_EVENT_TTL_MS, cloudflareInboxEventKey, expirePendingCloudflareInboxEvents, isBlockedGroupInboxSender, isIncomingMessageInboxEvent, queuePendingCloudflareInboxEvent, resolveCloudflareInboxEventTarget, resolvePendingCloudflareInboxEvents, type PendingCloudflareInboxEvent } from "@/lib/cloudflare-inbox-events";
import { isChatMuted } from "@/lib/chat-mute-utils";
import { useStuTor } from "@/lib/stutor-state";
import { gameUnlockApprovalMessage, newlyApprovedGameUnlocks } from "@/lib/game-unlock-utils";
import { isWithinQuietHours, useNotificationSettings } from "@/lib/notification-settings";
import { newlyArrivedIncomingMessages } from "@/lib/chat-notification-utils";
import { showBrowserNotification } from "@/lib/browser-notifications";

type Banner = {
  contactId?: string;
  messageId?: string;
  name: string;
  senderName?: string;
  text: string;
  avatarUri?: string;
  tint: string;
  kind?: "group";
  route: "/" | "/discover" | "/chat/[id]" | "/game";
  durationMs?: number;
  dedupeKey?: string;
};

const DEFAULT_BANNER_DURATION_MS = 1500;
const INCOMING_MESSAGE_BANNER_DURATION_MS = 3000;

function groupMessageBannerSender(group: { members: readonly { uid: string; uniqueId: string; name: string }[] }, message: { sender?: string; senderUid?: string; senderUniqueId?: string }): string {
  const senderUid = message.senderUid?.trim();
  const senderUniqueId = message.senderUniqueId?.trim().toUpperCase();
  const member = group.members.find((candidate) => (senderUid && candidate.uid === senderUid) || (senderUniqueId && candidate.uniqueId.trim().toUpperCase() === senderUniqueId));
  const senderName = member?.name?.trim() || message.sender?.trim() || "Someone";
  return senderName;
}

function groupMessageBannerText(message: { text?: string; attachment?: { kind?: string } }): string {
  const content = message.text || `Sent a ${message.attachment?.kind || "message"}`;
  return content;
}

function rememberInboxEventKey(keys: Set<string>, key: string): void {
  keys.add(key);
  if (keys.size > 500) {
    const oldest = keys.values().next().value as string | undefined;
    if (oldest) keys.delete(oldest);
  }
}

function rememberNotificationBannerKey(keys: Set<string>, key: string): void {
  keys.add(key);
  if (keys.size > 500) {
    const oldest = keys.values().next().value as string | undefined;
    if (oldest) keys.delete(oldest);
  }
}

export function StuTorNotificationLayer() {
  const { profile, firebaseUid, contacts, requests, conversations, groups, groupConversations, studentNotices, gameUnlockRequests, mutedContactsUntil, blockedAccounts } = useStuTor();
  const [notificationSettings] = useNotificationSettings();
  const allowMessageAlerts = notificationSettings.messageNotificationsEnabled && !isWithinQuietHours(notificationSettings);
  const palette = useStuTorPalette();
  const insets = useSafeAreaInsets();
  const segments = useSegments() as string[];
  const routeParams = useGlobalSearchParams<{ id?: string | string[] }>();
  const routeId = Array.isArray(routeParams.id) ? routeParams.id[0] : routeParams.id;
  const openConversationId = segments[0] === "chat" ? String(routeId || "") : "";
  const [banner, setBanner] = useState<Banner>();
  const activeBanner = useRef<Banner | undefined>(undefined);
  const queuedBanners = useRef<Banner[]>([]);
  const notificationBannerKeys = useRef(new Set<string>());
  const previousMessageIds = useRef<Record<string, Set<string>>>({});
  const notificationSessionStartedAt = useRef(Date.now());
  const previousStatuses = useRef<Record<string, string>>({});
  const previousRequestIds = useRef<Set<string>>(new Set());
  const previousNoticeIds = useRef<Set<string>>(new Set());
  const firstSnapshot = useRef(true);
  const firstNoticeSnapshot = useRef(true);
  const firstRequestSnapshot = useRef(true);
  const previousUnlockStatuses = useRef<Record<string, string>>({});
  const previousUnlockProfile = useRef("");
  const firstUnlockSnapshot = useRef(true);
  const pendingUnlockBanner = useRef<Banner | undefined>(undefined);
  const appState = useRef(AppState.currentState);
  const accountKey = useRef("");
  const [pendingInboxEvents, setPendingInboxEvents] = useState<PendingCloudflareInboxEvent[]>([]);
  const seenInboxEventKeys = useRef(new Set<string>());
  const knownMessageIds = useRef<Record<string, Set<string>>>({});
  const queueBanners = useCallback((nextBanners: readonly Banner[]) => {
    for (const nextBanner of nextBanners) {
      if (nextBanner.dedupeKey && notificationBannerKeys.current.has(nextBanner.dedupeKey)) continue;
      if (nextBanner.dedupeKey) rememberNotificationBannerKey(notificationBannerKeys.current, nextBanner.dedupeKey);
      showBrowserNotification({
        title: nextBanner.senderName ? `${nextBanner.senderName} · ${nextBanner.name}` : nextBanner.name,
        body: nextBanner.text,
        tag: nextBanner.dedupeKey,
        path: nextBanner.contactId ? `/chat/${encodeURIComponent(nextBanner.contactId)}` : undefined,
      });
      if (!activeBanner.current) {
        activeBanner.current = nextBanner;
        setBanner(nextBanner);
      } else {
        if (queuedBanners.current.length >= 50) queuedBanners.current.shift();
        queuedBanners.current.push(nextBanner);
      }
    }
  }, []);
  const dismissBanner = useCallback(() => {
    const nextBanner = queuedBanners.current.shift();
    activeBanner.current = nextBanner;
    setBanner(nextBanner);
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      appState.current = next;
      if (next === "active" && pendingUnlockBanner.current) {
        queueBanners([pendingUnlockBanner.current]);
        pendingUnlockBanner.current = undefined;
      }
    });
    return () => subscription.remove();
  }, [queueBanners]);

  useEffect(() => {
    const nextAccountKey = profile && firebaseUid ? `${firebaseUid}:${profile.uniqueId}` : "";
    if (accountKey.current === nextAccountKey) return;
    accountKey.current = nextAccountKey;
    previousMessageIds.current = {};
    notificationSessionStartedAt.current = Date.now();
    firstSnapshot.current = true;
    seenInboxEventKeys.current.clear();
    notificationBannerKeys.current.clear();
    queuedBanners.current = [];
    activeBanner.current = undefined;
    knownMessageIds.current = {};
    setPendingInboxEvents([]);
    setBanner(undefined);
  }, [firebaseUid, profile?.uniqueId]);

  useEffect(() => {
    const nextKnown: Record<string, Set<string>> = {};
    for (const contact of contacts) {
      nextKnown[`direct:${contact.id}`] = new Set((conversations[contact.id] || []).map((message) => message.id));
    }
    for (const group of groups) {
      nextKnown[`group:${group.id}`] = new Set((groupConversations[group.id] || []).map((message) => message.id));
    }
    knownMessageIds.current = nextKnown;
  }, [contacts, conversations, groupConversations, groups]);

  useEffect(() => {
    if (!profile || !firebaseUid) return;
    return subscribeToCloudflareInboxEvents((event) => {
      if (appState.current !== "active" || !isIncomingMessageInboxEvent(event)) return;
      const key = cloudflareInboxEventKey(event);
      if (seenInboxEventKeys.current.has(key)) return;
      const target = resolveCloudflareInboxEventTarget(event, {
        profile,
        uid: firebaseUid,
        contacts,
        groups,
        blockedUniqueIds: blockedAccounts.map((account) => account.uniqueId),
      });
      if (target && knownMessageIds.current[`${event.scope}:${target.id}`]?.has(event.messageId)) {
        rememberInboxEventKey(seenInboxEventKeys.current, key);
        return;
      }
      setPendingInboxEvents((current) => queuePendingCloudflareInboxEvent(current, event, target || undefined, Date.now()));
    });
  }, [blockedAccounts, contacts, firebaseUid, groups, profile]);

  useEffect(() => {
    if (!profile || !firebaseUid || !pendingInboxEvents.length) return;
    const resolution = resolvePendingCloudflareInboxEvents(pendingInboxEvents, {
      profile: { uniqueId: profile.uniqueId },
      uid: firebaseUid,
      contacts,
      groups,
      blockedUniqueIds: blockedAccounts.map((account) => account.uniqueId),
    }, knownMessageIds.current);
    for (const key of resolution.ignoredEventKeys) rememberInboxEventKey(seenInboxEventKeys.current, key);
    if (resolution.changed) setPendingInboxEvents(resolution.pending);
  }, [blockedAccounts, contacts, firebaseUid, groups, pendingInboxEvents, profile?.uniqueId]);

  useEffect(() => {
    if (!pendingInboxEvents.length) return;
    const earliestExpiry = Math.min(...pendingInboxEvents.map((item) => item.receivedAt + CLOUDFLARE_INBOX_EVENT_TTL_MS));
    const timeout = setTimeout(() => {
      setPendingInboxEvents((current) => expirePendingCloudflareInboxEvents(current, Date.now()));
    }, Math.max(0, earliestExpiry - Date.now()));
    return () => clearTimeout(timeout);
  }, [pendingInboxEvents]);

  useEffect(() => {
    if (!profile) return;
    const incoming: Banner[] = [];
    const approved: Omit<Banner, "route">[] = [];
    const foreground = appState.current === "active";
    const sessionStartedAt = notificationSessionStartedAt.current;
    for (const contact of contacts.filter((item) => item.status === "connected")) {
      const messages = conversations[contact.id] || [];
      const key = `direct:${contact.id}`;
      const newMessages = newlyArrivedIncomingMessages(messages, previousMessageIds.current[key], sessionStartedAt);
      if (foreground && messages.length) previousMessageIds.current[key] = new Set(messages.map((message) => message.id));
      if (foreground && allowMessageAlerts && !blockedAccounts.some((account) => account.uniqueId === contact.uniqueId) && contact.id !== openConversationId && !isChatMuted(mutedContactsUntil, contact.uniqueId)) {
        for (const message of newMessages) incoming.push({
          contactId: contact.id,
          messageId: message.id,
          name: contact.name,
          text: message.text || `Sent a ${message.attachment?.kind || "message"}`,
          avatarUri: contact.avatarUri,
          tint: contact.tint,
          route: "/chat/[id]",
          durationMs: INCOMING_MESSAGE_BANNER_DURATION_MS,
          dedupeKey: `message:direct:${contact.id}:${message.id}`,
        });
      }
      if (previousStatuses.current[contact.uniqueId] === "pending") approved.push({ contactId: contact.id, name: contact.name, text: "Accepted your connection request", avatarUri: contact.avatarUri, tint: contact.tint });
    }
    for (const group of groups) {
      const messages = groupConversations[group.id] || [];
      const key = `group:${group.id}`;
      const newMessages = newlyArrivedIncomingMessages(messages, previousMessageIds.current[key], sessionStartedAt);
      if (foreground && messages.length) previousMessageIds.current[key] = new Set(messages.map((message) => message.id));
      const isMember = group.members.some((member) => member.uid === firebaseUid);
      for (const message of newMessages) {
        const senderBlocked = isBlockedGroupInboxSender(message, group.members, blockedAccounts.map((account) => account.uniqueId));
        if (!foreground || !allowMessageAlerts || !isMember || isChatMuted(mutedContactsUntil, group.id) || senderBlocked || group.id === openConversationId) continue;
        incoming.push({
          contactId: group.id,
          messageId: message.id,
          name: group.name,
          senderName: groupMessageBannerSender(group, message),
          text: groupMessageBannerText(message),
          tint: "#5B6EE1",
          route: "/chat/[id]",
          durationMs: INCOMING_MESSAGE_BANNER_DURATION_MS,
          dedupeKey: `message:group:${group.id}:${message.id}`,
        });
      }
    }
    const snapshotWasFirst = firstSnapshot.current;
    for (const contact of contacts) previousStatuses.current[contact.uniqueId] = contact.status;
    if (snapshotWasFirst) firstSnapshot.current = false;
    else if (foreground && approved.length) queueBanners([{ ...approved.at(-1)!, route: "/discover" }]);
    if (incoming.length) queueBanners(incoming);
  }, [allowMessageAlerts, blockedAccounts, contacts, conversations, firebaseUid, groupConversations, groups, mutedContactsUntil, openConversationId, profile, queueBanners]);

  useEffect(() => {
    if (!pendingInboxEvents.length) return;
    const completedKeys = new Set<string>();
    const readyBanners: Banner[] = [];
    for (const pending of pendingInboxEvents) {
      const { event, target } = pending;
      if (!target) continue;
      const messages = event.scope === "direct" ? conversations[target.id] || [] : groupConversations[target.id] || [];
      const message = messages.find((item) => item.id === event.messageId);
      if (!message) continue;
      const key = cloudflareInboxEventKey(event);
      completedKeys.add(key);
      if (!profile || !allowMessageAlerts || appState.current !== "active" || target.id === openConversationId || message.mine || message.senderUid === firebaseUid || message.unsent) continue;
      if (event.scope === "direct") {
        const contact = contacts.find((item) => item.id === target.id && item.status === "connected");
        if (!contact || blockedAccounts.some((account) => account.uniqueId.toUpperCase() === contact.uniqueId.toUpperCase()) || isChatMuted(mutedContactsUntil, contact.uniqueId)) continue;
        readyBanners.push({
          contactId: contact.id,
          messageId: message.id,
          name: contact.name,
          text: message.text || `Sent a ${message.attachment?.kind || "message"}`,
          avatarUri: contact.avatarUri,
          tint: contact.tint,
          route: "/chat/[id]",
          durationMs: INCOMING_MESSAGE_BANNER_DURATION_MS,
          dedupeKey: `message:${event.scope}:${target.id}:${message.id}`,
        });
        continue;
      }
      const group = groups.find((item) => item.id === target.id && item.members.some((member) => member.uid === firebaseUid));
      const senderBlocked = isBlockedGroupInboxSender(message, group?.members || [], blockedAccounts.map((account) => account.uniqueId));
      if (!group || senderBlocked || isChatMuted(mutedContactsUntil, group.id)) continue;
      readyBanners.push({
        contactId: group.id,
        messageId: message.id,
        name: group.name,
        senderName: groupMessageBannerSender(group, message),
        text: groupMessageBannerText(message),
        avatarUri: group.avatarUri,
        tint: "#5B6EE1",
        kind: "group",
        route: "/chat/[id]",
        durationMs: INCOMING_MESSAGE_BANNER_DURATION_MS,
        dedupeKey: `message:${event.scope}:${target.id}:${message.id}`,
      });
    }
    if (!completedKeys.size) return;
    for (const key of completedKeys) rememberInboxEventKey(seenInboxEventKeys.current, key);
    setPendingInboxEvents((current) => current.filter((item) => !completedKeys.has(cloudflareInboxEventKey(item.event))));
    if (readyBanners.length) queueBanners(readyBanners);
  }, [allowMessageAlerts, blockedAccounts, contacts, conversations, firebaseUid, groupConversations, groups, mutedContactsUntil, openConversationId, pendingInboxEvents, profile, queueBanners]);

  useEffect(() => {
    if (!profile) return;
    const currentIds = new Set(requests.map((request) => request.id));
    if (firstRequestSnapshot.current) {
      firstRequestSnapshot.current = false;
      previousRequestIds.current = currentIds;
      return;
    }
    const request = requests.find((item) => !previousRequestIds.current.has(item.id));
    previousRequestIds.current = currentIds;
    if (!request || appState.current !== "active") return;
    queueBanners([{ name: request.name, text: "Sent you a connection request", avatarUri: request.avatarUri, tint: request.tint, route: "/discover" }]);
  }, [profile, queueBanners, requests]);

  useEffect(() => {
    if (!profile || profile.role !== "student") {
      previousNoticeIds.current = new Set();
      firstNoticeSnapshot.current = true;
      return;
    }
    const currentIds = new Set(studentNotices.map((notice) => notice.id));
    if (firstNoticeSnapshot.current) {
      firstNoticeSnapshot.current = false;
      previousNoticeIds.current = currentIds;
      return;
    }
    const notice = profile?.role === "student" ? studentNotices.find((item) => !previousNoticeIds.current.has(item.id)) : undefined;
    previousNoticeIds.current = currentIds;
    if (!notice || appState.current !== "active") return;
    queueBanners([{ name: notice.tutorName || "Your tutor", text: `${notice.kind === "alert" ? "Alert" : "Note"}: ${notice.text}`, tint: palette.accent, route: "/" }]);
  }, [palette.accent, profile?.role, queueBanners, studentNotices]);

  useEffect(() => {
    if (!profile || profile.role !== "student") {
      previousUnlockProfile.current = "";
      previousUnlockStatuses.current = {};
      firstUnlockSnapshot.current = true;
      pendingUnlockBanner.current = undefined;
      return;
    }
    if (previousUnlockProfile.current !== profile.uniqueId) {
      previousUnlockProfile.current = profile.uniqueId;
      previousUnlockStatuses.current = {};
      firstUnlockSnapshot.current = true;
      pendingUnlockBanner.current = undefined;
    }
    const currentStatuses = Object.fromEntries(gameUnlockRequests.map((request) => [request.id, request.status]));
    if (firstUnlockSnapshot.current) {
      firstUnlockSnapshot.current = false;
      previousUnlockStatuses.current = currentStatuses;
      return;
    }
    const newlyApproved = newlyApprovedGameUnlocks(gameUnlockRequests, previousUnlockStatuses.current);
    previousUnlockStatuses.current = currentStatuses;
    const request = newlyApproved.at(-1);
    if (!request) return;
    const nextBanner: Banner = { name: "Game unlock approved", text: gameUnlockApprovalMessage(request.targetGame), tint: palette.accent, route: "/game" };
    if (appState.current === "active") queueBanners([nextBanner]);
    else pendingUnlockBanner.current = nextBanner;
  }, [gameUnlockRequests, palette.accent, profile?.role, profile?.uniqueId, queueBanners]);

  useEffect(() => {
    if (!banner) return;
    const timeout = setTimeout(dismissBanner, banner.durationMs ?? DEFAULT_BANNER_DURATION_MS);
    return () => clearTimeout(timeout);
  }, [banner, dismissBanner]);

  useEffect(() => {
    if (!banner || banner.route !== "/chat/[id]") return;
    const contact = contacts.find((item) => item.id === banner.contactId);
    if (!allowMessageAlerts || (contact && (isChatMuted(mutedContactsUntil, contact.uniqueId) || blockedAccounts.some((account) => account.uniqueId === contact.uniqueId))) || (banner.contactId && isChatMuted(mutedContactsUntil, banner.contactId))) dismissBanner();
  }, [allowMessageAlerts, banner, blockedAccounts, contacts, dismissBanner, mutedContactsUntil]);

  useEffect(() => {
    if (banner?.contactId && banner.contactId === openConversationId) dismissBanner();
  }, [banner?.contactId, dismissBanner, openConversationId]);

  if (!banner) return null;
  return <View pointerEvents="box-none" style={styles.layer}><Pressable accessibilityRole="button" accessibilityLabel={`Open notification from ${banner.name}`} onPress={() => { dismissBanner(); if (banner.route === "/") router.push("/"); else if (banner.route === "/discover") router.push("/discover"); else if (banner.route === "/game") router.push("/game"); else if (banner.contactId) router.push({ pathname: "/chat/[id]", params: { id: banner.contactId, ...(banner.messageId ? { notificationMessageId: banner.messageId } : {}) } }); }} style={({ pressed }) => [styles.banner, { top: Platform.OS === "web" ? Math.max(72, insets.top + 16) : insets.top + 8, backgroundColor: palette.card, borderColor: palette.border, opacity: pressed ? .82 : 1 }]}>{banner.kind === "group" ? <View style={[styles.groupIcon, { backgroundColor: banner.tint }]}>{banner.avatarUri ? <Avatar name={banner.name} tint={banner.tint} uri={banner.avatarUri} size={38} /> : <AppIcon name="groups" color="#FFFFFF" size={21} />}</View> : <Avatar name={banner.name} tint={banner.tint} uri={banner.avatarUri} size={38} />}<View style={styles.copy}><Text numberOfLines={1} style={[styles.name, { color: palette.text }]}>{banner.name}</Text><Text numberOfLines={1} style={[styles.text, { color: palette.muted }]}>{banner.senderName ? <><Text style={styles.senderName}>{banner.senderName}</Text><Text> · </Text></> : null}{banner.text}</Text></View></Pressable></View>;
}

const styles = StyleSheet.create({ layer: { ...StyleSheet.absoluteFill, zIndex: 100, pointerEvents: "box-none" }, banner: { position: "absolute", left: 14, right: 14, minHeight: 62, borderWidth: 1, borderRadius: 19, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10, shadowColor: "#000", shadowOpacity: .2, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 }, groupIcon: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center", overflow: "hidden" }, copy: { flex: 1, gap: 3 }, name: { fontSize: 13, fontWeight: "900" }, senderName: { fontWeight: "900" }, text: { fontSize: 12, fontWeight: "600" } });
