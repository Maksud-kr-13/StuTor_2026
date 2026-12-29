import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { Image as ExpoImage } from "expo-image";
import Animated from "react-native-reanimated";

import { AppIcon, Avatar, Card, IconButton, PrimaryButton, StuTorScreen, useStuTorPalette } from "@/components/stutor-ui";
import { getResponsiveLayout } from "@/lib/responsive-layout";
import { selfChatId, useStuTor, type ChatMessage, type Contact } from "@/lib/stutor-state";
import { chatVisualTokens } from "@/lib/chat-visual-utils";
import { readableTextOn, screenAccent, screenForeground } from "@/lib/stutor-utils";
import { getStuTorFirebaseAuth } from "@/lib/firebase-client";
import { unreadCount } from "@/lib/unread-utils";
import { isMessagePinned } from "@/lib/message-pin-utils";
import { useCurrentTime } from "@/lib/use-current-time";
import { resolveChatAttachment } from "@/lib/chat-attachment-resolver";
import { inboxAttachmentPreview, isChatImageAttachment, isChatPdfAttachment, isChatVideoAttachment } from "@/lib/chat-attachment-display";
import { getMessageDisplayName } from "@/lib/profile-name";
import { CHAT_MUTE_OPTIONS, chatMuteExpiry, type ChatMuteMinutes } from "@/lib/chat-mute-utils";
import { buildConversationRowModels, buildGroupRowModels, filterInboxContacts, orderInboxChats, orderInboxGroups, pinnedInboxMessages, type InboxConversationRowModel, type InboxGroupRowModel, type InboxMessageSection } from "@/lib/inbox-performance-utils";
import { refreshCloudflareGroupMessages } from "@/lib/cloudflare-groups";
const SharedTransitionView = Animated.View as any;
const EMPTY_CHAT_MESSAGES: ChatMessage[] = [];

type NoticeKind = "note" | "alert";

export default function MessagesScreen() {
  const { profile, contacts, blockedAccounts, conversations, groups, groupConversations, cachedConversationIds, cachedGroupConversationIds, typingByContact, mutedContactsUntil, muteContactNotifications, unmuteContactNotifications, createGroup, sendStudentNotice, pinnedChatIds, hiddenChatIds, pinChat, removeChat, refreshConversation, markMessageNotificationsSeen } = useStuTor();
  const palette = useStuTorPalette();
  const currentTime = useCurrentTime();
  const { width, height } = useWindowDimensions();
  const layout = getResponsiveLayout(width, height, Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web");
  const navigationBottomPadding = layout.navigation === "rail" ? 24 : layout.navigation === "top" ? 24 : 16;
  const tabletInbox = layout.isTablet && width >= 760;
  const chatVisual = chatVisualTokens(palette);
  const screenText = screenForeground(palette);
  const screenAccentColor = screenAccent(palette);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noticeKind, setNoticeKind] = useState<NoticeKind>("note");
  const [studentId, setStudentId] = useState("");
  const [noticeText, setNoticeText] = useState("");
  const [chatOptionsContactId, setChatOptionsContactId] = useState<string>();
  const [pinnedViewerContactId, setPinnedViewerContactId] = useState<string>();
  const [messageSection, setMessageSection] = useState<InboxMessageSection>("all");
  const [selectedContactId, setSelectedContactId] = useState<string>();
  const [groupComposerOpen, setGroupComposerOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [selectedGroupMemberIds, setSelectedGroupMemberIds] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const refreshInFlightRef = useRef<Promise<void> | undefined>(undefined);
  const blockedUniqueIds = useMemo(() => blockedAccounts.map((account) => account.uniqueId), [blockedAccounts]);
  const connected = useMemo(() => {
    const blocked = new Set(blockedUniqueIds);
    return contacts.filter((contact) => contact.status === "connected" && !blocked.has(contact.uniqueId));
  }, [blockedUniqueIds, contacts]);
  const localUid = getStuTorFirebaseAuth()?.currentUser?.uid;
  const groupsOnly = messageSection === "groups";
  const sectionContacts = useMemo(() => groupsOnly ? [] : filterInboxContacts(contacts, blockedUniqueIds, conversations, cachedConversationIds, messageSection), [blockedUniqueIds, cachedConversationIds, contacts, conversations, groupsOnly, messageSection]);
  const visibleChats = useMemo(() => orderInboxChats(sectionContacts, hiddenChatIds, pinnedChatIds, conversations), [conversations, hiddenChatIds, pinnedChatIds, sectionContacts]);
  const conversationRows = useMemo(() => buildConversationRowModels(visibleChats, conversations, cachedConversationIds, pinnedChatIds, typingByContact, localUid), [cachedConversationIds, conversations, localUid, pinnedChatIds, typingByContact, visibleChats]);
  const students = useMemo(() => connected.filter((contact) => contact.role === "student"), [connected]);
  const selectedContact = useMemo(() => visibleChats.find((contact) => contact.id === selectedContactId) || visibleChats[0], [selectedContactId, visibleChats]);
  const isTutor = profile?.role === "tutor";
  const orderedGroups = useMemo(() => orderInboxGroups(groups, groupConversations), [groupConversations, groups]);
  const groupRows = useMemo(() => buildGroupRowModels(orderedGroups, groupConversations, cachedGroupConversationIds, typingByContact, localUid), [cachedGroupConversationIds, groupConversations, localUid, orderedGroups, typingByContact]);
  const refreshInbox = useCallback(async (showIndicator: boolean) => {
    if (showIndicator) setRefreshing(true);
    const current = refreshInFlightRef.current;
    if (current) {
      try { await current; } finally { if (showIndicator) setRefreshing(false); }
      return;
    }
    const tasks: Array<() => Promise<unknown>> = [
      ...connected.map((contact) => () => refreshConversation(contact.id)),
      ...groups.map((group) => () => refreshCloudflareGroupMessages(group.id)),
    ];
    const work = (async () => {
      for (let index = 0; index < tasks.length; index += 3) {
        await Promise.all(tasks.slice(index, index + 3).map(async (task) => { try { await task(); } catch { /* Cached rows remain visible; the provider retains the sync error. */ } }));
      }
    })();
    refreshInFlightRef.current = work;
    try { await work; }
    finally {
      if (refreshInFlightRef.current === work) refreshInFlightRef.current = undefined;
      if (showIndicator) setRefreshing(false);
    }
  }, [connected, groups, refreshConversation]);
  useFocusEffect(useCallback(() => {
    markMessageNotificationsSeen();
  }, [markMessageNotificationsSeen]));

  const openChat = useCallback((contactId: string) => {
    if (tabletInbox) setSelectedContactId(contactId);
    else router.push({ pathname: "/chat/[id]", params: { id: contactId } });
  }, [tabletInbox]);
  const openChatOptions = useCallback((contactId: string) => setChatOptionsContactId(contactId), []);
  const openGroupChat = useCallback((groupId: string) => router.push({ pathname: "/chat/[id]", params: { id: groupId } }), []);
  const openGroupInfo = useCallback((groupId: string) => router.push({ pathname: "/group/[id]", params: { id: groupId } }), []);
  const openSelectedChat = useCallback(() => { if (selectedContact) openChat(selectedContact.id); }, [openChat, selectedContact]);
  const selectedMessages = selectedContact ? conversations[selectedContact.id] || EMPTY_CHAT_MESSAGES : EMPTY_CHAT_MESSAGES;
  const selectedUnread = useMemo(() => unreadCount(selectedMessages, localUid), [localUid, selectedMessages]);

  const openGroupComposer = useCallback(() => { setGroupName(""); setSelectedGroupMemberIds([]); setGroupComposerOpen(true); }, []);
  const toggleGroupMember = useCallback((memberId: string) => setSelectedGroupMemberIds((current) => current.includes(memberId) ? current.filter((id) => id !== memberId) : current.length >= 9 ? current : [...current, memberId]), []);
  const submitGroup = async () => {
    if (!groupName.trim()) return Alert.alert("Name your group", "Add a short name so everyone knows what this study group is for.");
    if (!selectedGroupMemberIds.length) return Alert.alert("Choose members", "Select at least one connected tutor or student.");
    try {
      const group = await createGroup(groupName.trim(), selectedGroupMemberIds);
      setGroupComposerOpen(false);
      router.push({ pathname: "/chat/[id]", params: { id: group.id } });
    } catch (error) { Alert.alert("Group not created", error instanceof Error ? error.message : "Please try again when messaging is connected."); }
  };

  const openNotice = useCallback(() => { setStudentId(students[0]?.id || ""); setNoticeText(""); setNoticeKind("note"); setNoticeOpen(true); }, [students]);
  const submitNotice = async () => {
    if (!studentId || !noticeText.trim()) return Alert.alert("Choose a student", "Select a connected student and write the note or alert.");
    try { await sendStudentNotice(studentId, noticeKind, noticeText.trim()); setNoticeOpen(false); } catch (error) { Alert.alert("Not sent", error instanceof Error ? error.message : "Try again once Firestore is ready."); }
  };
  const chatOptionsContact = useMemo(() => visibleChats.find((contact) => contact.id === chatOptionsContactId), [chatOptionsContactId, visibleChats]);
  const togglePin = () => { if (!chatOptionsContact) return; pinChat(chatOptionsContact.id); setChatOptionsContactId(undefined); };
  const removeThisChat = () => { if (!chatOptionsContact) return; removeChat(chatOptionsContact.id); setChatOptionsContactId(undefined); };
  const muteThisChat = (minutes: ChatMuteMinutes) => { if (!chatOptionsContact) return; muteContactNotifications(chatOptionsContact.uniqueId, minutes); setChatOptionsContactId(undefined); };
  const unmuteThisChat = () => { if (!chatOptionsContact) return; unmuteContactNotifications(chatOptionsContact.uniqueId); setChatOptionsContactId(undefined); };
  const searchThisChat = () => { if (!chatOptionsContact) return; const chatId = chatOptionsContact.id; setChatOptionsContactId(undefined); router.push({ pathname: "/chat/[id]", params: { id: chatId, openSearch: "1" } }); };
  const pinnedViewerContact = useMemo(() => visibleChats.find((contact) => contact.id === pinnedViewerContactId), [pinnedViewerContactId, visibleChats]);
  const pinnedViewerMessages = useMemo(() => pinnedInboxMessages(pinnedViewerContact ? conversations[pinnedViewerContact.id] : undefined, currentTime), [conversations, currentTime, pinnedViewerContact]);

  return <StuTorScreen><ScrollView showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void refreshInbox(true); }} tintColor={palette.accent} />} contentContainerStyle={[styles.scroll, { paddingHorizontal: layout.pageGutter, paddingBottom: navigationBottomPadding }]}>
    <View style={[styles.header, { backgroundColor: chatVisual.inboxHero, borderColor: chatVisual.chromeBorder }]}><View><Text style={[styles.kicker, { color: screenAccentColor }]}>CONNECTED LEARNING</Text><Text style={[styles.title, { color: screenText }]}>Messages</Text><Text style={[styles.headerHint, { color: palette.muted }]}>Stay in sync with your study circle</Text></View><View style={styles.headerActions}>{profile ? <IconButton icon="bookmark" label="Open Saved Messages" onPress={() => openChat(selfChatId(profile.uniqueId))} filled={!isTutor} /> : null}<IconButton icon="group-add" label="Create study group" onPress={openGroupComposer} filled={!isTutor} /><IconButton icon="edit-square" label="New conversation" onPress={() => router.push("/discover")} filled={!isTutor} /></View></View>
    <Pressable accessibilityRole="button" accessibilityLabel="Talk to TIRA" onPress={() => router.push("/tira")} style={({ pressed }) => ({ opacity: pressed ? 0.78 : 1 })}><Card style={[styles.noticeAction, styles.tiraAction, { backgroundColor: palette.cardAlt, borderColor: palette.accent }]}><View style={[styles.noticeActionAvatar, styles.tiraActionAvatar, { borderColor: palette.accent, backgroundColor: palette.accentSoft }]}><ExpoImage source={require("@/assets/images/tira-avatar-transparent.png")} contentFit="contain" style={styles.noticeActionAvatarImage} /></View><View style={styles.noticeActionCopy}><Text style={[styles.noticeActionTitle, styles.tiraActionTitle, { color: palette.text }]}>Talk to TIRA</Text><Text style={[styles.noticeActionBody, styles.tiraActionBody, { color: palette.muted }]}>Your free study companion · 30 chats each day · 7-day chat history</Text></View><AppIcon name="arrow-forward" color={palette.accent} size={25} /></Card></Pressable>
    {isTutor ? <Pressable onPress={openNotice} style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}><Card style={[styles.noticeAction, { backgroundColor: palette.accentSoft, borderColor: palette.accentSoft }]}><View style={[styles.noticeActionIcon, { backgroundColor: palette.accent }]}><AppIcon name="sticky-note-2" color="#FFFFFF" size={19} /></View><View style={styles.noticeActionCopy}><Text style={[styles.noticeActionTitle, { color: palette.text }]}>Note or alert a student</Text><Text style={[styles.noticeActionBody, { color: palette.muted }]}>Send a targeted teacher note or time-sensitive alert to a connected learner.</Text></View><AppIcon name="arrow-forward" color={palette.accent} /></Card></Pressable> : connected.length === 0 ? <Card style={[styles.notice, { backgroundColor: palette.accentSoft, borderColor: palette.accentSoft }]}><AppIcon name="shield" color={palette.accent} size={21} /><Text style={[styles.noticeText, { color: palette.text }]}>Chat is available once a learning connection is approved.</Text></Card> : null}
    <View style={[styles.inboxWorkspace, tabletInbox && styles.inboxWorkspaceTablet]}><View style={styles.inboxListPane}>
    <View style={styles.sectionRow}><Text style={[styles.sectionTitle, { color: palette.text }]}>{groupsOnly ? "Study groups" : "Your conversations"}</Text><SectionCount count={groupsOnly ? orderedGroups.length : visibleChats.length} /></View>
    <View accessibilityRole="tablist" style={[styles.messageSections, { backgroundColor: chatVisual.threadSurface, borderColor: chatVisual.threadBorder }]}>
      {([[
        "all", "All", "people"
      ], [
        "peers", "Peers", "school"
      ], [
        "tutors", "Tutors", "workspace-premium"
      ], [
        "groups", "Groups", "groups"
      ]] as const).map(([value, label, icon]) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: messageSection === value }} onPress={() => setMessageSection(value)} style={({ pressed }) => [styles.messageSection, { backgroundColor: messageSection === value ? palette.accent : "transparent", opacity: pressed ? .76 : 1 }]}><AppIcon name={icon} size={16} color={messageSection === value ? readableTextOn(palette.accent, [palette.text, palette.card]) : palette.muted} /><Text numberOfLines={1} style={[styles.messageSectionText, { color: messageSection === value ? readableTextOn(palette.accent, [palette.text, palette.card]) : palette.muted }]}>{label}</Text></Pressable>)}
    </View>
    {!groupsOnly ? <ConversationList rows={conversationRows} selectedContactId={selectedContact?.id} tabletInbox={tabletInbox} onOpen={openChat} onLongPress={openChatOptions} onOptions={openChatOptions} /> : null}
    {!groupsOnly && profile ? <SavedMessagesRow latest={conversations[selfChatId(profile.uniqueId)]?.at(-1)} onOpen={() => openChat(selfChatId(profile.uniqueId))} /> : null}
    {orderedGroups.length ? <>{!groupsOnly ? <View style={[styles.sectionRow, styles.groupSectionRow, { borderTopColor: palette.border }]}><Text style={[styles.sectionTitle, { color: palette.text }]}>Study groups</Text><SectionCount count={orderedGroups.length} /></View> : null}<GroupConversationList rows={groupRows} onOpen={openGroupChat} onInfo={openGroupInfo} /></> : <Card style={[styles.notice, { backgroundColor: palette.accentSoft, borderColor: palette.accentSoft }]}><AppIcon name="groups" color={palette.accent} size={21} /><Text style={[styles.noticeText, { color: palette.text }]}>{groupsOnly ? "No study groups yet. Create one to start a focused group chat." : "Create a study group with up to 10 connected tutors or students for focused peer learning."}</Text></Card>}
    </View>{tabletInbox && !groupsOnly ? <ConversationDetailPreview contact={selectedContact} messages={selectedMessages} unread={selectedUnread} onOpen={openSelectedChat} /> : null}</View>
  </ScrollView><StudentNoticeModal visible={noticeOpen} kind={noticeKind} setKind={setNoticeKind} students={students} studentId={studentId} setStudentId={setStudentId} text={noticeText} setText={setNoticeText} onClose={() => setNoticeOpen(false)} onSend={submitNotice} /><GroupComposerModal visible={groupComposerOpen} name={groupName} setName={setGroupName} contacts={connected} selectedIds={selectedGroupMemberIds} onToggle={toggleGroupMember} onClose={() => setGroupComposerOpen(false)} onCreate={submitGroup} /><ChatOptionsSheet contact={chatOptionsContact} pinned={Boolean(chatOptionsContact && pinnedChatIds.includes(chatOptionsContact.id))} pinnedMessageCount={chatOptionsContact ? (conversations[chatOptionsContact.id] || []).filter((message) => isMessagePinned(message.pinnedUntil, currentTime)).length : 0} onClose={() => setChatOptionsContactId(undefined)} onSearch={searchThisChat} onTogglePin={togglePin} mutedUntil={chatOptionsContact ? chatMuteExpiry(mutedContactsUntil, chatOptionsContact.uniqueId) : undefined} onMuteFor={muteThisChat} onUnmute={unmuteThisChat} onViewPinned={() => { if (chatOptionsContact) setPinnedViewerContactId(chatOptionsContact.id); setChatOptionsContactId(undefined); }} onRemove={removeThisChat} /><PinnedMessagesSheet contact={pinnedViewerContact} messages={pinnedViewerMessages} onClose={() => setPinnedViewerContactId(undefined)} onOpenChat={() => { if (pinnedViewerContact) router.push({ pathname: "/chat/[id]", params: { id: pinnedViewerContact.id } }); setPinnedViewerContactId(undefined); }} /></StuTorScreen>;
}

function SectionCount({ count }: { count: number }) {
  const palette = useStuTorPalette();
  return <View style={[styles.sectionCountPill, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><Text style={[styles.sectionCount, { color: palette.muted }]}>{count} active</Text></View>;
}

const ConversationDetailPreview = memo(function ConversationDetailPreview({ contact, messages, unread, onOpen }: { contact?: Contact; messages: ChatMessage[]; unread: number; onOpen: () => void }) {
  const palette = useStuTorPalette();
  const chatVisual = chatVisualTokens(palette);
  const displayName = getMessageDisplayName(contact);
  if (!contact) return <Card style={[styles.detailPanel, { backgroundColor: chatVisual.threadSurface, borderColor: chatVisual.threadBorder }]}><View style={[styles.detailEmptyIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="chat" color={palette.accent} size={25} /></View><Text style={[styles.detailEmptyTitle, { color: palette.text }]}>Your conversation space</Text><Text style={[styles.detailEmptyBody, { color: palette.muted }]}>Approved connections and study groups will appear here. Choose a conversation to preview it.</Text></Card>;
  const recentMessages = messages.slice(-4);
  return <Card style={[styles.detailPanel, { backgroundColor: chatVisual.threadSurface, borderColor: chatVisual.threadBorder }]}>
    <View style={styles.detailHeader}><Avatar name={displayName} tint={contact.tint} uri={contact.avatarUri} stockAvatarId={contact.stockAvatarId} isOnline={contact.isOnline} size={58} /><View style={styles.detailIdentity}><Text numberOfLines={1} style={[styles.detailName, { color: palette.text }]}>{displayName}</Text><Text style={[styles.detailMeta, { color: palette.muted }]}>{contact.role === "tutor" ? "Tutor" : "Study partner"} · {contact.institution}</Text><View style={styles.detailStatus}><Text style={[styles.detailMeta, { color: contact.status === "connected" ? palette.success : palette.accent }]}>{unread ? `${unread} unread` : contact.status === "connected" ? "Connected" : "Reconnect required"}</Text></View></View><IconButton icon="arrow-forward" label={`Open conversation with ${displayName}`} onPress={onOpen} filled /></View>
    <View style={[styles.detailDivider, { backgroundColor: palette.border }]} />
    <View style={styles.detailMessages}>{recentMessages.length ? recentMessages.map((message) => <View key={message.id} style={[styles.detailBubble, { alignSelf: message.mine ? "flex-end" : "flex-start", backgroundColor: message.mine ? palette.accent : palette.cardAlt, borderColor: message.mine ? palette.accent : palette.border }]}><Text style={[styles.detailBubbleText, { color: message.mine ? readableTextOn(palette.accent, [palette.text, palette.card]) : palette.text }]}>{message.text.trim() || (message.attachment ? `Sent a ${message.attachment.kind} attachment` : "Message")}</Text><Text style={[styles.detailTime, { color: message.mine ? readableTextOn(palette.accent, [palette.text, palette.card]) : palette.muted }]}>{formatRelativeChatDate(message.sentAt)}</Text></View>) : <View style={styles.detailEmptyThread}><AppIcon name="waving-hand" color={palette.accent} size={23} /><Text style={[styles.detailMeta, { color: palette.muted }]}>Say hello to start your conversation.</Text></View>}</View>
    <Pressable accessibilityRole="button" accessibilityLabel={`Open conversation with ${displayName}`} onPress={onOpen} style={({ pressed }) => [styles.detailOpenButton, { backgroundColor: palette.accent, opacity: pressed ? .78 : 1 }]}><AppIcon name="chat" color={readableTextOn(palette.accent, [palette.text, palette.card])} size={18} /><Text style={[styles.detailOpenText, { color: readableTextOn(palette.accent, [palette.text, palette.card]) }]}>Open conversation</Text><AppIcon name="arrow-forward" color={readableTextOn(palette.accent, [palette.text, palette.card])} size={18} /></Pressable>
  </Card>;
});

function formatRelativeChatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const messageDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.max(0, Math.floor((today - messageDay) / 86_400_000));
  if (days === 0) return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days <= 6) return `${days} days`;
  const weeks = Math.floor(days / 7);
  return `${weeks} ${weeks === 1 ? "week" : "weeks"}`;
}


function conversationPreview(latest: ChatMessage | undefined, unread: number): string {
  if (unread > 1) return `${unread} new messages`;
  if (unread === 1) return "1 new message";
  if (latest?.attachment) return inboxAttachmentPreview(latest.attachment);
  return latest?.text?.trim() || "Start a thoughtful conversation.";
}

const ConversationRow = memo(function ConversationRow({ contact, latest, cached, seen, unread, typing, pinned, index, selected = false, onOpen, onLongPress, onOptions }: InboxConversationRowModel & { selected?: boolean; onOpen: (contactId: string) => void; onLongPress: (contactId: string) => void; onOptions: (contactId: string) => void }) {
  const palette = useStuTorPalette();
  const chatVisual = chatVisualTokens(palette);
  const displayName = getMessageDisplayName(contact);
  const preview = typing ? "typing…" : conversationPreview(latest, unread);
  return <Card index={index} style={[styles.thread, { backgroundColor: selected ? chatVisual.inboxHero : chatVisual.threadSurface, borderColor: selected ? palette.accent : chatVisual.threadBorder }]}>
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={typing ? `Open conversation with ${displayName}; ${displayName} is typing` : `Open conversation with ${displayName}`} onPress={() => onOpen(contact.id)} onLongPress={() => onLongPress(contact.id)} delayLongPress={380} style={({ pressed }) => [styles.threadOpenArea, { opacity: pressed ? .72 : 1 }]}>
      <Avatar name={displayName} tint={contact.tint} uri={contact.avatarUri} stockAvatarId={contact.stockAvatarId} isOnline={contact.isOnline} size={46} />
      <View style={styles.threadCopy}>
        <View style={styles.threadTop}>
          <View style={styles.threadNameRow}><Text numberOfLines={1} style={[styles.threadName, { color: palette.text }]}>{displayName}</Text>{unread ? <View style={[styles.unreadBadge, { backgroundColor: palette.accent }]}><Text style={styles.unreadBadgeText}>{unread > 99 ? "99+" : unread}</Text></View> : null}</View>
          <View style={styles.threadStatus}>{pinned ? <Text style={[styles.pinnedText, { color: palette.accent }]}>Pinned</Text> : null}<Text style={[styles.time, { color: palette.muted }]}>{latest?.sentAt ? formatRelativeChatDate(latest.sentAt) : cached ? "No messages" : "Not cached"}</Text></View>
        </View>
        <View style={styles.threadPreviewRow}>{!typing && latest?.attachment && !isChatImageAttachment(latest.attachment) ? <View style={[styles.threadPreviewIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name={isChatVideoAttachment(latest.attachment) ? "movie" : latest.attachment.kind === "voice" ? "mic" : isChatPdfAttachment(latest.attachment) ? "picture-as-pdf" : "attach-file"} color={palette.accent} size={15} /></View> : null}<Text numberOfLines={1} accessibilityLabel={typing ? `${displayName} is typing` : preview} style={[styles.threadText, { color: typing ? palette.accent : palette.muted }]}>{typing ? "typing…" : latest ? preview : cached ? "No cached messages" : "History not loaded on this device"}</Text>{seen ? <View accessibilityLabel="Seen" style={{ flexDirection: "row", alignItems: "center", gap: 3, marginLeft: 7 }}><AppIcon name="done-all" color={palette.accent} size={13} /><Text style={{ color: palette.accent, fontSize: 9, fontWeight: "900" }}>Seen</Text></View> : null}</View>
        {contact.status !== "connected" ? <Text style={[styles.reconnectHint, { color: palette.accent }]}>Previous chat · reconnect to message</Text> : null}
      </View>
      {!typing && latest?.attachment && isChatImageAttachment(latest.attachment) ? <InboxImageThumbnail attachment={latest.attachment} /> : null}
    </Pressable>
    <IconButton icon="more-horiz" label={`More actions for ${displayName}`} onPress={() => onOptions(contact.id)} />
  </Card>;
});

const ConversationList = memo(function ConversationList({ rows, selectedContactId, tabletInbox, onOpen, onLongPress, onOptions }: { rows: InboxConversationRowModel[]; selectedContactId?: string; tabletInbox: boolean; onOpen: (contactId: string) => void; onLongPress: (contactId: string) => void; onOptions: (contactId: string) => void }) {
  return <View style={styles.list}>{rows.map((row) => <ConversationRow key={row.contact.id} {...row} selected={tabletInbox && selectedContactId === row.contact.id} onOpen={onOpen} onLongPress={onLongPress} onOptions={onOptions} />)}</View>;
});

const SavedMessagesRow = memo(function SavedMessagesRow({ latest, onOpen }: { latest?: ChatMessage; onOpen: () => void }) {
  const palette = useStuTorPalette();
  const chatVisual = chatVisualTokens(palette);
  const preview = latest?.attachment ? `Saved a ${latest.attachment.kind} attachment` : latest?.text?.trim() || "Send yourself notes, links, files, and reminders";
  return <Card style={[styles.thread, { backgroundColor: chatVisual.threadSurface, borderColor: chatVisual.threadBorder }]}>
    <Pressable accessibilityRole="button" accessibilityLabel="Open Saved Messages" onPress={onOpen} style={({ pressed }) => [styles.threadOpenArea, { opacity: pressed ? .72 : 1 }]}>
      <View style={[styles.savedMessagesAvatar, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}><AppIcon name="bookmark" color={palette.accent} size={22} /></View>
      <View style={styles.threadCopy}><View style={styles.threadTop}><Text numberOfLines={1} style={[styles.threadName, { color: palette.text }]}>Saved Messages</Text><Text style={[styles.time, { color: palette.muted }]}>{latest?.sentAt ? formatRelativeChatDate(latest.sentAt) : "Private"}</Text></View><Text numberOfLines={1} style={[styles.threadText, { color: palette.muted }]}>{preview}</Text></View>
    </Pressable>
  </Card>;
});

const GroupConversationList = memo(function GroupConversationList({ rows, onOpen, onInfo }: { rows: InboxGroupRowModel[]; onOpen: (groupId: string) => void; onInfo: (groupId: string) => void }) {
  return <View style={styles.list}>{rows.map((row) => <GroupConversationRow key={row.group.id} {...row} onOpen={onOpen} onInfo={onInfo} />)}</View>;
});

const GroupConversationRow = memo(function GroupConversationRow({ group, latest, cached, unread, typing, index, onOpen, onInfo }: InboxGroupRowModel & { onOpen: (groupId: string) => void; onInfo: (groupId: string) => void }) {
  const palette = useStuTorPalette();
  const chatVisual = chatVisualTokens(palette);
  const latestPreview = latest?.text || (latest?.attachment ? inboxAttachmentPreview(latest.attachment) : cached ? "No messages" : "History not loaded on this device");
  const preview = latest && !latest.mine ? `${latest.sender || "Someone"}: ${latestPreview}` : latestPreview;
  return <Pressable onPress={() => onOpen(group.id)} style={({ pressed }) => ({ opacity: pressed ? .72 : 1 })}>
    <Card index={index} style={[styles.thread, { backgroundColor: chatVisual.threadSurface, borderColor: chatVisual.threadBorder }]}>
      <SharedTransitionView sharedTransitionTag={`group-avatar-${group.id}`} style={groupStyles.groupAvatar}>{group.avatarUri ? <Image source={{ uri: group.avatarUri }} style={groupStyles.groupAvatarImage} /> : <View style={[groupStyles.groupAvatar, { backgroundColor: palette.accent }]}><AppIcon name="groups" color="#FFFFFF" size={25} /></View>}</SharedTransitionView>
      <View style={styles.threadCopy}><View style={styles.threadTop}><View style={styles.threadNameRow}><Text style={[styles.threadName, { color: palette.text }]}>{group.name}</Text>{unread ? <View style={[styles.unreadBadge, { backgroundColor: palette.accent }]}><Text style={styles.unreadBadgeText}>{unread > 99 ? "99+" : unread}</Text></View> : null}</View><Text style={[styles.time, { color: palette.muted }]}>{latest?.sentAt ? formatRelativeChatDate(latest.sentAt) : cached ? "No messages" : "Not cached"}</Text></View><Text numberOfLines={1} accessibilityLabel={typing ? "Someone in this group is typing" : undefined} style={[styles.threadText, { color: typing ? palette.accent : palette.muted }]}>{typing ? "typing…" : preview}</Text><View style={styles.groupMetaRow}><Text style={[styles.groupMeta, { color: palette.muted }]}>{group.members.length} members</Text><Text style={[styles.groupMetaDot, { color: palette.border }]}>·</Text><Text style={[styles.groupMeta, { color: unread ? palette.accent : palette.muted }]}>{unread ? `${unread} new` : "All caught up"}</Text></View></View>
      <GroupInfoButton groupName={group.name} onPress={() => onInfo(group.id)} /><AppIcon name="chevron-right" color={palette.muted} />
    </Card>
  </Pressable>;
});

function GroupInfoButton({ groupName, onPress }: { groupName: string; onPress: () => void }) {
  const palette = useStuTorPalette();
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Open details for ${groupName}`} style={({ pressed }) => [styles.groupInfoButton, { backgroundColor: palette.cardAlt, borderColor: palette.border, opacity: pressed ? .72 : 1, transform: [{ scale: pressed ? .94 : 1 }] }]}><View style={[styles.groupInfoIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="info" color={palette.accent} size={17} /></View></Pressable>;
}

function InboxImageThumbnail({ attachment }: { attachment: NonNullable<ChatMessage["attachment"]> }) {
  const attachmentKey = `${attachment.storagePath || ""}:${attachment.uri || ""}`;
  const [resolved, setResolved] = useState<{ key: string; value: typeof attachment }>();
  const [failedAttachmentKey, setFailedAttachmentKey] = useState<string>();
  const failed = failedAttachmentKey === attachmentKey;
  useEffect(() => {
    if (attachment.uri || !attachment.storagePath) return undefined;
    let active = true;
    void resolveChatAttachment(attachment)
      .then((next) => { if (active) setResolved({ key: attachmentKey, value: next }); })
      .catch(() => { if (active) setFailedAttachmentKey(attachmentKey); });
    return () => { active = false; };
  }, [attachmentKey]);
  const currentAttachment = resolved?.key === attachmentKey ? resolved.value : attachment;
  return <View style={styles.threadImageThumb}>{currentAttachment.uri && !failed ? <ExpoImage source={{ uri: currentAttachment.uri }} contentFit="cover" transition={180} cachePolicy="disk" style={styles.threadImage} onError={() => setFailedAttachmentKey(attachmentKey)} /> : <View style={styles.threadImageFallback}><AppIcon name={failed ? "broken-image" : "image"} color="#FFFFFF" size={21} /></View>}<View style={styles.threadImageBadge}><AppIcon name="zoom-in" color="#FFFFFF" size={12} /></View></View>;
}

const GroupMemberPicker = memo(function GroupMemberPicker({ contacts, selectedIds, onToggle }: { contacts: ReturnType<typeof useStuTor>["contacts"]; selectedIds: string[]; onToggle: (id: string) => void }) {
  const palette = useStuTorPalette();
  return <>{contacts.map((contact) => {
    const selected = selectedIds.includes(contact.id);
    return <Pressable key={contact.id} onPress={() => onToggle(contact.id)} style={({ pressed }) => [styles.studentOption, { borderColor: selected ? palette.accent : palette.border, backgroundColor: selected ? palette.accentSoft : palette.cardAlt, opacity: pressed ? .72 : 1 }]}><Avatar name={getMessageDisplayName(contact)} tint={contact.tint} uri={contact.avatarUri} stockAvatarId={contact.stockAvatarId} isOnline={contact.isOnline} size={32} /><View style={groupStyles.groupMemberCopy}><Text style={[styles.studentName, { color: palette.text }]}>{getMessageDisplayName(contact)}</Text><Text style={[styles.modalHint, { color: palette.muted }]}>{contact.role === "tutor" ? "Tutor" : "Student peer"}</Text></View>{selected ? <AppIcon name="check-circle" color={palette.accent} size={19} /> : <AppIcon name="radio-button-unchecked" color={palette.muted} size={19} />}</Pressable>;
  })}</>;
});

const StudentPicker = memo(function StudentPicker({ students, studentId, onSelect }: { students: ReturnType<typeof useStuTor>["contacts"]; studentId: string; onSelect: (id: string) => void }) {
  const palette = useStuTorPalette();
  return <>{students.map((student) => <Pressable key={student.id} onPress={() => onSelect(student.id)} style={[styles.studentOption, { borderColor: studentId === student.id ? palette.accent : palette.border, backgroundColor: studentId === student.id ? palette.accentSoft : palette.cardAlt }]}><Avatar name={student.name} tint={student.tint} uri={student.avatarUri} stockAvatarId={student.stockAvatarId} isOnline={student.isOnline} size={28} /><Text style={[styles.studentName, { color: palette.text }]}>{student.name}</Text>{studentId === student.id ? <AppIcon name="check-circle" color={palette.accent} size={18} /> : null}</Pressable>)}</>;
});

function GroupComposerModal({ visible, name, setName, contacts, selectedIds, onToggle, onClose, onCreate }: { visible: boolean; name: string; setName: (value: string) => void; contacts: ReturnType<typeof useStuTor>["contacts"]; selectedIds: string[]; onToggle: (id: string) => void; onClose: () => void; onCreate: () => void }) {
  const palette = useStuTorPalette();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.modalKeyboardAvoiding}>
        <SafeAreaView style={styles.modalBackdrop}>
          <ScrollView style={styles.modalKeyboardScroll} contentContainerStyle={styles.modalKeyboardContent} keyboardShouldPersistTaps="handled">
            <View style={[styles.modal, { backgroundColor: palette.card }]}>
              <View style={styles.modalHead}>
                <View><Text style={[styles.modalTitle, { color: palette.text }]}>Create study group</Text><Text style={[styles.modalHint, { color: palette.muted }]}>Invite tutors and peers · you + up to 9 members</Text></View>
                <IconButton icon="close" label="Close group creator" onPress={onClose} />
              </View>
              <TextInput value={name} onChangeText={setName} placeholder="e.g. Algebra peer circle" placeholderTextColor={palette.muted} style={[styles.noticeInput, groupStyles.groupNameInput, { minHeight: 50, textAlignVertical: "center", backgroundColor: palette.cardAlt, borderColor: palette.border, color: palette.text }]} />
              <Text style={[styles.chooseLabel, { color: palette.muted }]}>CONNECTED PEOPLE · {selectedIds.length + 1}/10 MEMBERS</Text>
              <ScrollView style={groupStyles.groupMemberList} contentContainerStyle={groupStyles.groupMemberListContent} nestedScrollEnabled keyboardShouldPersistTaps="handled"><GroupMemberPicker contacts={contacts} selectedIds={selectedIds} onToggle={onToggle} /></ScrollView>
              <PrimaryButton label="Create group" onPress={onCreate} icon="groups" disabled={!contacts.length || selectedIds.length === 0} />
            </View>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function StudentNoticeModal({ visible, kind, setKind, students, studentId, setStudentId, text, setText, onClose, onSend }: { visible: boolean; kind: NoticeKind; setKind: (kind: NoticeKind) => void; students: ReturnType<typeof useStuTor>["contacts"]; studentId: string; setStudentId: (id: string) => void; text: string; setText: (text: string) => void; onClose: () => void; onSend: () => void }) {
  const palette = useStuTorPalette();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.modalKeyboardAvoiding}>
        <SafeAreaView style={styles.modalBackdrop}>
          <ScrollView style={styles.modalKeyboardScroll} contentContainerStyle={styles.modalKeyboardContent} keyboardShouldPersistTaps="handled">
            <View style={[styles.modal, { backgroundColor: palette.card }]}>
              <View style={styles.modalHead}><View><Text style={[styles.modalTitle, { color: palette.text }]}>Send to a student</Text><Text style={[styles.modalHint, { color: palette.muted }]}>The student sees this at the top of Home.</Text></View><IconButton icon="close" label="Close" onPress={onClose} /></View>
              <View style={styles.kindRow}>{(["note", "alert"] as NoticeKind[]).map((option) => <Pressable key={option} onPress={() => setKind(option)} style={[styles.kindButton, { borderColor: kind === option ? palette.accent : palette.border, backgroundColor: kind === option ? palette.accentSoft : palette.cardAlt }]}><AppIcon name={option === "alert" ? "notifications-active" : "sticky-note-2"} color={kind === option ? palette.accent : palette.muted} size={17} /><Text style={[styles.kindText, { color: kind === option ? palette.accent : palette.text }]}>{option === "alert" ? "Alert" : "Note"}</Text></Pressable>)}</View>
              <Text style={[styles.chooseLabel, { color: palette.muted }]}>CHOOSE CONNECTED STUDENT</Text>
              <View style={styles.studentPicker}><StudentPicker students={students} studentId={studentId} onSelect={setStudentId} /></View>
              <TextInput value={text} onChangeText={setText} multiline placeholder={kind === "alert" ? "Write the alert for this student" : "Write a personal study note"} placeholderTextColor={palette.muted} style={[styles.noticeInput, { backgroundColor: palette.cardAlt, borderColor: palette.border, color: palette.text }]} />
              <PrimaryButton label={kind === "alert" ? "Send alert" : "Send note"} onPress={onSend} icon={kind === "alert" ? "notifications-active" : "send"} disabled={!students.length} />
            </View>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function ChatOptionsSheet({ contact, pinned, pinnedMessageCount, mutedUntil, onClose, onSearch, onTogglePin, onViewPinned, onRemove, onMuteFor, onUnmute }: { contact?: ReturnType<typeof useStuTor>["contacts"][number]; pinned: boolean; pinnedMessageCount: number; mutedUntil?: number; onClose: () => void; onSearch: () => void; onTogglePin: () => void; onViewPinned: () => void; onRemove: () => void; onMuteFor: (minutes: ChatMuteMinutes) => void; onUnmute: () => void }) {
  const palette = useStuTorPalette();
  if (!contact) return null;
  const displayName = getMessageDisplayName(contact);
  const muteLabel = (minutes: ChatMuteMinutes) => minutes === 60 ? "1 hour" : `${minutes} minutes`;
  const mutedUntilLabel = mutedUntil ? new Date(mutedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.modalBackdrop}>
        <Pressable style={styles.optionsBackdrop} onPress={onClose} accessibilityLabel="Close chat options" />
        <View style={[styles.chatOptionsSheet, { backgroundColor: palette.card }]}>
          <View style={styles.modalHead}>
            <View>
              <Text style={[styles.modalTitle, { color: palette.text }]}>{displayName}</Text>
              <Text style={[styles.modalHint, { color: palette.muted }]}>Manage this chat only on your device.</Text>
            </View>
            <IconButton icon="close" label="Close chat options" onPress={onClose} />
          </View>
          <Pressable onPress={onSearch} style={({ pressed }) => [styles.chatOption, { backgroundColor: palette.cardAlt, borderColor: palette.border, opacity: pressed ? .72 : 1 }]}>
            <AppIcon name="search" color={palette.accent} size={21} />
            <View style={styles.chatOptionCopy}><Text style={[styles.chatOptionTitle, { color: palette.text }]}>Search message text</Text><Text style={[styles.chatOptionHint, { color: palette.muted }]}>Find words in messages only; attachments and file names are excluded.</Text></View>
          </Pressable>
          <Pressable onPress={onTogglePin} style={({ pressed }) => [styles.chatOption, { backgroundColor: palette.cardAlt, borderColor: palette.border, opacity: pressed ? .72 : 1 }]}>
            <AppIcon name="push-pin" color={palette.accent} size={21} />
            <View style={styles.chatOptionCopy}><Text style={[styles.chatOptionTitle, { color: palette.text }]}>{pinned ? "Unpin chat" : "Pin chat"}</Text><Text style={[styles.chatOptionHint, { color: palette.muted }]}>{pinned ? "Return it to the normal inbox order." : "Keep it at the top of your inbox."}</Text></View>
          </Pressable>
          <Pressable disabled={!pinnedMessageCount} onPress={onViewPinned} style={({ pressed }) => [styles.chatOption, { backgroundColor: palette.cardAlt, borderColor: palette.border, opacity: pinnedMessageCount ? (pressed ? .72 : 1) : .45 }]}>
            <AppIcon name="push-pin" color={palette.accent} size={21} />
            <View style={styles.chatOptionCopy}><Text style={[styles.chatOptionTitle, { color: palette.text }]}>Pinned messages</Text><Text style={[styles.chatOptionHint, { color: palette.muted }]}>{pinnedMessageCount ? `${pinnedMessageCount} pinned message${pinnedMessageCount === 1 ? "" : "s"} · View in chat` : "No pinned messages in this chat"}</Text></View>
          </Pressable>
          <View style={{ gap: 8, marginTop: 2, padding: 13, borderWidth: 1, borderRadius: 17, borderColor: palette.border, backgroundColor: palette.cardAlt }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}><AppIcon name="notifications-off" color={palette.accent} size={18} /><Text style={[styles.chatOptionTitle, { color: palette.text }]}>Chat notifications</Text></View>
            <Text style={[styles.chatOptionHint, { color: palette.muted }]}>Mute in-app banners and sound on this device. Messages and unread counts stay unchanged.</Text>
            {mutedUntil ? <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}><Text style={[styles.chatOptionHint, { color: palette.accent }]}>Muted until {mutedUntilLabel}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Unmute ${displayName}`} onPress={onUnmute} style={({ pressed }) => ({ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: palette.accent, opacity: pressed ? .75 : 1 })}><Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "900" }}>Unmute</Text></Pressable></View> : null}
            <Text style={[styles.chatOptionHint, { color: palette.muted, marginTop: 2 }]}>Mute for</Text>
            <View style={{ flexDirection: "row", gap: 7 }}>
              {CHAT_MUTE_OPTIONS.map((minutes) => <Pressable key={minutes} accessibilityRole="button" accessibilityLabel={`Mute ${displayName} for ${muteLabel(minutes)}`} onPress={() => onMuteFor(minutes)} style={({ pressed }) => ({ flex: 1, minHeight: 38, paddingHorizontal: 5, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: palette.card, borderWidth: 1, borderColor: palette.border, opacity: pressed ? .72 : 1 })}><Text style={{ color: palette.text, fontSize: 11, fontWeight: "900" }}>{muteLabel(minutes)}</Text></Pressable>)}
            </View>
          </View>
          <Pressable onPress={onRemove} style={({ pressed }) => [styles.chatOption, { backgroundColor: palette.cardAlt, borderColor: palette.border, opacity: pressed ? .72 : 1 }]}>
            <AppIcon name="delete-outline" color={palette.error} size={21} />
            <View style={styles.chatOptionCopy}><Text style={[styles.chatOptionTitle, { color: palette.text }]}>Delete chat for me</Text><Text style={[styles.chatOptionHint, { color: palette.muted }]}>Removes this conversation from your inbox only. The other person keeps their copy.</Text></View>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function PinnedMessagesSheet({ contact, messages, onClose, onOpenChat }: { contact?: ReturnType<typeof useStuTor>["contacts"][number]; messages: ReturnType<typeof useStuTor>["conversations"][string]; onClose: () => void; onOpenChat: () => void }) {
  const palette = useStuTorPalette();
  if (!contact) return null;
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}><SafeAreaView style={styles.modalBackdrop}><View style={[styles.chatOptionsSheet, { backgroundColor: palette.card }]}><View style={styles.modalHead}><View><Text style={[styles.modalTitle, { color: palette.text }]}>Pinned messages</Text><Text style={[styles.modalHint, { color: palette.muted }]}>{getMessageDisplayName(contact)}</Text></View><IconButton icon="close" label="Close pinned messages" onPress={onClose} /></View><ScrollView style={{ maxHeight: 320 }}>{messages.map((message) => <View key={message.id} style={[styles.chatOption, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><AppIcon name="push-pin" color={palette.accent} size={18} /><Text numberOfLines={3} style={[styles.chatOptionHint, { color: palette.text }]}>{message.text || message.attachment?.name || "Pinned attachment"}</Text></View>)}</ScrollView><PrimaryButton label="Open conversation" onPress={onOpenChat} icon="chat" /></View></SafeAreaView></Modal>;
}

const styles = StyleSheet.create({
  modalKeyboardAvoiding: { flex: 1 },
  modalKeyboardScroll: { flex: 1 },
  modalKeyboardContent: { flexGrow: 1, justifyContent: "flex-end", paddingTop: 24 },
  scroll: { width: "100%", maxWidth: 1220, alignSelf: "center", padding: 14, paddingTop: 10, paddingBottom: 16, gap: 12 }, inboxWorkspace: { gap: 14 }, inboxWorkspaceTablet: { flexDirection: "row", alignItems: "flex-start" }, inboxListPane: { flex: 0.92, minWidth: 0, gap: 12 }, detailPanel: { flex: 1.08, minWidth: 0, minHeight: 470, padding: 18, borderWidth: 1, gap: 15 }, detailHeader: { flexDirection: "row", alignItems: "center", gap: 12 }, detailIdentity: { flex: 1, minWidth: 0, gap: 4 }, detailName: { fontSize: 17, fontWeight: "900" }, detailMeta: { fontSize: 11, lineHeight: 16, fontWeight: "700" }, detailStatus: { flexDirection: "row", alignItems: "center", gap: 6 }, detailDivider: { height: 1 }, detailMessages: { flex: 1, minHeight: 280, justifyContent: "flex-end", gap: 9, paddingVertical: 8 }, detailBubble: { maxWidth: "84%", borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9, gap: 4 }, detailBubbleText: { fontSize: 13, lineHeight: 19, fontWeight: "600" }, detailTime: { fontSize: 9, fontWeight: "700", alignSelf: "flex-end" }, detailEmptyThread: { flex: 1, minHeight: 200, alignItems: "center", justifyContent: "center", gap: 10 }, detailOpenButton: { minHeight: 48, borderRadius: 15, paddingHorizontal: 15, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }, detailOpenText: { flex: 1, fontSize: 13, fontWeight: "900" }, detailEmptyIcon: { width: 54, height: 54, borderRadius: 18, alignItems: "center", justifyContent: "center" }, detailEmptyTitle: { fontSize: 17, fontWeight: "900", textAlign: "center" }, detailEmptyBody: { maxWidth: 320, fontSize: 12, lineHeight: 18, fontWeight: "600", textAlign: "center" }, header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, padding: 14, borderRadius: 20, borderWidth: 1 }, headerActions: { flexDirection: "row", gap: 8 }, kicker: { fontSize: 10, letterSpacing: 1.1, fontWeight: "900" }, title: { fontSize: 26, lineHeight: 31, fontWeight: "900", letterSpacing: -0.8, marginTop: 2 }, headerHint: { fontSize: 11, fontWeight: "700", marginTop: 4 }, notice: { flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 14 }, noticeText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "700" }, noticeAction: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 }, tiraAction: { padding: 15, gap: 13 }, noticeActionIcon: { width: 39, height: 39, borderRadius: 14, alignItems: "center", justifyContent: "center" }, noticeActionAvatar: { width: 46, height: 46, borderRadius: 15, borderWidth: 2, overflow: "hidden" }, tiraActionAvatar: { width: 58, height: 58, borderRadius: 18 }, noticeActionAvatarImage: { width: "100%", height: "100%" }, noticeActionCopy: { flex: 1, gap: 3 }, noticeActionTitle: { fontSize: 13, fontWeight: "900" }, tiraActionTitle: { fontSize: 15 }, noticeActionBody: { fontSize: 11, lineHeight: 16, fontWeight: "600" }, tiraActionBody: { fontSize: 12, lineHeight: 17 }, sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, groupSectionRow: { marginTop: 4, paddingTop: 13, borderTopWidth: 1 }, sectionTitle: { fontSize: 17, fontWeight: "900", letterSpacing: -0.25 }, sectionCount: { fontSize: 10, fontWeight: "900" }, sectionCountPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 9, borderWidth: 1 }, messageSections: { flexDirection: "row", alignItems: "center", gap: 3, padding: 4, borderRadius: 15, borderWidth: 1 }, messageSection: { flex: 1, minHeight: 36, paddingHorizontal: 5, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 }, messageSectionText: { fontSize: 9, fontWeight: "900", textAlign: "center" }, list: { gap: 8 }, thread: { flexDirection: "row", alignItems: "center", gap: 9, padding: 10, borderWidth: 1 }, threadOpenArea: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 }, savedMessagesAvatar: { width: 46, height: 46, borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center" }, threadCopy: { flex: 1, gap: 3, minWidth: 0 }, threadPreviewRow: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }, threadPreviewIcon: { width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center" }, threadImageThumb: { width: 58, height: 58, borderRadius: 15, overflow: "hidden", position: "relative", backgroundColor: "#263453" }, threadImage: { width: "100%", height: "100%" }, threadImageFallback: { flex: 1, alignItems: "center", justifyContent: "center" }, threadImageBadge: { position: "absolute", right: 5, bottom: 5, width: 21, height: 21, borderRadius: 11, backgroundColor: "#101828AA", alignItems: "center", justifyContent: "center" }, threadTop: { flexDirection: "row", justifyContent: "space-between", gap: 8 }, threadNameRow: { flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }, threadStatus: { flexDirection: "row", alignItems: "center", gap: 7 }, threadName: { fontSize: 14, fontWeight: "900" }, unreadBadge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 }, unreadBadgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" }, time: { fontSize: 10, fontWeight: "700" }, pinnedText: { fontSize: 10, fontWeight: "900" }, threadText: { fontSize: 12, fontWeight: "600" }, reconnectHint: { fontSize: 10, fontWeight: "900" }, groupMetaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 1 }, groupMeta: { fontSize: 10, fontWeight: "800" }, groupMetaDot: { fontSize: 11, fontWeight: "900" }, groupInfoButton: { width: 34, height: 34, borderRadius: 11, borderWidth: 1, alignItems: "center", justifyContent: "center" }, groupInfoIcon: { width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center" }, tip: { flexDirection: "row", gap: 12, alignItems: "center", padding: 16 }, tipIcon: { backgroundColor: "#647DEB", height: 39, width: 39, borderRadius: 14, alignItems: "center", justifyContent: "center" }, tipCopy: { flex: 1, gap: 3 }, tipTitle: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" }, tipBody: { color: "#DEE5FF", fontSize: 12, lineHeight: 16, fontWeight: "600" }, modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000055" }, optionsBackdrop: { ...StyleSheet.absoluteFill }, modal: { maxHeight: "92%", padding: 20, borderTopLeftRadius: 28, borderTopRightRadius: 28, gap: 12 }, chatOptionsSheet: { padding: 20, borderTopLeftRadius: 28, borderTopRightRadius: 28, gap: 10 }, modalHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 }, modalTitle: { fontSize: 20, fontWeight: "900" }, modalHint: { fontSize: 11, fontWeight: "600", marginTop: 2 }, chatOption: { minHeight: 68, borderWidth: 1, borderRadius: 17, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 11 }, chatOptionCopy: { flex: 1, gap: 3 }, chatOptionTitle: { fontSize: 14, fontWeight: "900" }, chatOptionHint: { fontSize: 11, lineHeight: 16, fontWeight: "600" }, kindRow: { flexDirection: "row", gap: 9 }, kindButton: { flex: 1, minHeight: 47, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }, kindText: { fontSize: 13, fontWeight: "900" }, chooseLabel: { fontSize: 10, letterSpacing: 0.8, fontWeight: "900", marginTop: 3 }, studentPicker: { gap: 7 }, studentOption: { minHeight: 47, paddingHorizontal: 11, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 9 }, studentName: { flex: 1, fontSize: 13, fontWeight: "900" }, noticeInput: { minHeight: 104, borderRadius: 15, borderWidth: 1, padding: 13, textAlignVertical: "top", fontSize: 14, fontWeight: "600" },
});

const groupStyles = StyleSheet.create({
  groupAvatar: { width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center" }, groupAvatarImage: { width: 46, height: 46, borderRadius: 15 },
  groupNameInput: { fontWeight: "700" },
  groupMemberList: { maxHeight: 280 },
  groupMemberListContent: { gap: 7 },
  groupMemberCopy: { flex: 1, gap: 2 },
});
