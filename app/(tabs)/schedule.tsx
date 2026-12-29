import { useEffect, useMemo, useRef, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FlatList, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type ScrollViewInstance,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { AppIcon, Card, IconButton, PrimaryButton, SectionTitle, StuTorScreen, useStuTorPalette } from "@/components/stutor-ui";
import { calendarRoomLabel, CALENDAR_TAGS, canonicalCalendarDateKey, clockTimeParts, dateKeyFromCalendarInput, formatClockTime, formatLocalClockTime, isCalendarActivityActive, monthGrid, nextDateKeyForWeekday, occursOnDate, scheduleViewStateStorageKey, WEEKLY_ROUTINE_DAYS, weekdayForDateKey, type CalendarRecurrence, type CalendarTag } from "@/lib/calendar-utils";
import { isRoutineInMonth, nextMonthRoutineDateKey } from "@/lib/schedule-routine-utils";
import { scheduleTagSurfaceText } from "@/lib/schedule-visual-utils";
import { isVisibleScheduleDate } from "@/lib/retention-utils";
import { useStuTor, type Contact, type ScheduleDraft, type ScheduleItem } from "@/lib/stutor-state";
import { getResponsiveLayout } from "@/lib/responsive-layout";
import { orderedWeekdayNumbers, useWeekStartPreference, weekDateKeys, weekStartWeekday } from "@/lib/week-start-preference";
import type { StuTorPalette } from "@/lib/stutor-utils";

type Kind = "routine" | "exam";
type Scope = "private" | "shared";
type ActivityFilter = "all" | "personal" | "shared" | "exam" | "deadline";
type ScheduleAudience = "own" | "all" | "students" | "teachers" | `student:${string}`;
const QUICK_TIME_PRESETS = ["8:00 AM", "10:00 AM", "12:00 PM", "2:00 PM", "4:30 PM", "7:00 PM"];
const HOUR_VALUES = Array.from({ length: 12 }, (_, index) => String(index + 1));
const MINUTE_VALUES = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0"));
const MERIDIEM_VALUES = ["AM", "PM"];
const WHEEL_ITEM_HEIGHT = 42;
export default function ScheduleScreen() {
  const { profile, firebaseUid, hydrated, contacts, schedules, calendarShareRequests, respondToCalendarShareRequest, achievementState, addSchedule, updateSchedule, deleteSchedule, carryRoutinesToNextMonth, completeScheduleOccurrence } = useStuTor();
  const scheduleParams = useLocalSearchParams<{ shareRequestId?: string | string[]; focus?: string | string[] }>();
  const rawShareRequestId = scheduleParams.shareRequestId;
  const shareRequestId = Array.isArray(rawShareRequestId) ? rawShareRequestId[0] : rawShareRequestId;
  const rawFocus = scheduleParams.focus;
  const focusWeek = rawFocus === "week" || (Array.isArray(rawFocus) && rawFocus.includes("week"));
  const palette = useStuTorPalette();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const layout = getResponsiveLayout(windowWidth, windowHeight);
  const splitLandscape = layout.isTabletLandscape || layout.isExpanded;
  const [weekStart] = useWeekStartPreference(firebaseUid);
  const weekDays = useMemo(() => orderedWeekdayNumbers(weekStart).map((weekday) => WEEKLY_ROUTINE_DAYS.find((day) => day.weekday === weekday)!).filter(Boolean), [weekStart]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduleItem | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("Tomorrow");
  const [time, setTime] = useState("");
  const [room, setRoom] = useState("");
  const [kind, setKind] = useState<Kind>("routine");
  const [tag, setTag] = useState<CalendarTag>("routine");
  const [scope, setScope] = useState<Scope>("private");
  const [reminder, setReminder] = useState("15");
  const [recurrence, setRecurrence] = useState<CalendarRecurrence>("none");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [scheduleAudience, setScheduleAudience] = useState<ScheduleAudience>("all");
  const [studentPickerOpen, setStudentPickerOpen] = useState(false);
  const [studentListOpen, setStudentListOpen] = useState(true);
  const [monthOffset, setMonthOffset] = useState(0);
  const [weekOffset, setWeekOffset] = useState(0);
  const [sharedSlide, setSharedSlide] = useState(0);
  const [carryConfirmOpen, setCarryConfirmOpen] = useState(false);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [selectedDate, setSelectedDate] = useState(() => dateKeyFromCalendarInput("Today", "12:00 PM"));
  const [viewStateHydrated, setViewStateHydrated] = useState(false);
  const [formError, setFormError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [deviceNow, setDeviceNow] = useState(() => new Date());
  const [requestDecisionBusy, setRequestDecisionBusy] = useState(false);
  const [requestDecisionError, setRequestDecisionError] = useState("");
  const [dismissedReviewRequestId, setDismissedReviewRequestId] = useState<string | null>(null);
  const saveNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleScrollRef = useRef<ScrollViewInstance>(null);
  const [weekAgendaTop, setWeekAgendaTop] = useState<number | null>(null);
  const restoredViewStateRef = useRef(false);
  const restoredViewStateUidRef = useRef<string | undefined>(undefined);
  const requestReviewStartedRef = useRef<string | null>(null);


  const isTutor = profile?.role === "tutor";
  const pendingShareRequest = !isTutor ? calendarShareRequests.find((request) => request.status === "pending") : undefined;
  const reviewCandidate = !isTutor ? (shareRequestId ? calendarShareRequests.find((request) => request.id === shareRequestId && request.status === "pending") : pendingShareRequest) : undefined;
  const reviewRequest = reviewCandidate && reviewCandidate.id !== dismissedReviewRequestId ? reviewCandidate : undefined;
  const canReopenReviewRequest = Boolean(!isTutor && dismissedReviewRequestId && calendarShareRequests.some((request) => request.id === dismissedReviewRequestId && request.status === "pending"));
  const displaySchedules = useMemo(() => reviewRequest && !schedules.some((event) => event.id === reviewRequest.eventId) ? [...schedules, reviewRequest.schedule] : schedules, [reviewRequest, schedules]);
  const connectedStudents = useMemo(() => contacts.filter((contact) => contact.status === "connected" && contact.role === "student"), [contacts]);
  const connectedTeachers = useMemo(() => contacts.filter((contact) => contact.status === "connected" && contact.role === "tutor"), [contacts]);
  const audienceContacts = isTutor ? connectedStudents : connectedTeachers;
  const activeStudentId = selectedStudentId;
  const selectedStudent = connectedStudents.find((contact) => contact.uniqueId === activeStudentId);
  const mentorIds = new Set(contacts.filter((contact) => contact.status === "connected" && contact.role === "tutor").map((contact) => contact.uniqueId));
  const personal = profile ? displaySchedules.filter((event) => event.ownerUniqueId === profile.uniqueId && event.scope === "private") : [];
  const allShared = profile ? displaySchedules.filter((event) => {
    if (event.scope !== "shared") return false;
    if (isTutor) return event.ownerUniqueId === profile.uniqueId;
    return event.ownerUniqueId !== profile.uniqueId && event.audienceUniqueIds.includes(profile.uniqueId) && mentorIds.has(event.ownerUniqueId);
  }) : [];
  const shared = isTutor ? allShared.filter((event) => event.sharedWithUniqueId === activeStudentId) : allShared;
  const audienceStudentId = scheduleAudience.startsWith("student:") ? scheduleAudience.slice("student:".length) : "";
  const audienceEvents = isTutor
    ? scheduleAudience === "own" ? personal : scheduleAudience === "all" ? [...personal, ...allShared] : scheduleAudience === "students" ? allShared.filter((event) => selectedStudentIds.some((studentId) => event.audienceUniqueIds.includes(studentId) || event.sharedWithUniqueId === studentId)) : allShared.filter((event) => event.sharedWithUniqueId === audienceStudentId)
    : scheduleAudience === "own" ? personal : scheduleAudience === "teachers" ? allShared.filter((event) => selectedStudentIds.includes(event.ownerUniqueId)) : [...personal, ...shared];
  const shownEvents = reviewRequest
    ? [reviewRequest.schedule, ...audienceEvents.filter((event) => event.id !== reviewRequest.eventId && isVisibleScheduleDate(event.dateKey, deviceNow))]
    : audienceEvents.filter((event) => isVisibleScheduleDate(event.dateKey, deviceNow));
  const month = useMemo(() => {
    const result = new Date(deviceNow);
    result.setDate(1);
    result.setMonth(result.getMonth() + monthOffset);
    return result;
  }, [deviceNow, monthOffset]);
  const monthEvents = shownEvents.filter((event) => eventAppearsInMonth(event, month.getFullYear(), month.getMonth()));
  const filteredMonthEvents = useMemo(() => monthEvents.filter((event) => activityFilter === "all" || (activityFilter === "personal" && event.scope === "private") || (activityFilter === "shared" && event.scope === "shared") || (activityFilter === "exam" && (event.type === "exam" || event.tag === "exam")) || (activityFilter === "deadline" && event.tag === "deadline")), [activityFilter, monthEvents]);
  const agendaEvents = shownEvents.filter((event) => activityFilter === "all" || (activityFilter === "personal" && event.scope === "private") || (activityFilter === "shared" && event.scope === "shared") || (activityFilter === "exam" && (event.type === "exam" || event.tag === "exam")) || (activityFilter === "deadline" && event.tag === "deadline"));
  const personalMonth = filteredMonthEvents.filter((event) => event.scope === "private" && event.ownerUniqueId === profile?.uniqueId);
  const selectedDayEvents = filteredMonthEvents.filter((event) => occursOnDate(event, selectedDate));
  const weeklyRoutines = shared.filter((event) => event.recurrence === "weekly" && eventAppearsInMonth(event, month.getFullYear(), month.getMonth()));
  const sharedMonthEvents = filteredMonthEvents.filter((event) => event.scope === "shared");
  const sharedSlides = useMemo(() => {
    const groups = new Map<string, ScheduleItem[]>();
    sharedMonthEvents.forEach((event) => {
      const key = `${event.ownerUniqueId}:${event.sharedWithUniqueId || event.audienceUniqueIds.join(",")}`;
      groups.set(key, [...(groups.get(key) || []), event]);
    });
    return [...groups.values()];
  }, [sharedMonthEvents]);
  const todayKey = dateKeyFromCalendarInput("Today", "12:00 PM", deviceNow);
  const agendaWeek = useMemo(() => weekDateKeys(todayKey, weekStart, weekOffset), [todayKey, weekStart, weekOffset]);
  const agendaLabel = useMemo(() => `${new Date(`${agendaWeek[0]}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${new Date(`${agendaWeek[6]}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`, [agendaWeek]);
  const selectedDateLabel = new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const carryableRoutineIds = shownEvents.filter((event) => event.ownerUniqueId === profile?.uniqueId && (event.scope === "private" || isTutor) && isRoutineInMonth(event, month.getFullYear(), month.getMonth()) && routineNeedsCarry(event, schedules)).map((event) => event.id);

  useEffect(() => {
    const clock = setInterval(() => setDeviceNow(new Date()), 60_000);
    return () => clearInterval(clock);
  }, []);
  useEffect(() => {
    let active = true;
    const uid = firebaseUid;
    if (uid && restoredViewStateUidRef.current === uid) return () => { active = false; };
    restoredViewStateRef.current = false;
    restoredViewStateUidRef.current = undefined;
    setViewStateHydrated(false);
    setSelectedDate(dateKeyFromCalendarInput("Today", "12:00 PM", deviceNow));
    setMonthOffset(0);
    setWeekOffset(0);
    setSelectedStudentId("");
    setSelectedStudentIds([]);
    setScheduleAudience("all");
    setActivityFilter("all");
    setStudentListOpen(true);
    if (!uid || !hydrated) return () => { active = false; };
    void AsyncStorage.getItem(scheduleViewStateStorageKey(uid)).then((raw) => {
      if (!active) return;
      if (raw) {
        try {
          const saved = JSON.parse(raw) as { selectedDate?: string; monthOffset?: number; weekOffset?: number; selectedStudentId?: string; selectedStudentIds?: string[]; scheduleAudience?: ScheduleAudience };
          if (saved.selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(saved.selectedDate)) setSelectedDate(saved.selectedDate);
          if (Number.isFinite(saved.monthOffset)) setMonthOffset(Number(saved.monthOffset));
          if (Number.isFinite(saved.weekOffset)) setWeekOffset(Number(saved.weekOffset));
          const restoredStudentId = saved.selectedStudentId;
          const restoredStudentIds = Array.isArray(saved.selectedStudentIds) ? saved.selectedStudentIds.filter((id): id is string => typeof id === "string" && audienceContacts.some((contact) => contact.uniqueId === id)) : [];
          const validConnectedStudent = Boolean(restoredStudentId && audienceContacts.some((contact) => contact.uniqueId === restoredStudentId));
          if (restoredStudentIds.length && saved.scheduleAudience === "students") {
            setSelectedStudentIds(restoredStudentIds);
            setSelectedStudentId(restoredStudentIds[0] || "");
            setScheduleAudience("students");
          } else if (restoredStudentId && validConnectedStudent && saved.scheduleAudience === `student:${restoredStudentId}`) {
            setSelectedStudentIds([restoredStudentId]);
            setSelectedStudentId(restoredStudentId);
            setScheduleAudience("students");
          } else {
            setSelectedStudentIds([]);
            setSelectedStudentId("");
            setScheduleAudience(saved.scheduleAudience === "own" ? "own" : "all");
          }
          restoredViewStateRef.current = true;
        } catch {
          // Ignore an invalid local view snapshot and use the current calendar defaults.
        }
      }
      setViewStateHydrated(true);
      restoredViewStateUidRef.current = uid;
    }).catch(() => { if (active) { setViewStateHydrated(true); restoredViewStateUidRef.current = uid; } });
    return () => { active = false; };
  }, [audienceContacts, deviceNow, firebaseUid, hydrated]);
  useEffect(() => {
    if (!viewStateHydrated || !firebaseUid || restoredViewStateUidRef.current !== firebaseUid) return;
    void AsyncStorage.setItem(scheduleViewStateStorageKey(firebaseUid), JSON.stringify({ selectedDate, monthOffset, weekOffset, selectedStudentId, selectedStudentIds, scheduleAudience }));
  }, [firebaseUid, monthOffset, scheduleAudience, selectedDate, selectedStudentId, selectedStudentIds, viewStateHydrated, weekOffset]);
  useEffect(() => {
    if (!viewStateHydrated || !selectedStudentId || audienceContacts.some((contact) => contact.uniqueId === selectedStudentId)) return;
    setSelectedStudentId("");
    if (scheduleAudience === `student:${selectedStudentId}`) setScheduleAudience("all");
    setStudentListOpen(true);
  }, [audienceContacts, scheduleAudience, selectedStudentId, viewStateHydrated]);
  useEffect(() => {
    if (!viewStateHydrated) return;
    const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
    if (!restoredViewStateRef.current) {
      setSelectedDate([firstDay.getFullYear(), String(firstDay.getMonth() + 1).padStart(2, "0"), "01"].join("-"));
    }
    restoredViewStateRef.current = false;
    setSharedSlide(0);
  }, [monthOffset, viewStateHydrated]);
  useEffect(() => {
    if (!viewStateHydrated || !reviewRequest || requestReviewStartedRef.current === reviewRequest.id) return;
    const dateKey = reviewRequest.schedule.dateKey;
    const targetDate = new Date(`${dateKey}T12:00:00`);
    if (Number.isNaN(targetDate.getTime())) return;
    restoredViewStateRef.current = true;
    requestReviewStartedRef.current = reviewRequest.id;
    setMonthOffset((targetDate.getFullYear() - deviceNow.getFullYear()) * 12 + targetDate.getMonth() - deviceNow.getMonth());
    setSelectedDate(dateKey);
    setScheduleAudience("all");
    setActivityFilter("all");
    setRequestDecisionError("");
  }, [deviceNow, reviewRequest, viewStateHydrated]);
  const selectStudent = (studentId: string) => {
    setSelectedStudentId(studentId);
    setScheduleAudience(studentId ? `student:${studentId}` : "own");
    setStudentListOpen(!studentId);
  };
  const clearStudent = () => {
    setSelectedStudentId("");
    setSelectedStudentIds([]);
    setScheduleAudience("own");
    setStudentListOpen(true);
  };
  const selectScheduleStudents = (studentIds: string[]) => {
    setSelectedStudentIds(studentIds);
    setSelectedStudentId(studentIds[0] || "");
    setScheduleAudience(studentIds.length ? (isTutor ? "students" : "teachers") : "all");
    setStudentPickerOpen(false);
  };
  const selectScheduleAudience = (audience: ScheduleAudience) => {
    setScheduleAudience(audience);
    if (audience.startsWith("student:")) {
      setSelectedStudentId(audience.slice("student:".length));
      setStudentListOpen(false);
    } else {
      setSelectedStudentId("");
      setSelectedStudentIds([]);
      setStudentListOpen(true);
    }
  };
  const openNew = (presetDate = selectedDate, intendedScope: Scope = "private", weekly = false, presetTime = "") => {
    setEditing(null);
    setTitle("");
    setDate(presetDate);
    setTime(presetTime || formatLocalClockTime(new Date()));
    setRoom("");
    setKind("routine");
    setTag("routine");
    setScope(isTutor && intendedScope === "shared" ? "shared" : "private");
    setReminder("15");
    setRecurrence(weekly ? "weekly" : "none");
    setFormError("");
    setSaveMessage("");
    setEditorOpen(true);
  };
  const openEdit = (event: ScheduleItem) => {
    setEditing(event);
    setTitle(event.title);
    setDate(event.dateKey);
    setTime(event.time);
    setRoom(event.room);
    setKind(event.type);
    setTag(event.tag);
    setScope(event.scope);
    setReminder(String(event.reminderMinutes));
    setRecurrence(event.recurrence);
    if (event.sharedWithUniqueId) selectStudent(event.sharedWithUniqueId);
    setFormError("");
    setSaveMessage("");
    setEditorOpen(true);
  };
  const makeDraft = (canonicalDate: string): ScheduleDraft => ({ title: title.trim(), date: canonicalDate, time: time.trim(), room: room.trim() || "Personal calendar", type: kind, tag, scope, sharedWithUniqueId: scope === "shared" ? activeStudentId : undefined, reminderMinutes: Number(reminder) || 0, recurrence: isTutor && scope === "shared" ? recurrence : "none" });
  const save = () => {
    if (!title.trim() || !date.trim() || !time.trim()) { setFormError("Add a title, date and selected time before saving."); return; }
    const canonicalDate = canonicalCalendarDateKey(date, time, new Date());
    if (!canonicalDate) { setFormError("Use Today, Tomorrow, or YYYY-MM-DD for date, then select a valid clock time."); return; }
    if (scope === "shared" && (!isTutor || !selectedStudent)) { setFormError("Choose one connected student for this shared tutor routine."); return; }
    setFormError("");
    if (editing) updateSchedule(editing.id, makeDraft(canonicalDate)); else addSchedule(makeDraft(canonicalDate));
    setSelectedDate(canonicalDate);
    setDeviceNow(new Date());
    showSaveMessage(editing ? "Calendar activity updated." : scope === "shared" ? `Shared routine saved for ${selectedStudent?.name}.` : "Personal calendar activity saved.");
    setEditorOpen(false);
  };
  const remove = () => {
    if (!editing) return;
    deleteSchedule(editing.id);
    showSaveMessage("Calendar activity deleted.");
    setEditorOpen(false);
  };
  const removeFromDay = (event: ScheduleItem) => { deleteSchedule(event.id); showSaveMessage("Calendar activity deleted."); };
  const openDayActivity = (dateKey: string) => { setSelectedDate(dateKey); setActivityOpen(true); };
  const openSharedActivityFromDay = () => { setActivityOpen(false); if (selectedStudent) openNew(selectedDate, "shared"); };
  const openWeeklySlot = (weekday: number) => { if (selectedStudent) openNew(nextDateKeyForWeekday(weekday), "shared", true); };
  const carryMonthRoutines = () => {
    if (!carryableRoutineIds.length) return;
    setCarryConfirmOpen(true);
  };
  const confirmCarryMonthRoutines = () => { setCarryConfirmOpen(false); const changed = carryRoutinesToNextMonth(carryableRoutineIds); showSaveMessage(changed ? `${changed} routine${changed === 1 ? "" : "s"} copied or updated for next month.` : "No routine changes were found."); };
  const showSaveMessage = (message: string) => { if (saveNoticeTimer.current) clearTimeout(saveNoticeTimer.current); setSaveMessage(message); saveNoticeTimer.current = setTimeout(() => setSaveMessage(""), 2200); };
  const respondToPendingRoutineRequest = async (accepted: boolean) => {
    if (!reviewRequest || requestDecisionBusy) return;
    setRequestDecisionBusy(true);
    setRequestDecisionError("");
    try {
      await respondToCalendarShareRequest(reviewRequest.id, reviewRequest.eventId, accepted);
      showSaveMessage("Schedule has been updated");
    } catch (error) {
      setRequestDecisionError(error instanceof Error ? error.message : "Could not update this request. Check your connection and try again.");
    } finally {
      setRequestDecisionBusy(false);
    }
  };
  const weekday = weekDays.map((day) => day.short);
  const calendarPanResponder = useMemo(() => PanResponder.create({ onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 14 && Math.abs(gesture.dx) > Math.abs(gesture.dy), onPanResponderRelease: (_, gesture) => { if (gesture.dx < -48) setMonthOffset((value) => value + 1); else if (gesture.dx > 48) setMonthOffset((value) => value - 1); } }), []);

  useEffect(() => {
    if (!focusWeek || !viewStateHydrated || weekAgendaTop === null || reviewRequest) return;
    setWeekOffset(0);
    setSelectedDate(todayKey);
    setActivityFilter("all");
    const timer = setTimeout(() => {
      scheduleScrollRef.current?.scrollTo({ y: Math.max(0, weekAgendaTop - 12), animated: true });
      router.setParams({ focus: undefined });
    }, 80);
    return () => clearTimeout(timer);
  }, [activityFilter, focusWeek, reviewRequest, todayKey, viewStateHydrated, weekAgendaTop]);

  return <StuTorScreen><View style={splitLandscape ? styles.scheduleSplit : styles.scheduleSingle}><ScrollView ref={scheduleScrollRef} style={splitLandscape ? styles.scheduleListPane : undefined} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scroll, { paddingHorizontal: layout.pageGutter }]}><View style={styles.header}><View><Text style={[styles.kicker, { color: palette.accent }]}>{isTutor ? "TEACHING & STUDENT CALENDARS" : "YOUR PERSONAL CALENDAR"}</Text><Text style={[styles.title, { color: palette.text }]}>{reviewRequest ? "Routine review" : "Schedule"}</Text></View>{!reviewRequest ? <View style={styles.headerActions}>{canReopenReviewRequest ? <IconButton icon="event-available" label="Reopen routine review" onPress={() => setDismissedReviewRequestId(null)} /> : null}<IconButton icon="edit-note" label="Open Smart Notes" onPress={() => router.push("/notes")} /><IconButton icon="add" label="Add personal calendar activity" filled onPress={() => openNew()} /></View> : <IconButton icon="close" label="Close routine review" onPress={() => setDismissedReviewRequestId(reviewRequest.id)} />}</View>
    {!reviewRequest ? <View><Card style={[styles.intro, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={[styles.introIcon, { backgroundColor: palette.accent }]}><AppIcon name="calendar-month" color="#FFFFFF" /></View><View style={styles.introCopy}><Text style={[styles.introTitle, { color: palette.text }]}>{isTutor ? "One student at a time" : "Your study plan, clearly tagged"}</Text><Text style={[styles.introText, { color: palette.muted }]}>{isTutor ? "Choose a connected student to manage their authentic shared routine. Shared changes belong to you." : "Use the plus button to add tagged activities privately. Tutor routines are read-only for accuracy."}</Text></View></Card></View> : null}
    {!reviewRequest && isTutor ? <StudentSelector students={connectedStudents} selectedUniqueId={activeStudentId} studentsOpen={studentListOpen} onToggleStudents={() => setStudentListOpen((open) => !open)} onSelect={selectStudent} onClear={clearStudent} /> : null}
    {!reviewRequest ? <ScheduleAudienceFilter students={audienceContacts} isTutor={Boolean(isTutor)} value={scheduleAudience} selectedStudentIds={selectedStudentIds} onChange={selectScheduleAudience} onOpenStudentPicker={() => setStudentPickerOpen(true)} /> : null}
    {!reviewRequest && saveMessage ? <View style={[styles.saveNotice, { backgroundColor: palette.accentSoft, borderColor: palette.border }]}><AppIcon name="check-circle" color={palette.accent} size={17} /><Text style={[styles.saveText, { color: palette.text }]}>{saveMessage}</Text><IconButton icon="close" label="Dismiss schedule notice" onPress={() => setSaveMessage("")} /></View> : null}
    {!reviewRequest ? <ActivityFilterBar value={activityFilter} onChange={setActivityFilter} /> : null}
    <View><Card style={styles.monthCard}><View style={styles.monthHead}>{reviewRequest ? <View style={{ width: 48 }} /> : <IconButton icon="chevron-left" label="Previous month" onPress={() => setMonthOffset((value) => value - 1)} />}<View style={styles.monthTitleWrap}><Text style={[styles.monthTitle, { color: palette.text }]}>{month.toLocaleString(undefined, { month: "long", year: "numeric" })}</Text>{monthOffset === 0 ? <View style={[styles.todayPill, { backgroundColor: palette.accentSoft }]}><Text style={[styles.todayPillText, { color: palette.accent }]}>TODAY</Text></View> : null}</View>{reviewRequest ? <View style={{ width: 48 }} /> : <IconButton icon="chevron-right" label="Next month" onPress={() => setMonthOffset((value) => value + 1)} />}</View><View style={styles.weekNames}>{weekday.map((day) => <Text key={day} style={[styles.weekName, { color: palette.muted }]}>{day}</Text>)}</View>{sharedMonthEvents.length ? <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingVertical: 4 }}><View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: palette.accent2 }} /><Text style={{ color: palette.accent2, fontSize: 9, fontWeight: "900", letterSpacing: .7 }}>TUTOR ROUTINE · LIVE SHARED CALENDAR</Text></View> : null}<View style={styles.grid}>{monthGrid(month.getFullYear(), month.getMonth(), weekStartWeekday(weekStart)).map((cell) => { const matching = cell.day ? filteredMonthEvents.filter((event) => occursOnDate(event, cell.key)) : []; const tutorMatching = matching.filter(isTutorRoutine); const hasTutorRoutine = tutorMatching.length > 0; const primaryEvent = tutorMatching[0] || matching[0]; const selected = cell.key === selectedDate; const isToday = cell.key === todayKey; const tagSurfaceText = primaryEvent ? scheduleTagSurfaceText(palette, primaryEvent.tag) : palette.text; const visibleMarks = matching.slice(0, 8); return <Pressable key={cell.key} disabled={!cell.day || Boolean(reviewRequest)} onPress={() => !reviewRequest && cell.day && openDayActivity(cell.key)} accessibilityLabel={cell.day ? `${cell.key}, ${matching.length} scheduled activities` : undefined} style={({ pressed }) => [styles.dayCell, matching.length > 4 && styles.busyDayCell, selected && cell.day ? { borderColor: palette.accent, borderWidth: 1 } : null, isToday && cell.day ? { backgroundColor: palette.accentSoft } : null, cell.day && matching.length ? { backgroundColor: CALENDAR_TAGS[primaryEvent!.tag].soft } : null, hasTutorRoutine ? { borderColor: palette.accent2, borderWidth: 2, backgroundColor: `${palette.accent2}22` } : null, pressed ? { opacity: .7 } : null]}>{cell.day ? <><Text style={[styles.dayNumber, { color: hasTutorRoutine ? palette.accent2 : isToday ? palette.accent : tagSurfaceText, fontWeight: isToday || hasTutorRoutine ? "900" : "700" }]}>{cell.day}</Text>{isToday ? <Text style={[styles.todayCellLabel, { color: palette.accent }]}>TODAY</Text> : null}<View style={styles.dayTaskMarks}>{visibleMarks.map((event) => <View key={event.id} style={[styles.dayTaskMark, { backgroundColor: isTutorRoutine(event) ? palette.accent2 : CALENDAR_TAGS[event.tag].color }]} />)}</View></> : null}</Pressable>; })}</View><Text style={[styles.monthHint, { color: palette.muted }]}>Each colored bar represents a scheduled task · busy dates expand to a second row · tap a date to see every activity.</Text></Card></View>
    {reviewRequest || sharedSlides.length ? <SharedRoutineCarousel groups={sharedSlides} activeIndex={Math.min(sharedSlide, sharedSlides.length - 1)} onPrevious={() => setSharedSlide((value) => (value - 1 + sharedSlides.length) % sharedSlides.length)} onNext={() => setSharedSlide((value) => (value + 1) % sharedSlides.length)} reviewRequest={reviewRequest} requestDecisionBusy={requestDecisionBusy} requestDecisionError={requestDecisionError} onDecide={respondToPendingRoutineRequest} onCloseReview={() => reviewRequest && setDismissedReviewRequestId(reviewRequest.id)} /> : null}
    {!reviewRequest ? <>
    <View><Card style={[styles.carryCard, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={[styles.carryIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="event-repeat" color={palette.accent} size={20} /></View><View style={styles.carryCopy}><Text style={[styles.carryTitle, { color: palette.text }]}>Use this routine next month</Text><Text style={[styles.carryHint, { color: palette.muted }]}>{carryableRoutineIds.length ? "Copies new or changed routines and updates their next-month copies." : "Next month is up to date. Edit a routine above to enable this again."}</Text></View><Pressable disabled={!carryableRoutineIds.length} accessibilityRole="button" accessibilityLabel="Carry this month’s routines forward" onPress={carryMonthRoutines} style={({ pressed }) => [styles.carryAction, { backgroundColor: carryableRoutineIds.length ? palette.accent : palette.border, opacity: pressed ? .75 : 1 }]}><Text style={styles.carryActionText}>{carryableRoutineIds.length ? "Use next month" : "Up to date"}</Text></Pressable></Card></View>
    <View testID="weekly-agenda-focus" onLayout={(event) => setWeekAgendaTop(event.nativeEvent.layout.y)}><WeekAgenda dateKeys={agendaWeek} days={weekDays} events={agendaEvents} label={agendaLabel} todayKey={todayKey} now={deviceNow} onToday={() => { setWeekOffset(0); setSelectedDate(todayKey); }} onPrevious={() => setWeekOffset((value) => value - 1)} onNext={() => setWeekOffset((value) => value + 1)} onOpenDay={openDayActivity} /></View>
    <QuickTimePresets onChoose={(presetTime) => openNew(selectedDate, "private", false, presetTime)} />
    {!splitLandscape ? <><SectionTitle eyebrow={`${selectedDateLabel}${selectedDate === todayKey ? " · TODAY" : ""}`} title="Day activity" action={<IconButton icon="add" label="Add a personal tag to this day" onPress={() => openNew(selectedDate)} />} />
    {selectedDayEvents.length ? <View><View style={styles.list}>{selectedDayEvents.map((event, index) => <EventCard key={`${event.id}-${selectedDate}`} event={event} index={index} owner={event.ownerUniqueId === profile?.uniqueId && (event.scope === "private" || isTutor)} onEdit={() => openEdit(event)} onDelete={() => removeFromDay(event)} onOpen={() => setActivityOpen(true)} />)}</View></View> : <Empty text="Nothing is planned for this day. Add a private activity and color tag with the plus button." onPress={() => openNew(selectedDate)} />}</> : null}
    {isTutor ? <Pressable accessibilityRole="button" accessibilityLabel="Open Tutor Finances from schedule" onPress={() => router.push("/monthly-calculation")} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card style={[styles.calendarLinkCard, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}><View style={[styles.calendarLinkIcon, { backgroundColor: palette.accent }]}><AppIcon name="calendar-month" color="#FFFFFF" size={21} /></View><View style={styles.carryCopy}><Text style={[styles.carryTitle, { color: palette.text }]}>Tutor Finances</Text><Text style={[styles.carryHint, { color: palette.muted }]}>Open your private connected-student payment tracking.</Text></View><AppIcon name="arrow-forward" color={palette.accent} size={21} /></Card></Pressable> : null}
    <Pressable accessibilityRole="button" accessibilityLabel="Open My calendar" onPress={() => router.push("/calendar")} style={({ pressed }) => [styles.calendarLinkCard, { backgroundColor: palette.cardAlt, borderColor: palette.border, opacity: pressed ? .75 : 1 }]}><View style={[styles.calendarLinkIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="event-note" color={palette.accent} size={21} /></View><View style={styles.carryCopy}><Text style={[styles.carryTitle, { color: palette.text }]}>Open My calendar</Text><Text style={[styles.carryHint, { color: palette.muted }]}>{personalMonth.length} personal activit{personalMonth.length === 1 ? "y" : "ies"} in {month.toLocaleString(undefined, { month: "long" })} · browse all months and totals</Text></View><AppIcon name="chevron-right" color={palette.accent} size={21} /></Pressable>
    {isTutor ? <><SectionTitle eyebrow={selectedStudent ? `Shared only with ${selectedStudent.name}` : "Choose a student first"} title={selectedStudent ? `${selectedStudent.name}'s calendar` : "Student shared calendar"} action={selectedStudent ? <Text onPress={() => openNew(selectedDate, "shared")} style={[styles.actionText, { color: palette.accent }]}>Add routine</Text> : undefined} />{selectedStudent ? <><Text style={[styles.sharedRule, { color: palette.muted }]}>This learner can view the plan, while only you can add, edit or delete shared activities.</Text>{sharedMonthEvents.length ? <View style={styles.list}>{sharedMonthEvents.map((event, index) => <EventCard key={event.id} event={event} index={index + 3} owner onEdit={() => openEdit(event)} onDelete={() => removeFromDay(event)} onOpen={() => openDayActivity(event.dateKey)} />)}</View> : <Empty text={`Create ${selectedStudent.name}'s first shared routine for this month.`} onPress={() => openNew(selectedDate, "shared")} />}</> : <Empty text="Connect with a student to create a separate shared academic calendar." />}</> : null}
    {isTutor && selectedStudent ? <WeeklyRoutineBoard days={weekDays} events={weeklyRoutines} onAdd={openWeeklySlot} onEdit={openEdit} /> : null}
    </> : null}
  </ScrollView>{splitLandscape && !reviewRequest ? <ScheduleDetailPane dateKeys={agendaWeek} days={weekDays} events={agendaEvents} label={agendaLabel} todayKey={todayKey} now={deviceNow} onToday={() => { setWeekOffset(0); setSelectedDate(todayKey); }} onPrevious={() => setWeekOffset((value) => value - 1)} onNext={() => setWeekOffset((value) => value + 1)} onOpenDay={openDayActivity} /> : null}</View><CarryConfirmModal visible={carryConfirmOpen} monthLabel={month.toLocaleString(undefined, { month: "long", year: "numeric" })} routineCount={carryableRoutineIds.length} onClose={() => setCarryConfirmOpen(false)} onConfirm={confirmCarryMonthRoutines} /><StudentPickerModal visible={studentPickerOpen} students={audienceContacts} isTutor={Boolean(isTutor)} selectedStudentIds={selectedStudentIds} onClose={() => setStudentPickerOpen(false)} onApply={selectScheduleStudents} /><DayActivitySheet visible={activityOpen} dateLabel={selectedDateLabel} dateKey={selectedDate} events={selectedDayEvents} completedOccurrenceKeys={achievementState.completedScheduleOccurrenceKeys || []} canEditShared={Boolean(isTutor)} profileUniqueId={profile?.uniqueId} tutorStudents={isTutor ? connectedStudents : []} selectedStudentId={activeStudentId} onSelectStudent={selectStudent} onClose={() => setActivityOpen(false)} onAddActivity={() => { setActivityOpen(false); openNew(selectedDate); }} onAddSharedActivity={openSharedActivityFromDay} onComplete={(occurrenceKey) => { completeScheduleOccurrence(occurrenceKey); }} onEdit={(event) => { setActivityOpen(false); openEdit(event); }} onDelete={removeFromDay} /><EventEditor visible={editorOpen} editing={Boolean(editing)} isTutor={Boolean(isTutor)} connectedStudents={connectedStudents} sharedWithUniqueId={activeStudentId} title={title} setTitle={setTitle} date={date} setDate={setDate} time={time} setTime={setTime} room={room} setRoom={setRoom} kind={kind} setKind={setKind} tag={tag} setTag={setTag} scope={scope} setScope={setScope} reminder={reminder} setReminder={setReminder} recurrence={recurrence} setRecurrence={setRecurrence} error={formError} onSelectStudent={selectStudent} onClose={() => setEditorOpen(false)} onSave={save} onDelete={editing && (editing.scope === "private" || isTutor) ? remove : undefined} /></StuTorScreen>;
}

function ScheduleDetailPane({ dateKeys, days, events, label, todayKey, now, onToday, onPrevious, onNext, onOpenDay }: { dateKeys: string[]; days: readonly { short: string; label: string; weekday: number }[]; events: ScheduleItem[]; label: string; todayKey: string; now: Date; onToday: () => void; onPrevious: () => void; onNext: () => void; onOpenDay: (dateKey: string) => void }) {
  const palette = useStuTorPalette();
  return <View style={[styles.scheduleDetailPane, styles.weeklySchedulePane, { backgroundColor: palette.card, borderColor: palette.border }]}>
    <View style={styles.weeklyPaneHead}><View style={styles.scheduleDetailCopy}><Text style={[styles.kicker, { color: palette.accent }]}>WEEKLY SCHEDULE</Text><Text style={[styles.scheduleDetailTitle, { color: palette.text }]}>Week at a glance</Text><Text style={[styles.scheduleDetailHint, { color: palette.muted }]}>Browse the full week beside the monthly calendar.</Text></View><View style={styles.weeklyPaneNav}><IconButton icon="chevron-left" label="Previous week" onPress={onPrevious} /><IconButton icon="chevron-right" label="Next week" onPress={onNext} /></View></View>
    <View style={styles.weeklyPaneStatus}>{dateKeys.includes(todayKey) ? <View style={[styles.todayPill, { backgroundColor: palette.accentSoft }]}><Text style={[styles.todayPillText, { color: palette.accent }]}>CURRENT WEEK · {label}</Text></View> : <Pressable accessibilityRole="button" accessibilityLabel="Jump to current week" onPress={onToday} style={[styles.todayJump, { backgroundColor: palette.accent }]}><Text style={styles.todayJumpText}>TODAY · {label}</Text></Pressable>}</View>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.weeklyPaneList}>{dateKeys.map((dateKey, index) => { const activities = events.filter((event) => occursOnDate(event, dateKey)); const calendarDay = days[index]; const tileTone = agendaDayTileTone(palette, index); const isToday = dateKey === todayKey; const hasTasks = activities.length > 0; const activeTask = activities.some((event) => isCalendarActivityActive({ date: dateKey, time: event.time }, now)); const firstTag = hasTasks ? CALENDAR_TAGS[activities[0].tag] : undefined; const tagSurfaceText = hasTasks ? scheduleTagSurfaceText(palette, activities[0].tag) : palette.text; const description = activeTask ? "Active now · reminder remains for one hour" : activities.length === 1 ? "1 task scheduled" : `${activities.length} tasks scheduled`; return <Pressable key={dateKey} accessibilityRole="button" accessibilityLabel={`Open ${calendarDay.label}, ${activities.length} tasks scheduled`} onPress={() => onOpenDay(dateKey)} style={({ pressed }) => [styles.weeklyPaneDay, { backgroundColor: isToday ? palette.accentSoft : hasTasks ? firstTag?.soft || palette.accentSoft : palette.cardAlt, borderColor: isToday ? palette.accent : palette.border, opacity: pressed ? .72 : 1 }]}><View style={[styles.weeklyPaneDate, { backgroundColor: isToday ? palette.accent : tileTone.backgroundColor }]}><Text style={[styles.weeklyPaneDayLabel, { color: isToday ? "#FFFFFF" : tileTone.color }]}>{calendarDay.short}</Text><Text style={[styles.weeklyPaneDayNumber, { color: isToday ? "#FFFFFF" : tileTone.color }]}>{dateKey.slice(8)}</Text></View><View style={styles.eventCopy}>{hasTasks ? <><Text numberOfLines={1} style={[styles.eventTitle, { color: tagSurfaceText }]}>{activities.map((activity) => activity.title).join(" · ")}</Text><Text numberOfLines={1} style={[styles.weeklyPaneHint, { color: tagSurfaceText, opacity: activeTask ? .9 : .72 }]}>{description}</Text></> : <><Text style={[styles.weeklyPaneNoPlan, { color: palette.text }]}>No plans</Text><Text style={[styles.weeklyPaneHint, { color: palette.muted }]}>Tap to inspect this day</Text></>}</View><View style={[styles.agendaChevron, { backgroundColor: hasTasks ? firstTag?.soft : palette.card }]}><AppIcon name={activeTask ? "event-available" : "chevron-right"} color={firstTag?.color || palette.accent} size={18} /></View></Pressable>; })}</ScrollView>
  </View>;
}
function eventAppearsInMonth(event: ScheduleItem, year: number, monthIndex: number) {
  return monthGrid(year, monthIndex).some((cell) => cell.day && occursOnDate(event, cell.key));
}

function isTutorRoutine(event: ScheduleItem) {
  return event.scope === "shared";
}

function routineNeedsCarry(source: ScheduleItem, schedules: ScheduleItem[]) {
  const nextDateKey = nextMonthRoutineDateKey(source.dateKey);
  const linked = schedules.find((candidate) => candidate.copiedFromId === source.id);
  if (linked) return !sameRoutineContent(source, linked, nextDateKey);
  const exact = schedules.some((candidate) => candidate.id !== source.id && candidate.dateKey === nextDateKey && candidate.title === source.title && candidate.time === source.time && candidate.room === source.room && candidate.type === source.type && candidate.tag === source.tag && candidate.scope === source.scope && candidate.ownerUniqueId === source.ownerUniqueId && candidate.sharedWithUniqueId === source.sharedWithUniqueId && candidate.recurrence === source.recurrence);
  if (exact) return false;
  const legacyCandidates = schedules.filter((candidate) => candidate.id !== source.id && !candidate.copiedFromId && candidate.dateKey === nextDateKey && candidate.type === "routine" && candidate.scope === source.scope && candidate.ownerUniqueId === source.ownerUniqueId && candidate.sharedWithUniqueId === source.sharedWithUniqueId);
  return legacyCandidates.length === 1 || !schedules.some((candidate) => candidate.id !== source.id && candidate.dateKey === nextDateKey && candidate.type === "routine" && candidate.scope === source.scope && candidate.ownerUniqueId === source.ownerUniqueId && candidate.sharedWithUniqueId === source.sharedWithUniqueId);
}

function sameRoutineContent(source: ScheduleItem, target: ScheduleItem, targetDateKey: string) {
  return target.dateKey === targetDateKey && target.title === source.title && target.time === source.time && target.room === source.room && target.type === source.type && target.tag === source.tag && target.scope === source.scope && target.ownerUniqueId === source.ownerUniqueId && target.sharedWithUniqueId === source.sharedWithUniqueId && target.recurrence === source.recurrence;
}

function filterLabel(filter: ActivityFilter) {
  return filter === "all" ? "All activities" : filter === "personal" ? "Personal" : filter === "shared" ? "Shared" : filter === "exam" ? "Exams" : "Deadlines";
}

function ActivityFilterBar({ value, onChange }: { value: ActivityFilter; onChange: (value: ActivityFilter) => void }) {
  const palette = useStuTorPalette();
  const filters: ActivityFilter[] = ["all", "personal", "shared", "exam", "deadline"];
  const chipColor = (filter: ActivityFilter) => filter === "personal" ? CALENDAR_TAGS.personal.color : filter === "exam" ? CALENDAR_TAGS.exam.color : filter === "deadline" ? CALENDAR_TAGS.deadline.color : filter === "shared" ? palette.accent2 : palette.accent;
  return <View style={styles.filterSection}><Text style={[styles.filterEyebrow, { color: palette.muted }]}>FILTER THIS MONTH</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>{filters.map((filter) => { const color = chipColor(filter); return <Pressable key={filter} accessibilityRole="button" accessibilityState={{ selected: value === filter }} accessibilityLabel={`Show ${filterLabel(filter)} for this month`} onPress={() => onChange(filter)} style={({ pressed }) => [styles.filterChip, { backgroundColor: color, borderColor: color, opacity: pressed ? .72 : 1 }]}><Text style={styles.filterChipText}>{filterLabel(filter)}</Text></Pressable>; })}</ScrollView></View>;
}

type RoutineReviewRequest = { id: string; eventId: string; tutorName: string; schedule: ScheduleItem };

function SharedRoutineCarousel({ groups, activeIndex, onPrevious, onNext, reviewRequest, requestDecisionBusy, requestDecisionError, onDecide, onCloseReview }: { groups: ScheduleItem[][]; activeIndex: number; onPrevious: () => void; onNext: () => void; reviewRequest?: RoutineReviewRequest; requestDecisionBusy: boolean; requestDecisionError: string; onDecide: (accepted: boolean) => void; onCloseReview: () => void }) {
  const palette = useStuTorPalette();
  const panResponder = useMemo(() => PanResponder.create({ onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy), onPanResponderRelease: (_, gesture) => { if (gesture.dx < -45) onNext(); else if (gesture.dx > 45) onPrevious(); } }), [onNext, onPrevious]);
  if (reviewRequest) return <Card style={[styles.monthCard, { borderColor: palette.accent, backgroundColor: palette.accentSoft }]}><View style={styles.sharedCarouselHead}><View style={[styles.sharedCarouselIcon, { backgroundColor: palette.card }]}><AppIcon name="event-available" color={palette.accent} size={20} /></View><View style={styles.sharedCarouselCopy}><Text style={[styles.sharedCarouselEyebrow, { color: palette.accent }]}>ROUTINE REQUEST · MONTHLY REVIEW</Text><Text style={[styles.sharedCarouselTitle, { color: palette.text }]}>{reviewRequest.schedule.title}</Text><Text style={[styles.sharedCarouselMeta, { color: palette.muted }]}>{reviewRequest.tutorName} · {reviewRequest.schedule.date} · {reviewRequest.schedule.time}{reviewRequest.schedule.recurrence === "weekly" ? " · Repeats weekly" : ""}</Text></View><IconButton icon="close" label="Close routine review card" onPress={onCloseReview} /></View>{requestDecisionError ? <Text accessibilityRole="alert" style={[styles.sharedRule, { color: "#B42320" }]}>{requestDecisionError}</Text> : null}<Text style={[styles.sharedRule, { color: palette.muted }]}>Review this monthly calendar before deciding. Accept once to add this tutor routine, or decline it to remove the tutor-side entry.</Text><View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}><Pressable accessibilityRole="button" accessibilityLabel="Accept routine after monthly review" disabled={requestDecisionBusy} onPress={() => onDecide(true)} style={[styles.confirmPrimary, { flex: 1, backgroundColor: palette.accent, opacity: requestDecisionBusy ? .6 : 1 }]}><Text style={styles.confirmPrimaryText}>Accept once</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Decline routine after monthly review" disabled={requestDecisionBusy} onPress={() => onDecide(false)} style={[styles.confirmSecondary, { flex: 1, borderColor: palette.border, opacity: requestDecisionBusy ? .6 : 1 }]}><Text style={[styles.confirmSecondaryText, { color: palette.text }]}>Decline</Text></Pressable></View></Card>;
  const group = groups[activeIndex] || [];
  const first = group[0];
  if (!first) return null;
  const person = first.sharedWithUniqueId && first.sharedWithUniqueId !== first.ownerUniqueId ? first.sharedWithUniqueId : first.tutor;
  return <View {...panResponder.panHandlers}><Card style={[styles.sharedCarousel, { backgroundColor: palette.cardAlt, borderColor: palette.accent }]}><View style={styles.sharedCarouselHead}><View style={[styles.sharedCarouselIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="swap-horiz" color={palette.accent} size={20} /></View><View style={styles.sharedCarouselCopy}><Text style={[styles.sharedCarouselEyebrow, { color: palette.accent }]}>SHARED ROUTINE {activeIndex + 1} OF {groups.length}</Text><Text style={[styles.sharedCarouselTitle, { color: palette.text }]}>{first.title}</Text><Text style={[styles.sharedCarouselMeta, { color: palette.muted }]}>Shared with {person} · {group.length} activit{group.length === 1 ? "y" : "ies"} this month</Text></View><View style={styles.sharedCarouselActions}><IconButton icon="chevron-left" label="Previous shared routine" onPress={onPrevious} /><IconButton icon="chevron-right" label="Next shared routine" onPress={onNext} /></View></View><Text style={[styles.sharedSwipeHint, { color: palette.muted }]}>Swipe left or right to switch shared routines</Text><View style={styles.carouselDots}>{groups.map((_, index) => <View key={index} style={[styles.carouselDot, { backgroundColor: index === activeIndex ? palette.accent : palette.border }]} />)}</View></Card></View>;
}

function StudentSelector({ students, selectedUniqueId, studentsOpen, onToggleStudents, onSelect, onClear }: { students: Contact[]; selectedUniqueId: string; studentsOpen: boolean; onToggleStudents: () => void; onSelect: (uniqueId: string) => void; onClear: () => void }) {
  const palette = useStuTorPalette();
  return <Card style={styles.studentCard}><View style={styles.studentHeading}><View style={[styles.selectorIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="groups" color={palette.accent} size={18} /></View><View style={styles.introCopy}><Text style={[styles.selectorTitle, { color: palette.text }]}>Tuition link</Text><Text style={[styles.selectorHint, { color: palette.muted }]}>{selectedUniqueId ? "Choose the learner whose shared routine you manage and send to their schedule." : "No learner selected. Choose one only when creating or managing a tuition routine."}</Text></View><View style={styles.studentHeaderActions}>{selectedUniqueId ? <Pressable accessibilityRole="button" accessibilityLabel="Clear tuition link" onPress={onClear} style={({ pressed }) => [styles.clearSelection, { borderColor: palette.border, opacity: pressed ? .72 : 1 }]}><AppIcon name="close" color={palette.muted} size={14} /><Text style={[styles.clearSelectionText, { color: palette.muted }]}>Clear</Text></Pressable> : null}<Pressable accessibilityRole="button" accessibilityLabel={studentsOpen ? "Hide students" : "Show students"} onPress={onToggleStudents} style={({ pressed }) => [styles.clearSelection, { borderColor: palette.border, opacity: pressed ? .72 : 1 }]}><AppIcon name={studentsOpen ? "expand-less" : "expand-more"} color={palette.muted} size={14} /><Text style={[styles.clearSelectionText, { color: palette.muted }]}>{studentsOpen ? "Hide" : "Show"}</Text></Pressable></View></View>{studentsOpen ? students.length ? <View style={styles.studentChoices}>{students.map((student) => <Pressable key={student.uniqueId} accessibilityRole="button" accessibilityLabel={`Select ${student.name} for tuition`} onPress={() => onSelect(student.uniqueId)} style={({ pressed }) => [styles.studentChoice, { backgroundColor: selectedUniqueId === student.uniqueId ? palette.accentSoft : palette.cardAlt, borderColor: selectedUniqueId === student.uniqueId ? palette.accent : palette.border, opacity: pressed ? .72 : 1 }]}><View style={[styles.studentAvatar, { backgroundColor: student.tint }]}><Text style={styles.studentInitial}>{student.name.slice(0, 1)}</Text></View><View style={styles.studentChoiceCopy}><Text numberOfLines={1} style={[styles.studentName, { color: selectedUniqueId === student.uniqueId ? palette.accent : palette.text }]}>{student.name}</Text><Text numberOfLines={1} style={[styles.studentId, { color: palette.muted }]}>{student.uniqueId}</Text></View><AppIcon name={selectedUniqueId === student.uniqueId ? "check-circle" : "chevron-right"} color={selectedUniqueId === student.uniqueId ? palette.accent : palette.muted} size={18} /></Pressable>)}</View> : <Text style={[styles.noStudents, { color: palette.muted }]}>No connected students yet. Approve a student connection before creating a shared calendar.</Text> : null}</Card>;
}

function ScheduleAudienceFilter({ students, value, selectedStudentIds, isTutor, onChange, onOpenStudentPicker }: { students: Contact[]; value: ScheduleAudience; selectedStudentIds: string[]; isTutor: boolean; onChange: (value: ScheduleAudience) => void; onOpenStudentPicker: () => void }) {
  const palette = useStuTorPalette();
  const audienceLabel = isTutor ? "students" : "teachers";
  const options: { value: ScheduleAudience; label: string; hint: string }[] = [
    { value: "own", label: "Own schedule", hint: "Private" },
    { value: "all", label: isTutor ? "All students" : "All teachers", hint: `${students.length} linked` },
    { value: audienceLabel, label: isTutor ? "Select student" : "Select teacher", hint: selectedStudentIds.length ? `${selectedStudentIds.length} selected` : isTutor ? "Choose learners" : "Choose teachers" },
  ];
  return <Card style={styles.audienceCard}><View style={styles.audienceHeading}><View style={[styles.selectorIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="filter-list" color={palette.accent} size={18} /></View><View style={styles.introCopy}><Text style={[styles.selectorTitle, { color: palette.text }]}>Schedule view</Text><Text style={[styles.selectorHint, { color: palette.muted }]}>Switch between your own plan, all {audienceLabel}, or selected routines.</Text></View></View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.audienceChoices}>{options.map((option) => { const active = value === option.value; const isMultiSelect = option.value === audienceLabel; const action = isMultiSelect ? onOpenStudentPicker : () => onChange(option.value); return <Pressable key={option.value} accessibilityRole="button" accessibilityLabel={isMultiSelect ? `Select ${audienceLabel} for schedule view` : `Show ${option.label}`} onPress={action} style={({ pressed }) => [styles.audienceChoice, { backgroundColor: active ? palette.accent : palette.cardAlt, borderColor: active ? palette.accent : palette.border, opacity: pressed ? .72 : 1 }]}><Text numberOfLines={1} style={[styles.audienceChoiceText, { color: active ? "#FFFFFF" : palette.text }]}>{option.label}</Text><Text numberOfLines={1} style={[styles.audienceChoiceHint, { color: active ? "#FFFFFF" : palette.muted }]}>{option.hint}</Text></Pressable>; })}</ScrollView></Card>;
}

function StudentPickerModal({ visible, students, selectedStudentIds, isTutor, onClose, onApply }: { visible: boolean; students: Contact[]; selectedStudentIds: string[]; isTutor: boolean; onClose: () => void; onApply: (studentIds: string[]) => void }) {
  const palette = useStuTorPalette();
  const [draftIds, setDraftIds] = useState(selectedStudentIds);
  useEffect(() => { if (visible) setDraftIds(selectedStudentIds); }, [selectedStudentIds, visible]);
  const toggleStudent = (uniqueId: string) => setDraftIds((current) => current.includes(uniqueId) ? current.filter((id) => id !== uniqueId) : [...current, uniqueId]);
  const noun = isTutor ? "student" : "teacher";
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}><View style={styles.confirmBackdrop}><View style={[styles.confirmCard, { backgroundColor: palette.card, borderColor: palette.border, maxWidth: 380 }]}><View style={styles.modalHead}><View><Text style={[styles.modalTitle, { color: palette.text }]}>Select {noun}s</Text><Text style={[styles.modalHint, { color: palette.muted }]}>Show routines for one or more {isTutor ? "learners" : "teachers"}.</Text></View><IconButton icon="close" label={`Close ${noun} selector`} onPress={onClose} /></View>{students.length ? <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 8 }}>{students.map((student) => { const active = draftIds.includes(student.uniqueId); return <Pressable key={student.uniqueId} accessibilityRole="checkbox" accessibilityState={{ checked: active }} accessibilityLabel={`Include ${student.name} in schedule view`} onPress={() => toggleStudent(student.uniqueId)} style={({ pressed }) => [styles.editorStudent, { flexDirection: "row", alignItems: "center", backgroundColor: active ? palette.accentSoft : palette.cardAlt, borderColor: active ? palette.accent : palette.border, opacity: pressed ? .72 : 1 }]}><View style={[styles.studentAvatar, { backgroundColor: student.tint }]}><Text style={styles.studentInitial}>{student.name.slice(0, 1)}</Text></View><Text numberOfLines={1} style={[styles.studentName, { flex: 1, color: active ? palette.accent : palette.text }]}>{student.name}</Text><AppIcon name={active ? "check-circle" : "radio-button-unchecked"} color={active ? palette.accent : palette.muted} size={19} /></Pressable>; })}</ScrollView> : <Text style={[styles.noStudents, { color: palette.muted }]}>No connected {noun}s yet.</Text>}<View style={styles.confirmActions}><Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.confirmSecondary, { borderColor: palette.border, opacity: pressed ? .72 : 1 }]}><Text style={[styles.confirmSecondaryText, { color: palette.text }]}>Cancel</Text></Pressable><Pressable accessibilityRole="button" disabled={!draftIds.length} onPress={() => onApply(draftIds)} style={({ pressed }) => [styles.confirmPrimary, { backgroundColor: palette.accent, opacity: !draftIds.length || pressed ? .55 : 1 }]}><Text style={styles.confirmPrimaryText}>Show selected ({draftIds.length})</Text></Pressable></View></View></View></Modal>;
}

function WeeklyRoutineBoard({ events, days, onAdd, onEdit }: { events: ScheduleItem[]; days: readonly { short: string; label: string; weekday: number }[]; onAdd: (weekday: number) => void; onEdit: (event: ScheduleItem) => void }) { const palette = useStuTorPalette(); return <><SectionTitle eyebrow="Tutor-managed · weekly order" title="Weekly routine slots" /><Text style={[styles.sharedRule, { color: palette.muted }]}>Edit a routine from its slot, or add another weekly activity for the selected learner.</Text><View style={styles.weeklyGrid}>{days.map((day) => { const dayEvents = events.filter((event) => (event.recurrenceWeekday ?? weekdayForDateKey(event.dateKey)) === day.weekday); return <Card key={day.short} style={styles.weeklySlot}><View style={styles.slotHead}><Text style={[styles.slotDay, { color: palette.text }]}>{day.short}</Text><IconButton icon="add" label={`Add ${day.label} routine`} onPress={() => onAdd(day.weekday)} /></View>{dayEvents.length ? <View style={styles.slotEvents}>{dayEvents.map((event) => <Pressable key={event.id} accessibilityRole="button" accessibilityLabel={`Edit ${event.title} on ${day.label}`} onPress={() => onEdit(event)} style={({ pressed }) => [styles.slotEvent, { backgroundColor: CALENDAR_TAGS[event.tag].soft, opacity: pressed ? .72 : 1 }]}><Text numberOfLines={1} style={[styles.slotTime, { color: scheduleTagSurfaceText(palette, event.tag) }]}>{event.time}</Text><Text numberOfLines={2} style={[styles.slotTitle, { color: scheduleTagSurfaceText(palette, event.tag) }]}>{event.title}</Text></Pressable>)}</View> : <Pressable onPress={() => onAdd(day.weekday)} style={({ pressed }) => [styles.emptySlot, { borderColor: palette.border, opacity: pressed ? .7 : 1 }]}><AppIcon name="add" color={palette.accent} size={16} /><Text style={[styles.emptySlotText, { color: palette.muted }]}>Add routine</Text></Pressable>}</Card>; })}</View></>; }

function CarryConfirmModal({ visible, monthLabel, routineCount, onClose, onConfirm }: { visible: boolean; monthLabel: string; routineCount: number; onClose: () => void; onConfirm: () => void }) { const palette = useStuTorPalette(); const tabletModal = useTabletModal(); return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}><View style={styles.confirmBackdrop}><View style={[styles.confirmCard, tabletModal && styles.confirmCardWide, { backgroundColor: palette.card, borderColor: palette.border }]}><View style={styles.modalHead}><View><Text style={[styles.modalTitle, { color: palette.text }]}>Use routine next month?</Text><Text style={[styles.modalHint, { color: palette.muted }]}>{monthLabel} · {routineCount} routine{routineCount === 1 ? "" : "s"} ready</Text></View><IconButton icon="close" label="Close confirmation" onPress={onClose} /></View><Text style={[styles.confirmText, { color: palette.muted }]}>StuTor will add only missing routines to the next month. Anything already saved there—including your edits—will stay untouched. You can confirm this action once for {monthLabel}.</Text><View style={styles.confirmActions}><Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.confirmSecondary, { borderColor: palette.border, opacity: pressed ? .72 : 1 }]}><Text style={[styles.confirmSecondaryText, { color: palette.text }]}>Not now</Text></Pressable><Pressable accessibilityRole="button" onPress={onConfirm} style={({ pressed }) => [styles.confirmPrimary, { backgroundColor: palette.accent, opacity: pressed ? .78 : 1 }]}><Text style={styles.confirmPrimaryText}>Confirm once</Text></Pressable></View></View></View></Modal>; }

function QuickTimePresets({ onChoose }: { onChoose: (time: string) => void }) { const palette = useStuTorPalette(); return <><SectionTitle eyebrow="For tutors and students" title="Quick time presets" /><Card style={styles.monthCard}><Text style={[styles.monthHint, { color: palette.muted }]}>Tap a time to start a personal activity for the selected date, or use the alarm-style selector in the editor.</Text><View style={styles.tags}>{QUICK_TIME_PRESETS.map((preset) => <Pressable key={preset} accessibilityRole="button" accessibilityLabel={`Add activity at ${preset}`} onPress={() => onChoose(preset)} style={({ pressed }) => [styles.tagChoice, { backgroundColor: palette.accentSoft, borderColor: palette.border, opacity: pressed ? .72 : 1 }]}><AppIcon name="schedule" color={palette.accent} size={14} /><Text style={[styles.tagChoiceText, { color: palette.text }]}>{preset}</Text></Pressable>)}</View></Card></>; }

function agendaDayTileTone(palette: StuTorPalette, index: number) { const tileColors = [palette.accent, palette.accent2, palette.success, palette.warning, palette.accent2, palette.accent, palette.success]; return { backgroundColor: tileColors[index % tileColors.length], color: palette.dark ? palette.background : palette.card }; }

function WeekAgenda({ dateKeys, days, events, label, todayKey, now, onToday, onPrevious, onNext, onOpenDay }: { dateKeys: string[]; days: readonly { short: string; label: string; weekday: number }[]; events: ScheduleItem[]; label: string; todayKey: string; now: Date; onToday: () => void; onPrevious: () => void; onNext: () => void; onOpenDay: (dateKey: string) => void }) {
  const palette = useStuTorPalette();
  return <><SectionTitle eyebrow={`${days[0]?.label}–${days[6]?.label} view`} title="Week at a glance" /><Card style={styles.monthCard}><View style={styles.monthHead}><IconButton icon="chevron-left" label="Previous week" onPress={onPrevious} /><View style={styles.monthTitleWrap}><Text style={[styles.monthTitle, { color: palette.text }]}>{label}</Text>{dateKeys.includes(todayKey) ? <View style={[styles.todayPill, { backgroundColor: palette.accentSoft }]}><Text style={[styles.todayPillText, { color: palette.accent }]}>CURRENT WEEK</Text></View> : <Pressable accessibilityRole="button" accessibilityLabel="Jump to today" onPress={onToday} style={[styles.todayJump, { backgroundColor: palette.accent }]}><Text style={styles.todayJumpText}>TODAY</Text></Pressable>}</View><IconButton icon="chevron-right" label="Next week" onPress={onNext} /></View><View style={styles.list}>{dateKeys.map((dateKey, index) => { const activities = events.filter((event) => occursOnDate(event, dateKey)); const calendarDay = days[index]; const tileTone = agendaDayTileTone(palette, index); const isToday = dateKey === todayKey; const hasTasks = activities.length > 0; const activeTask = activities.some((event) => isCalendarActivityActive({ date: dateKey, time: event.time }, now)); const firstTag = hasTasks ? CALENDAR_TAGS[activities[0].tag] : undefined; const tagSurfaceText = hasTasks ? scheduleTagSurfaceText(palette, activities[0].tag) : palette.text; const description = activeTask ? "Active now · silent reminder remains for one hour" : activities.length === 1 ? "1 task scheduled · tap to view" : `${activities.length} tasks scheduled · tap to view`; return <Pressable key={dateKey} accessibilityRole="button" accessibilityLabel={hasTasks ? `Open ${calendarDay.label}, ${activities.length} tasks scheduled` : `Add activity for ${calendarDay.label}`} onPress={() => onOpenDay(dateKey)} style={({ pressed }) => ({ opacity: pressed ? .72 : 1 })}><View style={[styles.agendaDay, isToday ? { borderWidth: 2, borderColor: palette.accent, backgroundColor: palette.accentSoft } : null, { backgroundColor: isToday ? palette.accentSoft : hasTasks ? firstTag?.soft || palette.accentSoft : index % 2 ? palette.card : palette.cardAlt }]}><View style={[styles.agendaDate, { backgroundColor: isToday ? palette.accent : tileTone.backgroundColor }]}><Text style={[styles.eventDate, { color: isToday ? "#FFFFFF" : tileTone.color }]}>{calendarDay.short}</Text><Text style={[styles.timeText, { color: isToday ? "#FFFFFF" : tileTone.color }]}>{dateKey.slice(8)}</Text>{isToday ? <Text style={styles.todayAgendaLabel}>TODAY</Text> : null}</View>{hasTasks ? <View style={styles.eventCopy}><View style={styles.agendaTitleLine}><View style={[styles.agendaTagDot, { backgroundColor: firstTag?.color }]} /><Text numberOfLines={1} style={[styles.eventTitle, { color: tagSurfaceText }]}>{activities.map((activity) => activity.title).join(" · ")}</Text></View><Text numberOfLines={2} style={[styles.eventMeta, { color: tagSurfaceText, opacity: activeTask ? .9 : .72 }]}>{description}</Text></View> : <View style={styles.emptyAgendaSpace} />}{hasTasks ? <View style={[styles.agendaChevron, { backgroundColor: firstTag?.soft }]}><AppIcon name={activeTask ? "event-available" : "chevron-right"} color={firstTag?.color || palette.accent} size={18} /></View> : <View style={[styles.agendaChevron, { backgroundColor: palette.cardAlt }]}><AppIcon name="add" color={tileTone.backgroundColor} size={18} /></View>}</View></Pressable>; })}</View></Card></>;
}

function EventCard({ event, index, owner = false, onEdit, onDelete, onOpen }: { event: ScheduleItem; index: number; owner?: boolean; onEdit?: () => void; onDelete?: () => void; onOpen?: () => void }) {
  const palette = useStuTorPalette(); const style = CALENDAR_TAGS[event.tag]; const tagSurfaceText = scheduleTagSurfaceText(palette, event.tag); const weekdayLabel = new Date(`${event.dateKey}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" }); const tutorRoutine = isTutorRoutine(event);
  const content = <Card index={index} style={[styles.event, tutorRoutine ? { borderColor: palette.accent2, borderWidth: 2, backgroundColor: `${palette.accent2}12` } : null]}><View style={[styles.eventTime, { backgroundColor: tutorRoutine ? `${palette.accent2}33` : style.soft }]}><Text style={[styles.eventDate, { color: tutorRoutine ? palette.accent2 : tagSurfaceText }]}>{weekdayLabel}</Text><Text style={[styles.eventDate, { color: tutorRoutine ? palette.accent2 : tagSurfaceText }]}>{event.dateKey}</Text><Text style={[styles.timeText, { color: tutorRoutine ? palette.accent2 : tagSurfaceText }]}>{event.time}</Text></View><View style={styles.eventCopy}><View style={styles.eventLine}><Text style={[styles.eventTitle, { color: palette.text }]}>{event.title}</Text>{tutorRoutine ? <View style={[styles.tagPill, { backgroundColor: `${palette.accent2}33`, flexDirection: "row", alignItems: "center", gap: 3 }]}><AppIcon name="event-available" color={palette.accent2} size={11} /><Text style={[styles.tagText, { color: palette.accent2 }]}>TUTOR ROUTINE</Text></View> : <View style={[styles.tagPill, { backgroundColor: style.soft }]}><Text style={[styles.tagText, { color: tagSurfaceText }]}>{style.label}</Text></View>}</View><Text style={[styles.eventMeta, { color: palette.muted }]}>{event.recurrence === "weekly" ? "Weekly tuition routine" : event.scope === "shared" ? "Tuition · shared student schedule" : "Private activity"} · {calendarRoomLabel(event.scope, event.room)}</Text></View>{owner ? <View style={styles.ownerActions}><IconButton icon="edit-square" label="Edit event" onPress={onEdit!} /><IconButton icon="delete-outline" label="Delete event" onPress={onDelete!} /></View> : null}</Card>;
  return owner || !onOpen ? <View>{content}</View> : <Pressable onPress={onOpen} style={({ pressed }) => ({ opacity: pressed ? .74 : 1 })}>{content}</Pressable>;
}
function Empty({ text, onPress }: { text: string; onPress?: () => void }) { const palette = useStuTorPalette(); return <Pressable disabled={!onPress} onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? .7 : 1 })}><Card style={styles.empty}><AppIcon name="event-available" color={palette.accent} /><Text style={[styles.emptyText, { color: palette.muted }]}>{text}</Text>{onPress ? <AppIcon name="add" color={palette.accent} /> : null}</Card></Pressable>; }

function useTabletModal() {
  const { width, height } = useWindowDimensions();
  const layout = getResponsiveLayout(width, height, Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web");
  return layout.isTablet && width >= 760;
}

function DayActivitySheet({ visible, dateLabel, dateKey, events, completedOccurrenceKeys, canEditShared, profileUniqueId, tutorStudents, selectedStudentId, onSelectStudent, onClose, onAddActivity, onAddSharedActivity, onComplete, onEdit, onDelete }: { visible: boolean; dateLabel: string; dateKey: string; events: ScheduleItem[]; completedOccurrenceKeys: string[]; canEditShared: boolean; profileUniqueId?: string; tutorStudents: Contact[]; selectedStudentId: string; onSelectStudent: (uniqueId: string) => void; onClose: () => void; onAddActivity: () => void; onAddSharedActivity: () => void; onComplete: (occurrenceKey: string) => void; onEdit: (event: ScheduleItem) => void; onDelete: (event: ScheduleItem) => void }) {
  const palette = useStuTorPalette(); const tabletModal = useTabletModal(); const insets = useSafeAreaInsets();
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><View style={[styles.backdrop, tabletModal && styles.backdropWide, { paddingTop: insets.top + 10, paddingBottom: Math.max(insets.bottom, 10) }]}><View style={[styles.activitySheet, tabletModal && styles.activitySheetWide, { backgroundColor: palette.card }]}><View style={styles.modalHead}><View><Text style={[styles.modalTitle, { color: palette.text }]}>Day activity</Text><Text style={[styles.modalHint, { color: palette.muted }]}>{dateLabel}</Text></View><IconButton icon="close" label="Close day activity" onPress={onClose} /></View>{canEditShared && tutorStudents.length ? <View style={[styles.quickRecipient, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><Text style={[styles.quickRecipientLabel, { color: palette.muted }]}>QUICK SCHEDULE RECIPIENT</Text><Text style={[styles.quickRecipientHint, { color: palette.muted }]}>Choose who should receive a new routine for this date.</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRecipientChoices}><Pressable accessibilityRole="button" accessibilityLabel="Choose own schedule for this date" onPress={() => onSelectStudent("")} style={({ pressed }) => [styles.quickRecipientChoice, { backgroundColor: !selectedStudentId ? palette.accentSoft : palette.card, borderColor: !selectedStudentId ? palette.accent : palette.border, opacity: pressed ? .72 : 1 }]}><AppIcon name="lock-outline" color={!selectedStudentId ? palette.accent : palette.muted} size={15} /><Text style={[styles.quickRecipientText, { color: !selectedStudentId ? palette.accent : palette.text }]}>Own schedule</Text></Pressable>{tutorStudents.map((student) => <Pressable key={student.uniqueId} accessibilityRole="button" accessibilityLabel={`Choose ${student.name} for this date`} onPress={() => onSelectStudent(student.uniqueId)} style={({ pressed }) => [styles.quickRecipientChoice, { backgroundColor: selectedStudentId === student.uniqueId ? palette.accentSoft : palette.card, borderColor: selectedStudentId === student.uniqueId ? palette.accent : palette.border, opacity: pressed ? .72 : 1 }]}><View style={[styles.quickRecipientAvatar, { backgroundColor: student.tint }]}><Text style={styles.quickRecipientInitial}>{student.name.slice(0, 1)}</Text></View><Text numberOfLines={1} style={[styles.quickRecipientText, { color: selectedStudentId === student.uniqueId ? palette.accent : palette.text }]}>{student.name}</Text></Pressable>)}</ScrollView></View> : null}{events.length ? <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.activityList}>{events.map((event) => { const tagStyle = CALENDAR_TAGS[event.tag]; const tagSurfaceText = scheduleTagSurfaceText(palette, event.tag); const editable = event.ownerUniqueId === profileUniqueId && (event.scope === "private" || canEditShared); const occurrenceKey = `${event.id}@${dateKey}`; const complete = completedOccurrenceKeys.includes(occurrenceKey); const tutorLabel = event.scope === "shared" ? event.tutor || "Tutor" : ""; return <View key={event.id} style={[styles.activityRow, { backgroundColor: palette.cardAlt, borderColor: complete ? palette.success : palette.border }]}><View style={[styles.activityTime, { backgroundColor: tagStyle.soft }]}><Text style={[styles.activityTimeText, { color: tagSurfaceText }]}>{event.time}</Text></View><View style={styles.activityCopy}><Text numberOfLines={2} style={[styles.activityTitle, { color: palette.text }]}>{event.title}</Text><Text style={[styles.activityMeta, { color: complete ? palette.success : palette.muted }]}>{complete ? "Completed · progress saved" : `${calendarRoomLabel(event.scope, event.room)} · ${event.scope === "shared" ? "Shared tutor activity" : "Personal activity"}`}</Text>{event.scope === "shared" ? <Text numberOfLines={2} style={[styles.activityTutor, { color: palette.accent }]}>Tutor · {tutorLabel}</Text> : null}</View><View style={activityCompletionStyles.actions}><Pressable disabled={complete} onPress={() => onComplete(occurrenceKey)} accessibilityRole="button" accessibilityLabel={complete ? `${event.title} completed` : `Mark ${event.title} complete`} style={[activityCompletionStyles.complete, { backgroundColor: complete ? palette.success : palette.accentSoft, opacity: complete ? .8 : 1 }]}><AppIcon name="check" color={complete ? "#FFFFFF" : palette.accent} size={18} /></Pressable>{editable ? <View style={styles.ownerActions}><IconButton icon="delete-outline" label={`Delete ${event.title}`} onPress={() => onDelete(event)} /><IconButton icon="edit-square" label={`Edit ${event.title}`} onPress={() => onEdit(event)} /></View> : null}</View></View>; })}</ScrollView> : <View style={styles.activityEmpty}><AppIcon name="event-note" color={palette.accent} size={28} /><Text style={[styles.emptyText, { color: palette.muted }]}>No scheduled activities for this date.</Text></View>}{canEditShared && selectedStudentId ? <PrimaryButton label={`Add ${tutorStudents.find((student) => student.uniqueId === selectedStudentId)?.name || "student"} routine`} icon="groups" onPress={onAddSharedActivity} /> : null}<PrimaryButton label="Add personal activity" icon="add" onPress={onAddActivity} /></View></View></Modal>;
}
function AlarmTimePicker({ visible, time, onClose, onSelect }: { visible: boolean; time: string; onClose: () => void; onSelect: (time: string) => void }) {
  const palette = useStuTorPalette();
  const tabletModal = useTabletModal();
  const [hour, setHour] = useState(8);
  const [minute, setMinute] = useState(0);
  const [meridiem, setMeridiem] = useState<"AM" | "PM">("AM");
  useEffect(() => { if (visible) { const parts = clockTimeParts(time); setHour(parts.hour); setMinute(parts.minute); setMeridiem(parts.meridiem); } }, [time, visible]);
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><View style={[styles.backdrop, tabletModal && styles.backdropWide]}><View style={[styles.clockSheet, tabletModal && styles.clockSheetWide, { backgroundColor: palette.card }]}><View style={styles.modalHead}><View><Text style={[styles.modalTitle, { color: palette.text }]}>Set start time</Text><Text style={[styles.modalHint, { color: palette.muted }]}>Scroll the wheels to use your phone’s local clock.</Text></View><IconButton icon="close" label="Close time picker" onPress={onClose} /></View><View style={[styles.clockPreview, { backgroundColor: palette.accentSoft }]}><Text style={[styles.clockPreviewText, { color: palette.text }]}>{formatClockTime(hour, minute, meridiem)}</Text></View><View style={styles.wheelLabels}><Label text="HOUR" /><Label text="MINUTE" /><Label text="AM / PM" /></View><View style={styles.wheelRow}><WheelColumn values={HOUR_VALUES} selected={String(hour)} onChange={(value) => setHour(Number(value))} /><WheelColumn values={MINUTE_VALUES} selected={String(minute).padStart(2, "0")} onChange={(value) => setMinute(Number(value))} /><WheelColumn values={MERIDIEM_VALUES} selected={meridiem} onChange={(value) => setMeridiem(value as "AM" | "PM")} /></View><Text style={[styles.wheelHint, { color: palette.muted }]}>The center value is selected. Slide each column up or down.</Text><PrimaryButton label={`Use ${formatClockTime(hour, minute, meridiem)}`} icon="check" onPress={() => onSelect(formatClockTime(hour, minute, meridiem))} /></View></View></Modal>;
}

function WheelColumn({ values, selected, onChange }: { values: string[]; selected: string; onChange: (value: string) => void }) {
  const palette = useStuTorPalette();
  const selectedIndex = Math.max(values.indexOf(selected), 0);
  const listRef = useRef<FlatList<string>>(null);
  const lastCenteredIndex = useRef(selectedIndex);
  useEffect(() => {
    if (selectedIndex === lastCenteredIndex.current) return;
    lastCenteredIndex.current = selectedIndex;
    listRef.current?.scrollToOffset({ offset: selectedIndex * WHEEL_ITEM_HEIGHT, animated: false });
  }, [selectedIndex]);
  const changeFromOffset = (offset: number) => { const centeredIndex = Math.min(values.length - 1, Math.max(0, Math.round(offset / WHEEL_ITEM_HEIGHT))); if (centeredIndex !== lastCenteredIndex.current) { lastCenteredIndex.current = centeredIndex; onChange(values[centeredIndex]); } };
  const selectIndex = (index: number) => { const safeIndex = Math.min(values.length - 1, Math.max(0, index)); lastCenteredIndex.current = safeIndex; onChange(values[safeIndex]); listRef.current?.scrollToOffset({ offset: safeIndex * WHEEL_ITEM_HEIGHT, animated: true }); };
  return <View style={[styles.wheelColumn, { backgroundColor: palette.cardAlt }]}><FlatList ref={listRef} data={values} keyExtractor={(value) => value} initialScrollIndex={selectedIndex} getItemLayout={(_, index) => ({ length: WHEEL_ITEM_HEIGHT, offset: WHEEL_ITEM_HEIGHT * index, index })} showsVerticalScrollIndicator={false} snapToInterval={WHEEL_ITEM_HEIGHT} snapToAlignment="start" decelerationRate="fast" disableIntervalMomentum scrollEventThrottle={16} onScroll={(event) => changeFromOffset(event.nativeEvent.contentOffset.y)} onScrollEndDrag={(event) => changeFromOffset(event.nativeEvent.contentOffset.y)} onMomentumScrollEnd={(event) => changeFromOffset(event.nativeEvent.contentOffset.y)} contentContainerStyle={styles.wheelContent} renderItem={({ item, index }) => <Pressable accessibilityRole="button" accessibilityLabel={`Select ${item}`} onPress={() => selectIndex(index)} style={styles.wheelItem}><Text style={[styles.wheelItemText, { color: item === selected ? palette.text : palette.muted, opacity: item === selected ? 1 : .52 }]}>{item}</Text></Pressable>} /><View pointerEvents="none" style={[styles.wheelSelection, { borderColor: palette.accent }]} /></View>;
}

function EventEditor({ visible, editing, isTutor, connectedStudents, sharedWithUniqueId, title, setTitle, date, setDate, time, setTime, room, setRoom, kind, setKind, tag, setTag, scope, setScope, reminder, setReminder, recurrence, setRecurrence, error, onSelectStudent, onClose, onSave, onDelete }: { visible: boolean; editing: boolean; isTutor: boolean; connectedStudents: Contact[]; sharedWithUniqueId: string; title: string; setTitle: (value: string) => void; date: string; setDate: (value: string) => void; time: string; setTime: (value: string) => void; room: string; setRoom: (value: string) => void; kind: Kind; setKind: (value: Kind) => void; tag: CalendarTag; setTag: (value: CalendarTag) => void; scope: Scope; setScope: (value: Scope) => void; reminder: string; setReminder: (value: string) => void; recurrence: CalendarRecurrence; setRecurrence: (value: CalendarRecurrence) => void; error: string; onSelectStudent: (uniqueId: string) => void; onClose: () => void; onSave: () => void; onDelete?: () => void }) {
  const palette = useStuTorPalette();
  const tabletModal = useTabletModal();
  const [clockOpen, setClockOpen] = useState(false);
  const selectedStudent = connectedStudents.find((student) => student.uniqueId === sharedWithUniqueId);
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><KeyboardAvoidingView style={[styles.backdrop, tabletModal && styles.backdropWide]} behavior={Platform.OS === "ios" ? "padding" : "height"}><ScrollView style={[styles.modalScroll, tabletModal && styles.modalScrollWide]} contentContainerStyle={[styles.modal, tabletModal && styles.modalWide, { backgroundColor: palette.card }]} scrollEnabled showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"><View style={styles.modalHead}><View><Text style={[styles.modalTitle, { color: palette.text }]}>{editing ? "Edit calendar activity" : scope === "shared" ? "New shared routine" : "New personal activity"}</Text><Text style={[styles.modalHint, { color: palette.muted }]}>{scope === "shared" ? "Only the tutor can edit this shared student routine." : "Choose a time and a color tag for your calendar."}</Text></View><IconButton icon="close" label="Close editor" onPress={onClose} /></View>{isTutor ? <View style={[styles.recipientPreview, { backgroundColor: scope === "shared" ? palette.accentSoft : palette.cardAlt, borderColor: scope === "shared" ? palette.accent : palette.border }]}><View style={[styles.recipientIcon, { backgroundColor: scope === "shared" ? palette.accent : palette.border }]}><AppIcon name={scope === "shared" ? "groups" : "lock-outline"} color={scope === "shared" ? "#FFFFFF" : palette.muted} size={17} /></View><View style={styles.recipientCopy}><Text style={[styles.recipientLabel, { color: palette.muted }]}>SCHEDULE RECIPIENT</Text><Text style={[styles.recipientName, { color: palette.text }]}>{scope === "shared" ? selectedStudent?.name || "No student selected" : selectedStudent ? `Own schedule · ${selectedStudent.name} is not included` : "Own schedule"}</Text><Text style={[styles.recipientHint, { color: palette.muted }]}>{scope === "shared" ? selectedStudent ? "This tuition routine will appear in this student’s schedule." : "Choose a student below before saving a shared routine." : "Private activity. Choose Student shared to send it to a learner."}</Text></View></View> : null}{error ? <View style={styles.formError}><AppIcon name="error-outline" color="#B91C1C" size={17} /><Text style={styles.formErrorText}>{error}</Text></View> : null}<TextInput value={title} onChangeText={setTitle} placeholder="Activity title" placeholderTextColor={palette.muted} style={[styles.input, tabletModal && styles.inputTablet, { backgroundColor: palette.cardAlt, borderColor: palette.border, color: palette.text }]} /><View style={styles.split}><TextInput value={date} onChangeText={setDate} placeholder="2026-09-12" placeholderTextColor={palette.muted} style={[styles.input, styles.inputTablet, styles.flex, { backgroundColor: palette.cardAlt, borderColor: palette.border, color: palette.text }]} /><Pressable accessibilityRole="button" accessibilityLabel="Choose activity start time" onPress={() => setClockOpen(true)} style={({ pressed }) => [styles.clockInput, tabletModal && styles.clockInputTablet, { backgroundColor: palette.cardAlt, borderColor: palette.border, opacity: pressed ? .72 : 1 }]}><AppIcon name="schedule" color={palette.accent} size={18} /><Text style={[styles.clockInputText, { color: time ? palette.text : palette.muted }]}>{time || "Select time"}</Text><AppIcon name="chevron-right" color={palette.muted} size={17} /></Pressable></View><TextInput value={room} onChangeText={setRoom} placeholder="Location or online room" placeholderTextColor={palette.muted} style={[styles.input, tabletModal && styles.inputTablet, { backgroundColor: palette.cardAlt, borderColor: palette.border, color: palette.text }]} /><Label text="ACTIVITY TYPE" /><View style={[styles.options, tabletModal && styles.optionsTablet]}><Option compact={tabletModal} active={kind === "routine"} label="Routine" icon="event-repeat" onPress={() => setKind("routine")} /><Option compact={tabletModal} active={kind === "exam"} label="Exam" icon="assignment" onPress={() => { setKind("exam"); setTag("exam"); }} /></View><Label text="PERSONAL COLOR TAG" /><View style={styles.tags}>{(Object.keys(CALENDAR_TAGS) as CalendarTag[]).map((choice) => <Pressable key={choice} onPress={() => setTag(choice)} style={({ pressed }) => [styles.tagChoice, tabletModal && styles.tagChoiceTablet, { backgroundColor: tag === choice ? CALENDAR_TAGS[choice].soft : palette.cardAlt, borderColor: tag === choice ? CALENDAR_TAGS[choice].color : palette.border, opacity: pressed ? .72 : 1 }]}><View style={[styles.dot, { backgroundColor: CALENDAR_TAGS[choice].color }]} /><Text style={[styles.tagChoiceText, { color: tag === choice ? CALENDAR_TAGS[choice].color : palette.text }]}>{CALENDAR_TAGS[choice].label}</Text></Pressable>)}</View>{isTutor ? <><Label text="CALENDAR ACCESS" /><View style={[styles.options, tabletModal && styles.optionsTablet]}><Option compact={tabletModal} active={scope === "private"} label="Private" icon="lock-outline" onPress={() => setScope("private")} /><Option compact={tabletModal} active={scope === "shared"} label="Student shared" icon="groups" onPress={() => setScope("shared")} /></View>{scope === "shared" ? <><Label text="RECIPIENT STUDENT" /><View style={styles.editorStudents}>{connectedStudents.map((student) => <Pressable key={student.uniqueId} onPress={() => onSelectStudent(student.uniqueId)} style={({ pressed }) => [styles.editorStudent, { backgroundColor: sharedWithUniqueId === student.uniqueId ? palette.accentSoft : palette.cardAlt, borderColor: sharedWithUniqueId === student.uniqueId ? palette.accent : palette.border, opacity: pressed ? .72 : 1 }]}><Text numberOfLines={1} style={[styles.editorStudentText, { color: sharedWithUniqueId === student.uniqueId ? palette.accent : palette.text }]}>{student.name}</Text></Pressable>)}</View>{!connectedStudents.length ? <Text style={[styles.noStudents, { color: palette.muted }]}>Connect with a student before creating a shared routine.</Text> : null}<Text style={[styles.authenticityHint, { color: palette.muted }]}>Students can view this calendar but cannot modify it.</Text><Label text="REPEAT" /><Text style={[styles.recurrenceHint, { color: palette.muted }]}>Choose a single activity or repeat it every week for this calendar month.</Text><View style={[styles.options, tabletModal && styles.optionsTablet]}><Option compact={tabletModal} active={recurrence === "none"} label="Once" icon="event" onPress={() => setRecurrence("none")} /><Option compact={tabletModal} active={recurrence === "weekly"} label="Weekly · 1 month" icon="repeat" onPress={() => setRecurrence("weekly")} /></View></> : null}</> : <View style={[styles.studentReadonly, { backgroundColor: palette.accentSoft }]}><AppIcon name="verified-user" color={palette.accent} size={17} /><Text style={[styles.studentReadonlyText, { color: palette.text }]}>This plus action adds a private, color-tagged activity. Tutor shared routines remain read-only.</Text></View>}<Label text="REMINDER" /><Text style={[styles.reminderHint, { color: palette.muted }]}>{tag === "exam" || tag === "deadline" || tag === "class" ? "Exam, deadline, and class activities always receive an automatic alert 1 day before." : "Choose an optional reminder for this activity."}</Text><View style={[styles.options, tabletModal && styles.optionsTablet]}>{["0", "10", "30"].map((minutes) => <Option compact={tabletModal} key={minutes} active={reminder === minutes} label={minutes === "0" ? "Off" : `${minutes} min`} icon="notifications-none" onPress={() => setReminder(minutes)} />)}</View><PrimaryButton label={editing ? "Save changes" : "Save activity"} onPress={onSave} icon="check" />{onDelete ? <Pressable onPress={onDelete} style={styles.deleteButton}><AppIcon name="delete-outline" color="#DC2626" /><Text style={styles.deleteText}>Delete this activity</Text></Pressable> : null}</ScrollView></KeyboardAvoidingView><AlarmTimePicker visible={clockOpen} time={time} onClose={() => setClockOpen(false)} onSelect={(selectedTime) => { setTime(selectedTime); setClockOpen(false); }} /></Modal>;
}

function Option({ active, label, icon, compact = false, onPress }: { active: boolean; label: string; icon: React.ComponentProps<typeof AppIcon>["name"]; compact?: boolean; onPress: () => void }) { const palette = useStuTorPalette(); return <Pressable onPress={onPress} style={({ pressed }) => [styles.option, compact && styles.optionTablet, { backgroundColor: active ? palette.accentSoft : palette.cardAlt, borderColor: active ? palette.accent : palette.border, opacity: pressed ? .72 : 1 }]}><AppIcon name={icon} color={active ? palette.accent : palette.muted} size={16} /><Text style={[styles.optionText, { color: active ? palette.accent : palette.text }]}>{label}</Text></Pressable>; }
function Label({ text }: { text: string }) { const palette = useStuTorPalette(); return <Text style={[styles.label, { color: palette.muted }]}>{text}</Text>; }

const activityCompletionStyles = StyleSheet.create({
  actions: { flexDirection: "row", alignItems: "center", gap: 5 },
  complete: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" },
});

const wheelStyles = StyleSheet.create({
  wheelLabels: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14 },
  wheelRow: { flexDirection: "row", gap: 9 },
  wheelColumn: { flex: 1, height: 168, borderRadius: 16, overflow: "hidden", position: "relative" },
  wheelContent: { paddingVertical: 63 },
  wheelItem: { height: WHEEL_ITEM_HEIGHT, alignItems: "center", justifyContent: "center" },
  wheelItemText: { fontSize: 19, fontWeight: "900" },
  wheelSelection: { position: "absolute", top: 63, left: 5, right: 5, height: WHEEL_ITEM_HEIGHT, borderWidth: 1, borderRadius: 11 },
  wheelHint: { fontSize: 11, lineHeight: 15, textAlign: "center", fontWeight: "600" },
});

const styles = StyleSheet.create({

  filterSection: { gap: 7, marginTop: 4 },
  filterEyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: .8 },
  filterRow: { gap: 8, paddingRight: 10 },
  filterChip: { minHeight: 36, borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  filterChipAccent: { width: 7, height: 7, borderRadius: 4 }, calendarLinkCard: { minHeight: 72, borderWidth: 1, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 10, padding: 13 }, calendarLinkIcon: { width: 40, height: 40, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  tagLegend: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10, paddingHorizontal: 4 },
  tagLegendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  tagLegendDot: { width: 8, height: 8, borderRadius: 4 },
  tagLegendText: { fontSize: 10, fontWeight: "800" },
  filterChipText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  sharedCarousel: { borderWidth: 1, padding: 13, gap: 10 },
  sharedCarouselHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  sharedCarouselIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  sharedCarouselCopy: { flex: 1, gap: 3 },
  sharedCarouselEyebrow: { fontSize: 9, letterSpacing: 1, fontWeight: "900" },
  sharedCarouselTitle: { fontSize: 14, fontWeight: "900" },
  sharedCarouselMeta: { fontSize: 11, lineHeight: 15, fontWeight: "600" },
  sharedCarouselActions: { flexDirection: "row", gap: 5 },
  sharedSwipeHint: { fontSize: 10, textAlign: "center", fontWeight: "700" },
  carouselDots: { flexDirection: "row", justifyContent: "center", gap: 5 },
  carouselDot: { width: 6, height: 6, borderRadius: 3 },
  confirmBackdrop: { flex: 1, justifyContent: "center", padding: 20, backgroundColor: "#00000088" },
  confirmCard: { borderWidth: 1, borderRadius: 24, padding: 20, gap: 16 }, confirmCardWide: { width: "100%", maxWidth: 560 }, backdropWide: { justifyContent: "center", alignItems: "center", paddingHorizontal: 24, paddingVertical: 10 }, modalScroll: { width: "100%", maxHeight: "92%" }, modalScrollWide: { width: "92%", maxWidth: 980, maxHeight: "90%", alignSelf: "center", borderRadius: 26 }, modalWide: { width: "100%", alignSelf: "center", borderRadius: 26, padding: 18, gap: 8 },
  confirmText: { fontSize: 13, lineHeight: 19, fontWeight: "600" },
  confirmActions: { flexDirection: "row", gap: 9 },
  confirmSecondary: { flex: 1, minHeight: 46, borderWidth: 1, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  confirmSecondaryText: { fontSize: 13, fontWeight: "900" },
  confirmPrimary: { flex: 1, minHeight: 46, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  confirmPrimaryText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  carryCard: { borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 10, padding: 13 },
  carryIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  carryCopy: { flex: 1, gap: 3 },
  carryTitle: { fontSize: 13, fontWeight: "900" },
  carryHint: { fontSize: 10, lineHeight: 14, fontWeight: "600" },
  carryAction: { borderRadius: 11, paddingHorizontal: 10, minHeight: 37, justifyContent: "center" },
  carryActionText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900", textAlign: "center" },

  ...wheelStyles,
  scroll: { padding: 20, paddingTop: 15, paddingBottom: 20, gap: 18 }, header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, headerActions: { flexDirection: "row", alignItems: "center", gap: 8 }, kicker: { fontSize: 10, letterSpacing: 1.1, fontWeight: "900" }, title: { fontSize: 29, lineHeight: 34, fontWeight: "900", letterSpacing: -.8, marginTop: 2 }, intro: { flexDirection: "row", alignItems: "center", gap: 12, padding: 15 }, introIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" }, introCopy: { flex: 1, gap: 3 }, introTitle: { fontSize: 15, fontWeight: "900" }, introText: { fontSize: 11, lineHeight: 16, fontWeight: "600" }, studentCard: { gap: 13, padding: 15 }, studentHeaderActions: { flexDirection: "row", alignItems: "center", gap: 5 }, audienceCard: { gap: 12, padding: 13 }, clearSelection: { minHeight: 30, borderRadius: 10, borderWidth: 1, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 3 }, clearSelectionText: { fontSize: 10, fontWeight: "900" }, audienceHeading: { flexDirection: "row", gap: 10, alignItems: "center" }, audienceChoices: { gap: 7, paddingRight: 6 }, audienceChoice: { minWidth: 112, minHeight: 46, borderRadius: 14, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 7, justifyContent: "center", gap: 2 }, audienceChoiceText: { fontSize: 11, fontWeight: "900" }, audienceChoiceHint: { fontSize: 9, fontWeight: "700" }, studentHeading: { flexDirection: "row", gap: 10, alignItems: "center" }, selectorIcon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" }, selectorTitle: { fontSize: 14, fontWeight: "900" }, selectorHint: { fontSize: 10, lineHeight: 14, fontWeight: "600" }, studentChoices: { gap: 7 }, studentChoice: { minHeight: 54, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 9 }, studentAvatar: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" }, studentInitial: { color: "#FFFFFF", fontWeight: "900", fontSize: 13 }, studentChoiceCopy: { flex: 1 }, studentName: { fontSize: 12, fontWeight: "900" }, studentId: { fontSize: 10, marginTop: 2, fontWeight: "700" }, noStudents: { fontSize: 11, lineHeight: 16, fontWeight: "600" }, saveNotice: { minHeight: 42, padding: 10, borderRadius: 14, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 7 }, saveText: { flex: 1, fontSize: 12, fontWeight: "800" }, monthCard: { gap: 10, padding: 13 }, monthHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, monthTitleWrap: { alignItems: "center", gap: 3 }, todayPill: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 }, todayPillText: { fontSize: 9, fontWeight: "900", letterSpacing: .8 }, todayJump: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }, todayJumpText: { color: "#FFFFFF", fontSize: 9, fontWeight: "900", letterSpacing: .8 }, todayCellLabel: { fontSize: 7, fontWeight: "900", letterSpacing: .4 }, todayAgendaLabel: { fontSize: 7, fontWeight: "900", marginTop: 1 }, monthTitle: { fontSize: 15, fontWeight: "900" }, weekNames: { flexDirection: "row" }, weekName: { width: "14.285%", textAlign: "center", fontSize: 9, fontWeight: "900" }, grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 6 }, dayCell: { width: "13%", height: 44, alignItems: "center", justifyContent: "center", borderRadius: 11, gap: 3, borderWidth: 1, borderColor: "transparent" }, busyDayCell: { height: 70 }, dayNumber: { fontSize: 12, fontWeight: "800" }, dots: { flexDirection: "row", gap: 2, height: 4 }, dot: { width: 4, height: 4, borderRadius: 2 }, dayTaskMarks: { width: "100%", minHeight: 16, maxHeight: 18, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 2, paddingHorizontal: 2 }, dayTaskMark: { width: "23%", height: 6, borderRadius: 3 }, dayOverflow: { fontSize: 8, fontWeight: "900", marginLeft: 1 }, monthHint: { fontSize: 10, fontWeight: "600", textAlign: "center" }, actionText: { fontSize: 13, fontWeight: "900" }, list: { gap: 10 }, sharedRule: { marginTop: -10, fontSize: 11, lineHeight: 16, fontWeight: "600" }, recurrenceHint: { fontSize: 10, lineHeight: 14, fontWeight: "600", marginTop: -5 }, event: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 }, eventTime: { width: 72, minHeight: 58, borderRadius: 15, alignItems: "center", justifyContent: "center", padding: 5 }, eventDate: { fontSize: 9, fontWeight: "900", textAlign: "center" }, timeText: { fontSize: 12, fontWeight: "900", marginTop: 3 }, eventCopy: { flex: 1, gap: 4 }, eventLine: { flexDirection: "row", gap: 6, flexWrap: "wrap", alignItems: "center" }, eventTitle: { fontSize: 14, fontWeight: "900" }, tagPill: { borderRadius: 7, paddingHorizontal: 6, paddingVertical: 3 }, tagText: { fontSize: 8, fontWeight: "900" }, eventMeta: { fontSize: 11, lineHeight: 15, fontWeight: "600" }, ownerActions: { gap: 4 }, empty: { flexDirection: "row", alignItems: "center", gap: 10, padding: 15 }, emptyText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "600" }, agendaDay: { minHeight: 72, borderRadius: 17, padding: 9, flexDirection: "row", alignItems: "center", gap: 10 }, agendaDate: { width: 52, minHeight: 52, borderRadius: 13, alignItems: "center", justifyContent: "center", padding: 4 }, agendaTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 }, agendaTagDot: { width: 8, height: 8, borderRadius: 4 }, agendaChevron: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" }, emptyAgendaSpace: { flex: 1 }, weeklyGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 }, weeklySlot: { width: "48.5%", minHeight: 130, padding: 11, gap: 9 }, slotHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, slotDay: { fontSize: 13, fontWeight: "900" }, slotEvents: { gap: 5 }, slotEvent: { padding: 7, borderRadius: 10, gap: 2 }, slotTime: { fontSize: 9, fontWeight: "900" }, slotTitle: { fontSize: 10, lineHeight: 13, fontWeight: "800" }, emptySlot: { minHeight: 56, borderWidth: 1, borderStyle: "dashed", borderRadius: 10, alignItems: "center", justifyContent: "center", gap: 3 }, emptySlotText: { fontSize: 10, fontWeight: "800" }, backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000066" }, modal: { padding: 20, borderTopLeftRadius: 28, borderTopRightRadius: 28, gap: 11 }, activitySheet: { maxHeight: "80%", minHeight: 240, padding: 20, borderTopLeftRadius: 28, borderTopRightRadius: 28, gap: 14 }, activitySheetWide: { width: "100%", maxWidth: 720, maxHeight: "90%", minHeight: 260, borderRadius: 26, borderWidth: 1 }, clockSheet: { padding: 20, borderTopLeftRadius: 28, borderTopRightRadius: 28, gap: 11 }, clockSheetWide: { width: "100%", maxWidth: 560, maxHeight: "86%", borderRadius: 26, borderWidth: 1 }, modalHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }, modalTitle: { fontSize: 20, fontWeight: "900" }, modalHint: { fontSize: 11, fontWeight: "600", marginTop: 2 }, quickRecipient: { borderWidth: 1, borderRadius: 15, padding: 10, gap: 5 }, quickRecipientLabel: { fontSize: 9, fontWeight: "900", letterSpacing: .8 }, quickRecipientHint: { fontSize: 10, lineHeight: 14, fontWeight: "600" }, quickRecipientChoices: { gap: 7, paddingRight: 8 }, quickRecipientChoice: { minHeight: 36, borderRadius: 11, borderWidth: 1, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", gap: 5 }, quickRecipientAvatar: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" }, quickRecipientInitial: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" }, quickRecipientText: { maxWidth: 130, fontSize: 10, fontWeight: "900" }, activityList: { gap: 9, paddingBottom: 6 }, activityRow: { padding: 10, borderRadius: 15, borderWidth: 1, flexDirection: "row", gap: 9, alignItems: "flex-start" }, activityTime: { minWidth: 65, minHeight: 42, borderRadius: 11, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 }, activityTimeText: { fontSize: 11, fontWeight: "900" }, activityTitle: { fontSize: 13, lineHeight: 17, fontWeight: "900" }, activityCopy: { flex: 1, gap: 3, paddingTop: 1 }, activityMeta: { fontSize: 10, lineHeight: 14, fontWeight: "600" }, activityTutor: { fontSize: 10, lineHeight: 14, fontWeight: "900" }, activityEmpty: { minHeight: 130, alignItems: "center", justifyContent: "center", gap: 9, paddingHorizontal: 32 }, formError: { padding: 10, borderRadius: 12, backgroundColor: "#FEF2F2", borderColor: "#FECACA", borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 7 }, formErrorText: { color: "#B91C1C", flex: 1, fontSize: 12, lineHeight: 16, fontWeight: "700" }, input: { minHeight: 50, borderRadius: 14, borderWidth: 1, paddingHorizontal: 13, fontSize: 14, fontWeight: "600" }, inputTablet: { minHeight: 42 }, split: { flexDirection: "row", gap: 8 }, flex: { flex: 1 }, clockInput: { flex: 1, minHeight: 50, borderRadius: 14, borderWidth: 1, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 6 }, clockInputTablet: { minHeight: 42 }, clockInputText: { flex: 1, fontSize: 13, fontWeight: "700" }, clockPreview: { borderRadius: 18, minHeight: 74, alignItems: "center", justifyContent: "center" }, clockPreviewText: { fontSize: 30, letterSpacing: -.5, fontWeight: "900" }, clockChoices: { gap: 8, paddingRight: 4 }, clockChoice: { width: 46, height: 46, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" }, clockChoiceText: { fontSize: 14, fontWeight: "900" }, label: { fontSize: 10, fontWeight: "900", letterSpacing: .8, marginTop: 2 }, reminderHint: { fontSize: 11, lineHeight: 16, fontWeight: "600" }, options: { flexDirection: "row", gap: 8 }, optionsTablet: { gap: 6 }, option: { flex: 1, minHeight: 43, borderRadius: 13, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 5 }, optionTablet: { minHeight: 36 }, optionText: { fontSize: 11, fontWeight: "900", textAlign: "center" }, tags: { flexDirection: "row", gap: 6, flexWrap: "wrap" }, tagChoice: { minHeight: 34, borderRadius: 10, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8 }, tagChoiceTablet: { minHeight: 30 }, tagChoiceText: { fontSize: 10, fontWeight: "900" }, editorStudents: { gap: 6 }, editorStudent: { minHeight: 38, borderRadius: 11, borderWidth: 1, paddingHorizontal: 10, justifyContent: "center" }, editorStudentText: { fontSize: 11, fontWeight: "900" }, authenticityHint: { fontSize: 10, lineHeight: 14, fontWeight: "700" }, recipientPreview: { minHeight: 64, padding: 10, borderRadius: 15, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 9 }, recipientIcon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" }, recipientCopy: { flex: 1, gap: 2 }, recipientLabel: { fontSize: 9, fontWeight: "900", letterSpacing: .8 }, recipientName: { fontSize: 14, fontWeight: "900" }, recipientHint: { fontSize: 10, lineHeight: 14, fontWeight: "600" }, studentReadonly: { padding: 10, borderRadius: 12, flexDirection: "row", gap: 7, alignItems: "flex-start" }, studentReadonlyText: { flex: 1, fontSize: 11, lineHeight: 15, fontWeight: "700" }, deleteButton: { minHeight: 44, borderRadius: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, borderWidth: 1, borderColor: "#FECACA" }, deleteText: { color: "#DC2626", fontSize: 13, fontWeight: "900" },
  scheduleSingle: { flex: 1 }, scheduleSplit: { flex: 1, flexDirection: "row", gap: 14, paddingHorizontal: 14 }, scheduleListPane: { flex: 1, minWidth: 0 }, scheduleDetailPane: { width: "40%", minWidth: 320, maxWidth: 500, marginVertical: 14, borderRadius: 22, borderWidth: 1, padding: 14, gap: 13 }, weeklySchedulePane: { overflow: "hidden" }, weeklyPaneHead: { flexDirection: "row", alignItems: "flex-start", gap: 8 }, weeklyPaneNav: { flexDirection: "row", gap: 4 }, weeklyPaneStatus: { alignItems: "flex-start" }, weeklyPaneList: { gap: 8, paddingBottom: 16 }, weeklyPaneDay: { minHeight: 68, borderRadius: 16, borderWidth: 1, padding: 9, flexDirection: "row", alignItems: "center", gap: 9 }, weeklyPaneDate: { width: 54, minHeight: 50, borderRadius: 12, alignItems: "center", justifyContent: "center", padding: 4 }, weeklyPaneDayLabel: { fontSize: 10, fontWeight: "900" }, weeklyPaneDayNumber: { fontSize: 18, fontWeight: "900", marginTop: 1 }, weeklyPaneNoPlan: { fontSize: 12, fontWeight: "900" }, weeklyPaneHint: { fontSize: 10, fontWeight: "700", marginTop: 3 }, scheduleDetailHead: { flexDirection: "row", alignItems: "flex-start", gap: 8 }, scheduleDetailCopy: { flex: 1, gap: 3 }, scheduleDetailTitle: { fontSize: 20, lineHeight: 25, fontWeight: "900" }, scheduleDetailHint: { fontSize: 11, lineHeight: 15, fontWeight: "600" }, scheduleDetailList: { gap: 9, paddingBottom: 16 }, scheduleDetailEmpty: { flex: 1, minHeight: 220, alignItems: "center", justifyContent: "center", gap: 9, padding: 18 }, scheduleDetailEmptyTitle: { fontSize: 17, fontWeight: "900" }, scheduleDetailEmptyText: { fontSize: 11, lineHeight: 16, textAlign: "center", fontWeight: "600" },
});
