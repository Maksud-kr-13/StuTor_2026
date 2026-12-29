from pathlib import Path
p = Path('/home/ubuntu/stutor-mobile/app/(tabs)/schedule.tsx')
s = p.read_text()
old = '<MorphSurface delay={140} testID="carry-card-morph">'
new = '<MorphSurface key={`carry-card-${scheduleEntryKey}`} delay={140} testID="carry-card-morph">'
if old in s and new not in s:
    s = s.replace(old, new, 1)
p.write_text(s)
