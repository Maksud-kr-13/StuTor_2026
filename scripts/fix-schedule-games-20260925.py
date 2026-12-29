from pathlib import Path

root = Path('/home/ubuntu/stutor-mobile')
schedule_path = root / 'app/(tabs)/schedule.tsx'
s = schedule_path.read_text()

s = s.replace('  const [deviceNow, setDeviceNow] = useState(() => new Date());\n', '  const [deviceNow, setDeviceNow] = useState(() => new Date());\n  const [scheduleMotionKey, setScheduleMotionKey] = useState(0);\n')
s = s.replace('  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];\n', '  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];\n  const calendarPanResponder = useMemo(() => PanResponder.create({ onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 14 && Math.abs(gesture.dx) > Math.abs(gesture.dy), onPanResponderRelease: (_, gesture) => { if (gesture.dx < -48) setMonthOffset((value) => value + 1); else if (gesture.dx > 48) setMonthOffset((value) => value - 1); } }), []);\n')
s = s.replace('  const openDayActivity = (dateKey: string) => { setSelectedDate(dateKey); setActivityOpen(true); };', '  const openDayActivity = (dateKey: string) => { setSelectedDate(dateKey); setScheduleMotionKey((value) => value + 1); setActivityOpen(true); };')
s = s.replace('  const removeFromDay = (event: ScheduleItem) => { deleteSchedule(event.id); showSaveMessage("Calendar activity deleted."); };', '  const removeFromDay = (event: ScheduleItem) => { deleteSchedule(event.id); setScheduleMotionKey((value) => value + 1); showSaveMessage("Calendar activity deleted."); };')

s = s.replace('<MorphSurface key={`calendar-${monthOffset}-${activityFilter}`} delay={90} testID="calendar-morph">', '<MorphSurface key={`calendar-${monthOffset}-${activityFilter}`} delay={90} testID="calendar-morph" panHandlers={calendarPanResponder.panHandlers}>')
s = s.replace('onComplete={completeScheduleOccurrence}', 'onComplete={(occurrenceKey) => { completeScheduleOccurrence(occurrenceKey); setScheduleMotionKey((value) => value + 1); }}')
s = s.replace('<View style={styles.list}>{selectedDayEvents.map((event, index) => <EventCard', '<MorphSurface key={`selected-day-${selectedDate}-${scheduleMotionKey}`} delay={0} testID="selected-day-morph"><View style={styles.list}>{selectedDayEvents.map((event, index) => <EventCard', 1)
s = s.replace('</View> : <Empty text="Nothing is planned for this day.', '</View></MorphSurface> : <Empty text="Nothing is planned for this day.', 1)

s = s.replace('function MorphSurface({ children, delay = 0, testID }: { children: React.ReactNode; delay?: number; testID?: string }) {\n  return <Animated.View testID={testID} entering={FadeInDown.delay(delay).duration(360).easing(Easing.out(Easing.cubic))} layout={LinearTransition.duration(300)}>{children}</Animated.View>;\n}', 'function MorphSurface({ children, delay = 0, testID, panHandlers }: { children: React.ReactNode; delay?: number; testID?: string; panHandlers?: any }) {\n  return <Animated.View {...panHandlers} testID={testID} entering={FadeInDown.delay(delay).duration(360).easing(Easing.out(Easing.cubic))} layout={LinearTransition.duration(300)}>{children}</Animated.View>;\n}')
schedule_path.write_text(s)

# Hide the answer word from the Word Trail instruction and make the instruction reusable.
games_path = root / 'lib/daily-games.ts'
g = games_path.read_text()
g = g.replace('instruction: `Trace ${word} through adjacent tiles in order. A wrong tile restarts the trail.`', 'instruction: "Trace the hidden study word through adjacent tiles in order. A wrong tile restarts the trail."')
games_path.write_text(g)

# Make both sides of a correctly matched Dot pair visibly locked and checked.
game_path = root / 'app/game.tsx'
g = game_path.read_text()
g = g.replace('const [matched, setMatched] = useState<string[]>([]);', 'const [matched, setMatched] = useState<string[]>([]);')
old = '{level.answers.map((answer) => <Pressable key={answer} disabled={matched.some((prompt) => level.pairs.find((pair) => pair.prompt === prompt)?.match === answer)} onPress={() => choose(answer)} style={[styles.matchCard, { backgroundColor: wrongAnswer === answer ? "#FDE4E8" : palette.cardAlt, borderColor: wrongAnswer === answer ? palette.error : palette.border }]}><Text style={[styles.matchText, { color: wrongAnswer === answer ? palette.error : palette.text }]}>{answer}</Text></Pressable>)}'
new = '{level.answers.map((answer) => { const matchedAnswer = matched.some((prompt) => level.pairs.find((pair) => pair.prompt === prompt)?.match === answer); return <Pressable key={answer} disabled={matchedAnswer} onPress={() => choose(answer)} style={[styles.matchCard, { backgroundColor: wrongAnswer === answer ? "#FDE4E8" : matchedAnswer ? palette.accentSoft : palette.cardAlt, borderColor: wrongAnswer === answer ? palette.error : matchedAnswer ? palette.accent : palette.border }]}><Text style={[styles.matchText, { color: wrongAnswer === answer ? palette.error : matchedAnswer ? palette.accent : palette.text }]}>{answer}</Text>{matchedAnswer ? <AppIcon name="check" color={palette.success} size={17} /> : null}</Pressable>; })}'
if old not in g:
    raise SystemExit('dot answer renderer marker not found')
g = g.replace(old, new, 1)
game_path.write_text(g)
print('Applied repeatable Schedule motion, swipe navigation, hidden Word Trail instructions, and Dot match feedback.')
