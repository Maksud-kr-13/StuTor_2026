from pathlib import Path

path = Path('/home/ubuntu/stutor-mobile-v2/app/chat/[id].tsx')
s = path.read_text()
replacements = {
    'composerIcon: { width: 30, alignItems: "center" }': 'composerIcon: { width: 30, flexShrink: 0, alignItems: "center" }',
    'composerInput: { flex: 1, minHeight: 43,': 'composerInput: { flex: 1, minWidth: 0, minHeight: 43,',
    'sendButton: { width: 42, height: 42,': 'sendButton: { flexShrink: 0, width: 42, height: 42,',
}
for old, new in replacements.items():
    if old not in s:
        raise SystemExit(f'missing source pattern: {old}')
    s = s.replace(old, new, 1)
path.write_text(s)
print('composer layout patched')
