import AsyncStorage from "@react-native-async-storage/async-storage";
import { Redirect, router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import * as Haptics from "expo-haptics";
import Animated, { Easing, FadeInDown, FadeInLeft, FadeInRight, FadeOutLeft, FadeOutRight, LinearTransition, ZoomIn } from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";


import { AppIcon, Avatar, Card, IconButton, SectionTitle, StuTorScreen, StuTorWordmark, useStuTorPalette } from "@/components/stutor-ui";
import { useStuTor, type StudentNotice } from "@/lib/stutor-state";
import { getHomeDisplayName } from "@/lib/profile-name";
import { activeStudentNotices, homeNoticesForRole, pendingStudentNotes } from "@/lib/student-notice-utils";
import { localDateKey, millisecondsUntilMidnight } from "@/lib/daily-games";
import { dailyStudyQuote } from "@/lib/daily-quotes";
import { learningRhythmEntryDirectionForSwipe, learningRhythmMessage, nextLearningRhythmFace, shouldSwapLearningRhythmOnFocus, shouldSwitchLearningRhythmOnSwipe, type LearningRhythmEntryDirection, type LearningRhythmFace } from "@/lib/learning-rhythm-card";
import { calendarRoomLabel, occursOnDate } from "@/lib/calendar-utils";
import { greetingForDate, readableTextOn, screenAccent, screenForeground } from "@/lib/stutor-utils";
import { focusClockRuntimeRemaining, useFocusClockRuntime } from "@/lib/focus-clock-runtime";
import { formatDurationMs } from "@/lib/focus-clock-utils";
import { getResponsiveLayout } from "@/lib/responsive-layout";
import { getHomeWordmarkMetrics } from "@/lib/home-wordmark";
import { weekDateKeys, useWeekStartPreference } from "@/lib/week-start-preference";
import { registerSecretTap, SECRET_UNLOCK_WINDOW_MS } from "@/lib/secret-unlock";

function useDailyQuoteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refreshAtNextLocalMidnight = () => {
      const current = new Date();
      setNow(current);
      const nextHour = new Date(current);
       nextHour.setMinutes(60, 0, 50);
       timer = setTimeout(refreshAtNextLocalMidnight, Math.min(millisecondsUntilMidnight(current) + 50, nextHour.getTime() - current.getTime()));
    };
    timer = setTimeout(refreshAtNextLocalMidnight, millisecondsUntilMidnight(new Date()) + 50);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      if (timer !== undefined) clearTimeout(timer);
      refreshAtNextLocalMidnight();
    });
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      subscription.remove();
    };
  }, []);
  return now;
}

export default function HomeScreen() {
  const { profile, isSignedIn, hydrated, contacts, studentNotices, schedules, gameProgress, dailyGames, calendarShareRequests, scheduleUpdateAlerts, dismissScheduleUpdateAlert, clearScheduleUpdateAlerts, markStudentNoticeSeen, acknowledgeStudentNotice } = useStuTor();
  const palette = useStuTorPalette();
  const { width, height } = useWindowDimensions();
  const layout = getResponsiveLayout(width, height);
  const wordmarkMetrics = getHomeWordmarkMetrics(width);
  const [weekStart] = useWeekStartPreference(profile?.uniqueId);
  const accentText = readableTextOn(palette.accent, [palette.text, palette.card]);
  const screenText = screenForeground(palette);
  const homeDisplayName = getHomeDisplayName(profile);
  const screenAccentColor = screenAccent(palette);
  const focusRuntime = useFocusClockRuntime();
  const clockNow = useDailyQuoteClock();
   const dailyQuote = dailyStudyQuote(clockNow);
  const rhythmMessage = learningRhythmMessage(clockNow.getHours());
  const [rhythmFace, setRhythmFace] = useState<LearningRhythmFace>("rhythm");
  const [rhythmDirection, setRhythmDirection] = useState<LearningRhythmEntryDirection>("right");
  const rhythmFaceRef = useRef<LearningRhythmFace>("rhythm");
  const tutorQuoteInitialized = useRef(false);
  useEffect(() => {
    if (profile?.role === "tutor" && !tutorQuoteInitialized.current) {
      tutorQuoteInitialized.current = true;
      rhythmFaceRef.current = "quote";
      setRhythmFace("quote");
      return;
    }
    if (profile?.role !== "tutor") tutorQuoteInitialized.current = false;
    if (profile?.role === "tutor" && rhythmFace === "note") {
      rhythmFaceRef.current = "rhythm";
      setRhythmFace("rhythm");
      return;
    }
    rhythmFaceRef.current = rhythmFace;
  }, [profile?.role, rhythmFace]);
  const wasFocused = useRef(false);
  const hasBeenFocused = useRef(false);
  const logoTapCountRef = useRef(0);
  const lastLogoTapAtRef = useRef(0);
  const logoTapResetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const secretLaunchTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [secretUnlockVisible, setSecretUnlockVisible] = useState(false);
  const [selectedTeacherNote, setSelectedTeacherNote] = useState<StudentNotice | null>(null);
  const [teacherNoteModalVisible, setTeacherNoteModalVisible] = useState(false);
  const [teacherNoteConfirming, setTeacherNoteConfirming] = useState(false);
  const [teacherNoteConfirmed, setTeacherNoteConfirmed] = useState(false);
  const [dismissedTutorConfirmationIds, setDismissedTutorConfirmationIds] = useState<string[]>([]);
  const noteConfirmationTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const handleLogoTap = useCallback(() => {
    const tap = registerSecretTap(logoTapCountRef.current, lastLogoTapAtRef.current, Date.now());
    logoTapCountRef.current = tap.count;
    lastLogoTapAtRef.current = tap.lastTapAt;
    if (logoTapResetTimer.current !== undefined) clearTimeout(logoTapResetTimer.current);
    if (Platform.OS !== "web") void Haptics.impactAsync(tap.unlocked ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
    if (!tap.unlocked) {
      logoTapResetTimer.current = setTimeout(() => {
        logoTapCountRef.current = 0;
        lastLogoTapAtRef.current = 0;
      }, SECRET_UNLOCK_WINDOW_MS);
      return;
    }
    logoTapCountRef.current = 0;
    lastLogoTapAtRef.current = 0;
    setSecretUnlockVisible(true);
  }, []);
  const closeSecretUnlock = useCallback(() => {
    setSecretUnlockVisible(false);
    logoTapCountRef.current = 0;
    lastLogoTapAtRef.current = 0;
  }, []);
  const openSecretMenu = useCallback(() => {
    closeSecretUnlock();
    if (secretLaunchTimerRef.current !== undefined) clearTimeout(secretLaunchTimerRef.current);
    secretLaunchTimerRef.current = setTimeout(() => router.push("/secret-drive"), 180);
  }, [closeSecretUnlock]);
  useEffect(() => () => {
    if (logoTapResetTimer.current !== undefined) clearTimeout(logoTapResetTimer.current);
    if (secretLaunchTimerRef.current !== undefined) clearTimeout(secretLaunchTimerRef.current);
    if (noteConfirmationTimerRef.current !== undefined) clearTimeout(noteConfirmationTimerRef.current);
  }, []);
  const tutorConfirmationStorageKey = profile?.uniqueId ? `stutor:tutor-confirmation-dismissals:${profile.uniqueId}` : "";
  useEffect(() => {
    if (profile?.role !== "tutor" || !tutorConfirmationStorageKey) return;
    let cancelled = false;
    void AsyncStorage.getItem(tutorConfirmationStorageKey).then((value) => {
      if (cancelled || !value) return;
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) setDismissedTutorConfirmationIds(parsed.filter((id): id is string => typeof id === "string"));
      } catch { /* A damaged local dismissal list should not block Home. */ }
    });
    return () => { cancelled = true; };
  }, [profile?.role, tutorConfirmationStorageKey]);
  const dismissTutorConfirmation = useCallback((noticeId: string) => {
    setDismissedTutorConfirmationIds((current) => {
      if (current.includes(noticeId)) return current;
      const next = [...current, noticeId];
      if (tutorConfirmationStorageKey) void AsyncStorage.setItem(tutorConfirmationStorageKey, JSON.stringify(next));
      return next;
    });
  }, [tutorConfirmationStorageKey]);
  const openTeacherNote = useCallback((notice: StudentNotice) => {
    setSelectedTeacherNote(notice);
    setTeacherNoteConfirmed(false);
    setTeacherNoteConfirming(false);
    setTeacherNoteModalVisible(true);
    void markStudentNoticeSeen(notice.id);
  }, [markStudentNoticeSeen]);
  const closeTeacherNoteModal = useCallback(() => {
    if (teacherNoteConfirming) return;
    setTeacherNoteModalVisible(false);
    setSelectedTeacherNote(null);
    setTeacherNoteConfirmed(false);
  }, [teacherNoteConfirming]);
  const confirmTeacherNote = useCallback(async () => {
    if (!selectedTeacherNote || teacherNoteConfirming || teacherNoteConfirmed) return;
    setTeacherNoteConfirming(true);
    try {
      await acknowledgeStudentNotice(selectedTeacherNote.id);
    } catch {
      setTeacherNoteConfirming(false);
      Alert.alert("Confirmation not saved", "Your tutor was not notified yet. Check your connection and try again.");
      return;
    }
    setTeacherNoteConfirming(false);
    setTeacherNoteConfirmed(true);
    if (noteConfirmationTimerRef.current !== undefined) clearTimeout(noteConfirmationTimerRef.current);
    noteConfirmationTimerRef.current = setTimeout(() => {
      setTeacherNoteModalVisible(false);
      setSelectedTeacherNote(null);
      setTeacherNoteConfirmed(false);
    }, 1100);
  }, [acknowledgeStudentNotice, selectedTeacherNote, teacherNoteConfirmed, teacherNoteConfirming]);
  const switchRhythmFace = useCallback((entryDirection?: LearningRhythmEntryDirection) => {
    const canShowTeacherNote = profile?.role !== "tutor" && pendingStudentNotes(studentNotices).length > 0;
    if (canShowTeacherNote) {
      setRhythmDirection(entryDirection || "right");
      setRhythmFace("note");
      return;
    }
    const nextFace = nextLearningRhythmFace(rhythmFaceRef.current, canShowTeacherNote);
    setRhythmDirection(entryDirection || "right");
    setRhythmFace(nextFace);
  }, [profile?.role, rhythmFace, studentNotices]);
  const switchRhythmFaceRef = useRef(switchRhythmFace);
  switchRhythmFaceRef.current = switchRhythmFace;
  useFocusEffect(useCallback(() => {
    if (shouldSwapLearningRhythmOnFocus(wasFocused.current, true, hasBeenFocused.current)) {
      switchRhythmFaceRef.current();
    }
    wasFocused.current = true;
    hasBeenFocused.current = true;
    return () => { wasFocused.current = false; };
  }, []));
  useFocusEffect(useCallback(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") clearScheduleUpdateAlerts();
    });
    return () => {
      subscription.remove();
      clearScheduleUpdateAlerts();
    };
  }, [clearScheduleUpdateAlerts]));
  useEffect(() => {
    if (profile?.role === "tutor" && scheduleUpdateAlerts.length) clearScheduleUpdateAlerts();
  }, [clearScheduleUpdateAlerts, profile?.role, scheduleUpdateAlerts.length]);
  const pendingTeacherNoteForEffect = profile ? homeNoticesForRole(profile.role, studentNotices).notes.find((notice) => !notice.confirmedAt) : undefined;
  const pendingRoutineRequest = profile?.role === "student" ? calendarShareRequests.find((request) => request.status === "pending") : undefined;
  const displayedRhythmFace: LearningRhythmFace = pendingTeacherNoteForEffect && profile?.role !== "tutor" ? "note" : rhythmFace === "note" ? "rhythm" : rhythmFace;
  const displayedRhythmDirection = pendingTeacherNoteForEffect && profile?.role !== "tutor" && rhythmFace !== "note" ? "right" : rhythmDirection;
  const rhythmCardGesture = useMemo(() => Gesture.Pan()
    .activeOffsetX([-16, 16])
    .failOffsetY([-14, 14])
    .onEnd(({ translationX, velocityX }) => {
      if (!shouldSwitchLearningRhythmOnSwipe(translationX, velocityX)) return;
      switchRhythmFace(learningRhythmEntryDirectionForSwipe(translationX));
    })
    .runOnJS(true), [switchRhythmFace]);
  if (!hydrated) return <StuTorScreen><View /></StuTorScreen>;
  if (!isSignedIn || !profile) return <Redirect href="/welcome" />;
  const isTutor = profile.role === "tutor";
  const tutor = contacts.find((contact) => contact.role === "tutor") || contacts[0];
  const ownSchedule = schedules.filter((item) => item.tutor === profile.name);
  const activeTutorNotices = activeStudentNotices(studentNotices);
  const { notes: teacherNotes } = homeNoticesForRole(profile.role, studentNotices);
  const pendingTeacherNote = teacherNotes.find((notice) => !notice.confirmedAt);
  const recentTutorNotes = pendingStudentNotes(activeTutorNotices);
  const confirmedNote = isTutor ? activeTutorNotices.find((notice) => notice.kind === "note" && notice.confirmedAt && !dismissedTutorConfirmationIds.includes(notice.id)) : undefined;
  const focusRunning = focusRuntime.active || focusRuntime.overtimeAt !== null;
  const focusDisplayMs = focusRuntime.overtimeAt !== null ? Math.max(0, focusRuntime.now - focusRuntime.overtimeAt) : focusClockRuntimeRemaining(focusRuntime);
  const todayGameCount = dailyGames.dateKey === localDateKey() ? Object.keys(dailyGames.completions).length : 0;
  const thisWeekKeys = weekDateKeys(localDateKey(), weekStart);
  const currentWeekSchedule = (isTutor ? ownSchedule : schedules).filter((event) => thisWeekKeys.some((dateKey) => occursOnDate(event, dateKey)));
  const nextSchedule = currentWeekSchedule[0];
  const weekSessions = currentWeekSchedule.length;

  const heroCard = <Card animate={false} index={3} style={[styles.hero, { backgroundColor: displayedRhythmFace === "note" ? palette.accentSoft : palette.cardAlt, borderColor: displayedRhythmFace === "note" ? palette.accent : palette.border }]}>
    <Animated.View style={styles.heroFace}>
      <Animated.View key={displayedRhythmFace} entering={(displayedRhythmDirection === "right" ? FadeInRight : FadeInLeft).duration(260).easing(Easing.out(Easing.cubic))} exiting={(displayedRhythmDirection === "right" ? FadeOutLeft : FadeOutRight).duration(180).easing(Easing.in(Easing.cubic))} layout={LinearTransition.duration(260).easing(Easing.inOut(Easing.cubic))} style={[styles.heroFaceContent, displayedRhythmFace === "quote" && styles.quoteFaceContent]}>
        <View style={[styles.heroIcon, (displayedRhythmFace === "quote" || displayedRhythmFace === "note") && styles.quoteHeroIcon, displayedRhythmFace === "note" && { backgroundColor: palette.accent }]}><AppIcon name={displayedRhythmFace === "quote" ? "format-quote" : displayedRhythmFace === "note" ? "sticky-note-2" : isTutor ? "school" : "auto-awesome"} color="#FFFFFF" /></View>
        <View style={[styles.heroCopy, displayedRhythmFace === "quote" && styles.quoteCopy]}>
          {displayedRhythmFace === "rhythm" ? <>
            <Text style={[styles.heroEyebrow, { color: palette.accent }]}>{isTutor ? "YOUR TEACHING RHYTHM" : "YOUR LEARNING RHYTHM"}</Text>
            <Text style={[styles.heroTitle, width < 760 && styles.heroTitleMobile, { color: palette.text }]}>{isTutor ? "A clear plan gives every learner confidence." : rhythmMessage}</Text>
            {isTutor ? <Text style={[styles.heroBody, { color: palette.muted }]}>{`${ownSchedule.length} personal calendar item${ownSchedule.length === 1 ? "" : "s"} and connected learners ready.`}</Text> : null}
          </> : displayedRhythmFace === "quote" ? <>
            <Text style={[styles.heroEyebrow, { color: palette.accent }]}>YOUR THOUGHT FOR TODAY</Text>
            <Text numberOfLines={4} ellipsizeMode="tail" style={[styles.heroTitle, { color: palette.text }]}>{dailyQuote.quote}</Text>
            <Text style={[styles.heroSpeaker, { color: palette.accent }]}>— {dailyQuote.speaker}</Text>
          </> : <>
            <Text style={[styles.heroEyebrow, { color: palette.accent }]}>NOTE FROM YOUR TUTOR</Text>
            <Text numberOfLines={3} ellipsizeMode="tail" style={[styles.heroTitle, { color: palette.text }]}>{pendingTeacherNote?.text || "Your tutor left a note for you."}</Text>
            <Text style={[styles.heroSpeaker, { color: palette.accent }]}>— {pendingTeacherNote?.tutorName || "Your tutor"}</Text>
          </>}
        </View>
      </Animated.View>
    </Animated.View>
  </Card>;

  return <StuTorScreen><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scroll, width < 760 && styles.scrollMobile, { paddingHorizontal: layout.pageGutter }]}>
    <View style={[styles.homeHeader, layout.isTablet && styles.homeHeaderTablet]}><View style={styles.topline}><View style={[styles.greetingGroup, { maxWidth: width < 350 ? "24%" : "28%" }]}><Text style={[styles.greeting, { color: screenText }]}>{greetingForDate()}</Text><Text numberOfLines={1} ellipsizeMode="tail" style={[styles.name, { color: screenText }]}>{homeDisplayName}</Text></View><View style={styles.topActions}><IconButton icon="search" label="Search StuTor" onPress={() => router.push("/(tabs)/discover")} /><Pressable accessibilityRole="button" accessibilityLabel="Open profile" onPress={() => router.push("/(tabs)/profile")} hitSlop={8} style={({ pressed }) => ({ opacity: pressed ? .72 : 1 })}><Avatar name={profile.name} tint={palette.accent} uri={profile.avatarUri} stockAvatarId={profile.stockAvatarId} size={42} /></Pressable></View></View><View accessibilityLabel="StuTor wordmark" style={styles.brandCenter} pointerEvents="box-none"><Pressable accessibilityRole="button" accessibilityLabel="StuTor logo, tap ten times to unlock Secret Drive" accessibilityHint="Tap ten times quickly to open the secret game" onPress={handleLogoTap} style={({ pressed }) => [styles.brandTapTarget, pressed && styles.logoPressed]}><StuTorWordmark width={wordmarkMetrics.width} height={wordmarkMetrics.height} /></Pressable></View></View>
    {isTutor ? <Pressable accessibilityRole="button" accessibilityLabel="Show today’s quotation" onPress={() => switchRhythmFace()} style={({ pressed }) => ({ opacity: pressed ? .9 : 1 })}>{heroCard}</Pressable> : null}

    {isTutor && confirmedNote ? <Card animate={false} index={1} style={[styles.confirmationCard, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}><View style={styles.confirmationHeader}><View style={[styles.confirmationIcon, { backgroundColor: palette.accent }]}><AppIcon name="done-all" color="#FFFFFF" size={17} /></View><View style={styles.confirmationCopy}><Text style={[styles.confirmationEyebrow, { color: palette.accent }]}>LEARNER UPDATE</Text><Text style={[styles.confirmationTitle, { color: palette.text }]}>{confirmedNote.confirmedByName || "A student"} confirmed your note</Text><Text style={[styles.confirmationText, { color: palette.muted }]} numberOfLines={3}>{confirmedNote.text}</Text></View></View><Pressable accessibilityRole="button" accessibilityLabel="Dismiss note confirmation" onPress={() => dismissTutorConfirmation(confirmedNote.id)} style={({ pressed }) => [styles.confirmationOkay, { backgroundColor: palette.accent, opacity: pressed ? .78 : 1 }]}><Text style={styles.confirmationOkayText}>Okay</Text></Pressable></Card> : null}
    {isTutor ? <><SectionTitle eyebrow="Your teaching day" title="Calendar with time" action={<Text onPress={() => router.push("/schedule")} style={[styles.link, { color: screenAccentColor }]}>Open calendar</Text>} /><Card animate={false} index={2} style={[styles.tutorCalendar, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={styles.calendarHead}><View><Text style={[styles.calendarTitle, { color: palette.text }]}>Your timed schedule</Text><Text style={[styles.calendarHint, { color: palette.muted }]}>{ownSchedule.length ? `${ownSchedule.length} routine or exam item${ownSchedule.length === 1 ? "" : "s"} planned` : "Add your first routine or exam."}</Text></View><IconButton icon="add" filled label="Add schedule" onPress={() => router.push("/schedule")} /></View>{ownSchedule.slice(0, 2).map((item) => <View key={item.id} style={[styles.calendarRow, { borderTopColor: palette.border }]}><Text style={[styles.calendarTime, { color: item.type === "exam" ? "#BE185D" : palette.accent }]}>{item.time}</Text><View style={styles.calendarCopy}><Text style={[styles.calendarItemTitle, { color: palette.text }]}>{item.title}</Text><Text style={[styles.calendarItemMeta, { color: palette.muted }]}>{item.date} · {item.type === "exam" ? "Exam" : "Routine"}</Text></View></View>)}</Card></> : null}

    <View style={[styles.homeColumns, width < 760 && styles.homeColumnsMobile, layout.isTablet && width >= 760 && styles.homeColumnsTablet]}><View style={[styles.homeMainColumn, width < 760 && styles.homeMainColumnMobile]}>
    {!isTutor ? <GestureDetector gesture={rhythmCardGesture}>
      <Pressable accessibilityRole="button" accessibilityLabel={displayedRhythmFace === "note" ? "Open tutor note" : displayedRhythmFace === "rhythm" ? "Show today’s quote" : "Show teacher note"} accessibilityHint={displayedRhythmFace === "note" ? "Open the tutor note and confirmation window" : "Tap or swipe left or right to switch card views. Leaving and returning to Home switches the view too."} onPress={() => displayedRhythmFace === "note" && pendingTeacherNote ? openTeacherNote(pendingTeacherNote) : switchRhythmFace()} style={({ pressed }) => ({ opacity: pressed ? .9 : 1 })}>{heroCard}</Pressable>
    </GestureDetector> : null}
    <View style={styles.heroPagination} accessibilityLabel="Learning rhythm card pages">
      <Pressable accessibilityRole="button" accessibilityLabel="Show learning rhythm" accessibilityState={{ selected: displayedRhythmFace === "rhythm" }} onPress={() => { if (pendingTeacherNote) return; if (rhythmFace !== "rhythm") { setRhythmFace("rhythm"); } }} hitSlop={8} style={styles.heroDotButton}>
        <View style={[styles.heroDot, displayedRhythmFace === "rhythm" ? [styles.heroDotActive, { backgroundColor: palette.accent }] : { backgroundColor: palette.border }]} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Show today’s quote" accessibilityState={{ selected: displayedRhythmFace === "quote" }} onPress={() => { if (pendingTeacherNote) return; if (rhythmFace !== "quote") { setRhythmFace("quote"); } }} hitSlop={8} style={styles.heroDotButton}>
        <View style={[styles.heroDot, displayedRhythmFace === "quote" ? [styles.heroDotActive, { backgroundColor: palette.accent }] : { backgroundColor: palette.border }]} />
      </Pressable>
      {!isTutor && pendingTeacherNote ? <Pressable accessibilityRole="button" accessibilityLabel="Show teacher note" accessibilityState={{ selected: displayedRhythmFace === "note" }} onPress={() => { setRhythmFace("note"); }} hitSlop={8} style={styles.heroDotButton}><View style={[styles.heroDot, displayedRhythmFace === "note" ? [styles.heroDotActive, { backgroundColor: palette.accent }] : { backgroundColor: palette.border }]} /></Pressable> : null}
    </View>

    {!isTutor && scheduleUpdateAlerts.slice(-3).reverse().map((alert, index) => <Pressable key={alert.id} accessibilityRole="button" accessibilityLabel="Dismiss schedule update" accessibilityHint="Dismiss this schedule revision. A new notice appears if your tutor changes it." onPress={() => dismissScheduleUpdateAlert(alert.id)} style={({ pressed }) => ({ opacity: pressed ? .82 : 1 })}><Card animate={false} index={index + 1} style={[styles.alertCard, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}><View style={styles.alertHead}><AppIcon name="sticky-note-2" color={palette.accent} size={20} /><Text style={[styles.alertLabel, { color: palette.accent }]}>SCHEDULE UPDATE</Text></View><Text style={[styles.alertText, { color: palette.text }]}>{alert.text}</Text></Card></Pressable>)}
    {pendingRoutineRequest ? <Pressable accessibilityRole="button" accessibilityLabel={`Review shared routine request from ${pendingRoutineRequest.tutorName}`} onPress={() => router.push({ pathname: "/schedule", params: { shareRequestId: pendingRoutineRequest.id } })} style={({ pressed }) => ({ opacity: pressed ? .82 : 1 })}><Card animate={false} index={2} style={[styles.alertCard, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}><View style={styles.alertHead}><AppIcon name="event-available" color={palette.accent} size={20} /><Text style={[styles.alertLabel, { color: palette.accent }]}>SHARED ROUTINE REQUEST</Text></View><Text style={[styles.alertText, { color: palette.text }]}>{pendingRoutineRequest.tutorName} wants to share “{pendingRoutineRequest.schedule.title}” with you.</Text><Text style={[styles.alertMeta, { color: palette.muted }]}>{pendingRoutineRequest.schedule.date} · {pendingRoutineRequest.schedule.time}{pendingRoutineRequest.schedule.recurrence === "weekly" ? " · Repeats weekly" : ""}</Text><View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 }}><Text style={[styles.alertLabel, { color: palette.accent }]}>Review monthly overview before responding</Text><AppIcon name="arrow-forward" color={palette.accent} size={18} /></View></Card></Pressable> : null}

    <SectionTitle eyebrow="Today" title={isTutor ? "Your teaching space" : "Your learning space"} />
    <View style={styles.statRow}><Pressable accessibilityRole="button" accessibilityLabel="Sessions ahead" onPress={() => router.push("/schedule")} style={({ pressed }) => [styles.statPressable, { opacity: pressed ? .78 : 1 }]}><Card animate={false} index={4} style={styles.statCard}><View style={styles.statTop}><View style={[styles.statIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="event-available" color={palette.accent} size={21} /></View><Text style={[styles.statNumber, { color: palette.text }]}>{weekSessions}</Text></View><Text style={[styles.statLabel, { color: palette.muted }]}>{isTutor ? "Your sessions" : "Sessions ahead"}</Text></Card></Pressable><Card animate={false} index={5} style={styles.statCard}><View style={styles.statTop}><View style={[styles.statIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="groups" color={palette.accent2} size={21} /></View><Text style={[styles.statNumber, { color: palette.text }]}>{contacts.filter((item) => item.status === "connected").length}</Text></View><Text style={[styles.statLabel, { color: palette.muted }]}>{isTutor ? "Learners" : "Connected people"}</Text></Card></View>

    <Pressable accessibilityRole="button" accessibilityLabel="Sessions this week" onPress={() => router.push({ pathname: "/schedule", params: { focus: "week" } })} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card animate={false} index={6} style={[styles.weekCard, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={[styles.weekCardIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="event-available" color={palette.accent} size={21} /></View><View style={styles.weekCardCopy}><Text style={[styles.weekCardTitle, { color: palette.text }]}>Sessions this week</Text><Text style={[styles.weekCardBody, { color: palette.muted }]}>{weekSessions} scheduled {weekSessions === 1 ? "session" : "sessions"} · {weekStart === "saturday" ? "Saturday" : "Sunday"} start</Text></View><AppIcon name="arrow-forward" color={palette.accent} /></Card></Pressable>
    {!isTutor ? <Pressable accessibilityRole="button" accessibilityLabel="Open student diary" accessibilityHint="Open your full homework progress and private learning reflections." onPress={() => router.push("/student-diary")} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card animate={false} index={7} style={[styles.weekCard, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={[styles.weekCardIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="menu-book" color={palette.accent} size={21} /></View><View style={styles.weekCardCopy}><Text style={[styles.weekCardTitle, { color: palette.text }]}>Student Diary</Text><Text style={[styles.weekCardBody, { color: palette.muted }]}>Homework progress and private reflections, all in one place.</Text></View><AppIcon name="arrow-forward" color={palette.accent} /></Card></Pressable> : null}

    <SectionTitle eyebrow="Daily game" title="Keep your streak alive" action={<Text onPress={() => router.push("/game")} style={[styles.link, { color: screenAccentColor }]}>Play now</Text>} />
    <Pressable accessibilityRole="button" accessibilityLabel="Open daily game" onPress={() => router.push("/game")} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card animate={false} index={7} style={[styles.gameCard, { backgroundColor: palette.accent, borderColor: palette.accent }]}><View style={[styles.gameMark, { backgroundColor: palette.card }]}><Text style={[styles.gameMarkText, { color: palette.text }]}>01</Text></View><View style={styles.gameCopy}><Text style={[styles.gameTitle, { color: accentText }]}>Word weave</Text><Text style={[styles.gameDescription, { color: accentText, opacity: .82 }]}>Find the hidden academic word in 90 seconds.</Text><View style={[styles.progressTrack, { backgroundColor: accentText, opacity: .28 }]}><View style={[styles.progressFill, { backgroundColor: palette.card, width: `${Math.max(14, todayGameCount * 25)}%` }]} /></View><Text style={[styles.gameMeta, { color: accentText, opacity: .82 }]}>{todayGameCount}/4 today · {gameProgress}-day streak</Text></View><AppIcon name="arrow-forward" color={accentText} /></Card></Pressable>

    </View><View style={[styles.homeSideColumn, width < 760 && styles.homeSideColumnMobile]}>
    <SectionTitle eyebrow="Your notebook" title="Write it down" action={<Text onPress={() => router.push("/notes")} style={[styles.link, { color: screenAccentColor }]}>Open Smart Notes</Text>} />
    <Pressable accessibilityRole="button" accessibilityLabel="Open Smart Notes" onPress={() => router.push("/notes")} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card animate={false} index={8} style={[styles.smartNotesCard, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={[styles.smartNotesMark, { backgroundColor: palette.accentSoft }]}><AppIcon name="edit-note" color={palette.accent} size={22} /></View><View style={styles.smartNotesCopy}><Text style={[styles.smartNotesTitle, { color: palette.text }]}>Smart Notes</Text><Text style={[styles.smartNotesBody, { color: palette.muted }]}>Your private space for ideas, study notes, and quick sketches.</Text></View><View accessibilityElementsHidden style={styles.cardArrow}><AppIcon name="arrow-forward" color={palette.accent} size={21} /></View></Card></Pressable>

    <SectionTitle eyebrow="Focus tools" title="Protect your study time" action={<Text onPress={() => router.push("/focus-clock")} style={[styles.link, { color: screenAccentColor }]}>Open clock</Text>} />
    <Pressable accessibilityRole="button" accessibilityLabel="Open Timer and Stopwatch" onPress={() => router.push("/focus-clock")} style={({ pressed }) => ({ opacity: pressed ? 0.78 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] })}><Card animate={false} index={9} style={[styles.focusCard, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={[styles.focusMark, { backgroundColor: palette.accent }]}><AppIcon name="timer" color={readableTextOn(palette.accent, [palette.text, palette.card])} size={25} /></View><View style={styles.focusCopy}><Text style={[styles.focusEyebrow, { color: palette.accent }]}>{focusRunning ? `${focusRuntime.mode === "timer" ? "TIMER" : "STOPWATCH"} IN FOCUS` : "FOCUS CLOCK"}</Text><Text style={[styles.focusTitle, { color: palette.text }]}>{focusRunning ? formatDurationMs(focusDisplayMs, false) : "Timer & Stopwatch"}</Text><Text style={[styles.focusBody, { color: palette.muted }]}>{focusRunning ? "Tap to return to your active focus session." : "Create a calm study block or track every precise lap."}</Text></View><View style={[styles.focusArrow, { backgroundColor: palette.accentSoft }]}><AppIcon name="arrow-forward" color={palette.accent} size={20} /></View></Card></Pressable>

    {isTutor ? <><SectionTitle eyebrow="Tutor tools" title="Keep learner work moving" /><Pressable accessibilityRole="button" accessibilityLabel="Open homework tracking" onPress={() => router.push("/tutor-homework")} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card animate={false} index={10} style={[styles.teacherNoteAction, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={[styles.teacherNoteActionIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="assignment" color={palette.accent} size={21} /></View><View style={styles.teacherNoteActionCopy}><Text style={[styles.smartNotesTitle, { color: palette.text }]}>Homework tracking</Text><Text style={[styles.smartNotesBody, { color: palette.muted }]}>Assign work and review learner completion and diary notes.</Text></View><AppIcon name="arrow-forward" color={palette.accent} /></Card></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Open Tutor Finances" onPress={() => router.push("/monthly-calculation")} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card animate={false} index={11} style={[styles.teacherNoteAction, { backgroundColor: palette.accentSoft, borderColor: palette.accentSoft }]}><View style={[styles.teacherNoteActionIcon, { backgroundColor: palette.accent }]}><AppIcon name="calendar-month" color="#FFFFFF" size={21} /></View><View style={styles.teacherNoteActionCopy}><Text style={[styles.smartNotesTitle, { color: palette.text }]}>Tutor Finances</Text><Text style={[styles.smartNotesBody, { color: palette.muted }]}>Keep learner payment records visible only to you.</Text></View><AppIcon name="arrow-forward" color={palette.accent} /></Card></Pressable></> : null}

    <SectionTitle eyebrow="Next session" title="Ready when you are" />
    <Pressable accessibilityRole="button" accessibilityLabel="Open schedule" onPress={() => router.push("/schedule")} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card animate={false} index={10} style={styles.sessionCard}><View style={[styles.sessionTime, { backgroundColor: nextSchedule?.type === "exam" ? "#FCE7F3" : palette.accentSoft }]}><Text style={[styles.sessionHour, { color: nextSchedule?.type === "exam" ? "#BE185D" : palette.accent }]}>{nextSchedule?.time.split(" ")[0] || "4:30"}</Text><Text style={[styles.sessionMeridiem, { color: nextSchedule?.type === "exam" ? "#BE185D" : palette.accent }]}>{nextSchedule?.time.split(" ")[1] || "PM"}</Text></View><View style={styles.sessionCopy}><Text style={[styles.sessionName, { color: palette.text }]}>{nextSchedule?.title || "Learning session"}</Text><Text style={[styles.sessionDetail, { color: palette.muted }]}>{isTutor ? "Your calendar" : tutor?.name || "Your tutor"} · {calendarRoomLabel(nextSchedule?.scope, nextSchedule?.room, "Online")}</Text></View><View accessibilityElementsHidden style={styles.cardArrow}><AppIcon name="arrow-forward" color={palette.accent} size={21} /></View></Card></Pressable>
    </View></View>
    {!isTutor ? <Pressable accessibilityRole="button" accessibilityLabel="Open Tutors Note history" onPress={() => router.push("/tutor-notes")} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card animate={false} index={11} style={[styles.tutorsNoteHistoryCard, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={[styles.tutorsNoteHistoryIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="history-edu" color={palette.accent} size={22} /></View><View style={styles.teacherNoteActionCopy}><Text style={[styles.smartNotesTitle, { color: palette.text }]}>Tutors Note</Text><Text style={[styles.smartNotesBody, { color: palette.muted }]}>{recentTutorNotes.length ? `${recentTutorNotes.length} note${recentTutorNotes.length === 1 ? "" : "s"} from the last 24 hours · tap to read` : "No tutor notes from the last 24 hours"}</Text></View><AppIcon name="chevron-right" color={palette.accent} /></Card></Pressable> : null}
    {isTutor ? <Pressable accessibilityRole="button" accessibilityLabel="Write a note for a student" onPress={() => router.push("/teacher-note")} style={({ pressed }) => ({ opacity: pressed ? .78 : 1 })}><Card animate={false} index={11} style={[styles.teacherNoteAction, { backgroundColor: palette.accentSoft, borderColor: palette.accentSoft }]}><View style={[styles.teacherNoteActionIcon, { backgroundColor: palette.accent }]}><AppIcon name="sticky-note-2" color="#FFFFFF" size={20} /></View><View style={styles.teacherNoteActionCopy}><Text style={[styles.smartNotesTitle, { color: palette.text }]}>Leave a note for a student</Text><Text style={[styles.smartNotesBody, { color: palette.muted }]}>Create a note or see notes you have written.</Text></View><AppIcon name="arrow-forward" color={palette.accent} /></Card></Pressable> : null}
  </ScrollView>
  <Modal visible={teacherNoteModalVisible} transparent animationType="fade" onRequestClose={closeTeacherNoteModal}>
    <View style={styles.noteModalBackdrop}>
      <Animated.View entering={FadeInDown.duration(280).easing(Easing.out(Easing.cubic))} style={[styles.noteModalCard, { backgroundColor: palette.card, borderColor: palette.accent }]}>
        {teacherNoteConfirmed ? <Animated.View entering={ZoomIn.duration(420)} style={styles.noteSuccessState}>
          <View style={[styles.noteSuccessMark, { backgroundColor: palette.success }]}><AppIcon name="check" color="#FFFFFF" size={31} /></View>
          <Text style={[styles.noteModalTitle, { color: palette.text }]}>Confirmed</Text>
          <Text style={[styles.noteModalBody, { color: palette.muted }]}>Your tutor knows you saw this note.</Text>
        </Animated.View> : <>
          <View style={styles.noteModalHeader}><View style={[styles.noteModalIcon, { backgroundColor: palette.accentSoft }]}><AppIcon name="sticky-note-2" color={palette.accent} size={24} /></View><View style={styles.noteModalHeaderCopy}><Text style={[styles.noteModalKicker, { color: palette.accent }]}>NOTE FROM YOUR TUTOR</Text><Text style={[styles.noteModalTutor, { color: palette.text }]}>{selectedTeacherNote?.tutorName || "Your tutor"}</Text></View><IconButton icon="close" label="Close tutor note" onPress={closeTeacherNoteModal} /></View>
          <View style={[styles.noteMessageBubble, { backgroundColor: palette.accentSoft, borderColor: palette.border }]}><Text style={[styles.noteModalBody, { color: palette.text }]}>{selectedTeacherNote?.text || "Your tutor left a note for you."}</Text></View>
          <Text style={[styles.noteModalHint, { color: palette.muted }]}>Take a moment to read it, then confirm when you’re ready.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Confirm tutor note" disabled={teacherNoteConfirming} onPress={confirmTeacherNote} style={({ pressed }) => [styles.noteConfirmAction, { backgroundColor: palette.accent, opacity: teacherNoteConfirming ? .6 : pressed ? .82 : 1 }]}><AppIcon name={teacherNoteConfirming ? "hourglass-top" : "check-circle"} color="#FFFFFF" size={19} /><Text style={styles.noteConfirmActionText}>{teacherNoteConfirming ? "Confirming…" : "Confirm I saw this note"}</Text></Pressable>
        </>}
      </Animated.View>
    </View>
  </Modal>
  <Modal visible={secretUnlockVisible} transparent animationType="fade" onRequestClose={closeSecretUnlock}>
    <View style={styles.secretOverlay}>
      <Animated.View entering={FadeInDown.duration(360).easing(Easing.out(Easing.cubic))} style={[styles.secretCelebration, { backgroundColor: palette.cardAlt, borderColor: palette.accent }]}>
        <Text style={[styles.secretSpark, styles.secretSparkLeft, { color: palette.accent2 }]}>✦</Text>
        <Text style={[styles.secretSpark, styles.secretSparkRight, { color: palette.accent }]}>✦</Text>
        <View style={[styles.secretBurst, { backgroundColor: palette.accentSoft }]}><Text style={[styles.secretBurstText, { color: palette.accent }]}>✦</Text></View>
        <Text style={[styles.secretKicker, { color: palette.accent }]}>HIDDEN DISCOVERY</Text>
        <Text style={[styles.secretTitle, { color: palette.text }]}>Secret feature unlocked!</Text>
        <Text style={[styles.secretBody, { color: palette.muted }]}>You found the StuTor arcade. Choose one game to play—each has its own screen and controls.</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Open the secret menu" accessibilityHint="Open the sophisticated secret game menu" onPress={openSecretMenu} style={({ pressed }) => [styles.secretStart, { backgroundColor: palette.accent }, pressed && styles.logoPressed]}>
          <Text style={styles.secretStartText}>Play Traffic Raider</Text>
          <AppIcon name="arrow-forward" color="#FFFFFF" size={18} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Close secret unlock message" onPress={closeSecretUnlock} style={styles.secretLater}>
          <Text style={[styles.secretLaterText, { color: palette.muted }]}>Maybe later</Text>
        </Pressable>
      </Animated.View>
    </View>
  </Modal>
  </StuTorScreen>;
}

const styles = StyleSheet.create({
  homeHeaderTablet: { minHeight: 70 },
  heroPagination: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, marginTop: -14, marginBottom: -4 },
  heroDotButton: { minWidth: 24, minHeight: 24, alignItems: "center", justifyContent: "center" },
  heroDot: { width: 7, height: 7, borderRadius: 4 },
  heroDotActive: { width: 18 },
  weekCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 }, weekCardIcon: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center" }, weekCardCopy: { flex: 1, gap: 2 }, weekCardTitle: { fontSize: 14, fontWeight: "900" }, weekCardBody: { fontSize: 11, lineHeight: 15, fontWeight: "600" },
  focusCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 15 }, cardArrow: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center" }, focusMark: { width: 48, height: 48, borderRadius: 17, alignItems: "center", justifyContent: "center" }, focusCopy: { flex: 1, gap: 3 }, focusEyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1 }, focusTitle: { fontSize: 16, fontWeight: "900" }, focusBody: { fontSize: 12, lineHeight: 17, fontWeight: "600" }, focusArrow: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  noteModalBackdrop: { flex: 1, backgroundColor: "#071126CC", alignItems: "center", justifyContent: "center", padding: 22 },
  noteModalCard: { width: "100%", maxWidth: 390, borderWidth: 1, borderRadius: 28, padding: 20, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
  noteModalHeader: { flexDirection: "row", alignItems: "center", gap: 11 },
  noteModalIcon: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  noteModalHeaderCopy: { flex: 1, gap: 3 },
  noteModalKicker: { fontSize: 10, fontWeight: "900", letterSpacing: 1.2 },
  noteModalTutor: { fontSize: 17, fontWeight: "900" },
  noteMessageBubble: { borderWidth: 1, borderRadius: 19, padding: 16, marginTop: 20 },
  noteModalTitle: { fontSize: 26, fontWeight: "900", textAlign: "center", marginTop: 14 },
  noteModalBody: { fontSize: 15, lineHeight: 22, fontWeight: "700" },
  noteModalHint: { fontSize: 12, lineHeight: 18, fontWeight: "600", textAlign: "center", marginTop: 13 },
  noteConfirmAction: { minHeight: 48, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 18 },
  noteConfirmActionText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  noteSuccessState: { alignItems: "center", justifyContent: "center", paddingVertical: 25 },
  noteSuccessMark: { width: 78, height: 78, borderRadius: 39, alignItems: "center", justifyContent: "center" },
  secretOverlay: { flex: 1, backgroundColor: "#071126CC", alignItems: "center", justifyContent: "center", padding: 24 },
  secretCelebration: { width: "100%", maxWidth: 390, borderWidth: 1, borderRadius: 28, padding: 26, alignItems: "center", position: "relative", overflow: "hidden", shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
  secretBurst: { width: 72, height: 72, borderRadius: 24, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  secretBurstText: { fontSize: 25, fontWeight: "900", letterSpacing: -1 },
  secretSpark: { position: "absolute", fontSize: 24, fontWeight: "900" },
  secretSparkLeft: { top: 28, left: 36 },
  secretSparkRight: { top: 54, right: 34 },
  secretKicker: { fontSize: 10, letterSpacing: 1.5, fontWeight: "900" },
  secretTitle: { fontSize: 24, lineHeight: 30, fontWeight: "900", textAlign: "center", marginTop: 6 },
  secretBody: { fontSize: 13, lineHeight: 19, fontWeight: "600", textAlign: "center", marginTop: 9, maxWidth: 300 },
  secretTapBadge: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, marginTop: 16 },
  secretTapText: { fontSize: 10, letterSpacing: 1.1, fontWeight: "900" },
  secretStart: { width: "100%", minHeight: 48, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 22 },
  secretStartText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
  secretLater: { minHeight: 36, alignItems: "center", justifyContent: "center", marginTop: 6, paddingHorizontal: 14 },
  secretLaterText: { fontSize: 12, fontWeight: "800" },
  scroll: { width: "100%", maxWidth: 1320, alignSelf: "center", paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, gap: 18 }, scrollMobile: { gap: 10, paddingBottom: 12 },
  homeColumns: { gap: 18 }, homeColumnsMobile: { flexDirection: "column", gap: 4, width: "100%" }, homeColumnsTablet: { flexDirection: "row", alignItems: "flex-start" }, homeMainColumn: { flex: 1.18, minWidth: 0, gap: 18 }, homeMainColumnMobile: { flexGrow: 0, flexShrink: 0, flexBasis: "auto", width: "100%", gap: 8 }, homeSideColumn: { flex: 0.82, minWidth: 0, gap: 18 }, homeSideColumnMobile: { flexGrow: 0, flexShrink: 0, flexBasis: "auto", width: "100%", gap: 8 }, homeHeader: { position: "relative", minHeight: 56, justifyContent: "center", marginBottom: 2 }, topline: { position: "relative", flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 56 }, brandCenter: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", zIndex: 2 }, brandLockup: { alignItems: "center", justifyContent: "center", gap: 4 }, brandTapTarget: { paddingHorizontal: 8, paddingVertical: 4 }, homeWordmark: { fontWeight: "900", letterSpacing: -0.8, lineHeight: 42, textAlign: "center" }, logoPressed: { opacity: 0.72 }, greetingGroup: { flex: 1, minWidth: 0, maxWidth: "28%", gap: 1, zIndex: 1 }, topActions: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 0, zIndex: 1 }, greeting: { fontSize: 12, lineHeight: 16, fontWeight: "800" }, name: { flexShrink: 1, minWidth: 0, fontSize: 22, lineHeight: 27, fontWeight: "900", letterSpacing: -0.5 }, link: { fontSize: 13, fontWeight: "800", paddingBottom: 2 }, alertCard: { gap: 7, padding: 16 }, alertHead: { flexDirection: "row", alignItems: "center", gap: 7 }, alertLabel: { color: "#C2410C", fontSize: 10, fontWeight: "900", letterSpacing: 1 }, alertText: { fontSize: 15, lineHeight: 20, fontWeight: "800" }, alertMeta: { fontSize: 11, fontWeight: "700" }, confirmationCard: { gap: 12, padding: 15, borderWidth: 1 }, confirmationHeader: { flexDirection: "row", alignItems: "flex-start", gap: 10 }, confirmationIcon: { width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center" }, confirmationCopy: { flex: 1, gap: 3 }, confirmationEyebrow: { fontSize: 9, fontWeight: "900", letterSpacing: 1 }, confirmationTitle: { fontSize: 14, fontWeight: "900" }, confirmationText: { fontSize: 12, lineHeight: 17, fontWeight: "600" }, confirmationOkay: { minHeight: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" }, confirmationOkayText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" }, teacherNote: { gap: 9 }, noteHeader: { flexDirection: "row", alignItems: "center", gap: 8 }, confirmedMark: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", marginLeft: "auto" }, confirmNoteButton: { minHeight: 42, borderRadius: 13, marginTop: 12, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }, confirmNoteButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" }, noteConfirmedText: { fontSize: 11, fontWeight: "800", marginTop: 11 }, noteTutor: { fontSize: 13, fontWeight: "900" }, teacherNoteText: { fontSize: 15, lineHeight: 21, fontWeight: "700" }, tutorCalendar: { gap: 10 }, calendarHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }, calendarTitle: { fontSize: 16, fontWeight: "900" }, calendarHint: { fontSize: 11, lineHeight: 16, fontWeight: "600", marginTop: 3 }, calendarRow: { flexDirection: "row", alignItems: "center", gap: 12, borderTopWidth: 1, paddingTop: 10 }, calendarTime: { fontSize: 12, fontWeight: "900", width: 62 }, calendarCopy: { flex: 1 }, calendarItemTitle: { fontSize: 13, fontWeight: "900" }, calendarItemMeta: { fontSize: 11, fontWeight: "600", marginTop: 2 }, heroFace: { flex: 1, width: "100%", minHeight: 94, justifyContent: "center" }, heroFaceContent: { flex: 1, width: "100%", flexDirection: "row", alignItems: "flex-start", gap: 14, minWidth: 0 }, quoteFaceContent: { flexDirection: "row", alignItems: "flex-start", gap: 14 }, hero: { minHeight: 136, flexDirection: "row", alignItems: "center", gap: 13, padding: 15 }, heroNoteConfirm: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6, marginTop: 5 }, teacherNoteAction: { flexDirection: "row", alignItems: "center", gap: 12, padding: 15 }, teacherNoteActionIcon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" }, teacherNoteActionCopy: { flex: 1, gap: 3 }, tutorsNoteHistoryCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 15 }, tutorsNoteHistoryIcon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" }, heroIcon: { backgroundColor: "#657EEB", width: 50, height: 50, borderRadius: 17, alignItems: "center", justifyContent: "center" }, quoteHeroIcon: { width: 50, height: 50, borderRadius: 17 }, heroCopy: { flex: 1, width: "auto", minWidth: 0, gap: 6, paddingTop: 1 }, quoteCopy: { gap: 6 }, heroEyebrow: { flexShrink: 1, fontSize: 10, lineHeight: 13, fontWeight: "900", letterSpacing: 0.9 }, heroTitle: { fontSize: 17, fontWeight: "800", lineHeight: 23 }, heroTitleMobile: { lineHeight: 26 }, heroBody: { fontSize: 12, lineHeight: 17 }, heroSpeaker: { fontSize: 12, lineHeight: 17, fontWeight: "800", marginTop: 1 }, statRow: { flexDirection: "row", gap: 10 }, statPressable: { flex: 1 }, statCard: { flex: 1, gap: 5, padding: 12 }, statTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, statIcon: { width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center" }, statNumber: { fontSize: 23, fontWeight: "900", marginTop: 3 }, statLabel: { fontSize: 11, fontWeight: "700" }, gameCard: { flexDirection: "row", alignItems: "center", gap: 13, padding: 17 }, gameMark: { height: 46, width: 46, borderRadius: 15, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }, gameMarkText: { color: "#253350", fontSize: 17, fontWeight: "900" }, gameCopy: { flex: 1, gap: 3 }, gameTitle: { color: "#FFFFFF", fontWeight: "900", fontSize: 16 }, gameDescription: { color: "#DEE5FF", fontSize: 12, lineHeight: 16 }, progressTrack: { backgroundColor: "#FFFFFF42", height: 5, borderRadius: 5, marginTop: 7, overflow: "hidden" }, progressFill: { height: 5, borderRadius: 5 }, gameMeta: { color: "#DEE5FF", fontSize: 11, fontWeight: "700" }, smartNotesCard: { flexDirection: "row", alignItems: "center", gap: 12 }, smartNotesMark: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, smartNotesCopy: { flex: 1, gap: 3 }, smartNotesTitle: { fontSize: 16, fontWeight: "900" }, smartNotesBody: { fontSize: 12, lineHeight: 17, fontWeight: "600" }, sessionCard: { flexDirection: "row", alignItems: "center", gap: 12 }, sessionTime: { width: 58, height: 58, borderRadius: 17, alignItems: "center", justifyContent: "center" }, sessionHour: { fontSize: 17, fontWeight: "900" }, sessionMeridiem: { fontSize: 10, fontWeight: "900", marginTop: -2 }, sessionCopy: { flex: 1, gap: 3 }, sessionName: { fontSize: 15, fontWeight: "900" }, sessionDetail: { fontSize: 12, fontWeight: "600" },
});
