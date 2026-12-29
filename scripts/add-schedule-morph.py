from pathlib import Path

path = Path('/home/ubuntu/stutor-mobile/app/(tabs)/schedule.tsx')
s = path.read_text()

s = s.replace('import type { StuTorPalette } from "@/lib/stutor-utils";\n', 'import type { StuTorPalette } from "@/lib/stutor-utils";\nimport Animated, { Easing, FadeInDown, LinearTransition } from "react-native-reanimated";\n')

intro_open = '<Card style={[styles.intro, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>'
intro_close = '</Card>\n    {isTutor ? <StudentSelector'
if intro_open not in s or intro_close not in s:
    raise SystemExit('intro markers not found')
s = s.replace(intro_open, '<MorphSurface delay={40} testID="schedule-intro-morph">' + intro_open, 1)
s = s.replace(intro_close, '</Card></MorphSurface>\n    {isTutor ? <StudentSelector', 1)

month_open = '<Card style={styles.monthCard}>'
month_close = '</Card>\n    {sharedSlides.length ?'
if month_open not in s or month_close not in s:
    raise SystemExit('month markers not found')
s = s.replace(month_open, '<MorphSurface key={`calendar-${monthOffset}-${activityFilter}`} delay={90} testID="calendar-morph">' + month_open, 1)
s = s.replace(month_close, '</Card></MorphSurface>\n    {sharedSlides.length ?', 1)

carry_open = '<Card style={[styles.carryCard, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>'
carry_close = '</Card>\n    {priorRoutineHistory.length ?'
if carry_open not in s or carry_close not in s:
    raise SystemExit('carry markers not found')
s = s.replace(carry_open, '<MorphSurface delay={140} testID="carry-card-morph">' + carry_open, 1)
s = s.replace(carry_close, '</Card></MorphSurface>\n    {priorRoutineHistory.length ?', 1)

marker = '\nfunction eventAppearsInMonth('
helper = '''\nfunction MorphSurface({ children, delay = 0, testID }: { children: React.ReactNode; delay?: number; testID?: string }) {\n  return <Animated.View testID={testID} entering={FadeInDown.delay(delay).duration(360).easing(Easing.out(Easing.cubic))} layout={LinearTransition.duration(300)}>{children}</Animated.View>;\n}\n'''
if 'function MorphSurface(' not in s:
    if marker not in s:
        raise SystemExit('helper insertion marker not found')
    s = s.replace(marker, helper + marker, 1)

path.write_text(s)
print('Added subtle Schedule morph surfaces for the intro card, calendar, and carry card.')
