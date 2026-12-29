from pathlib import Path

source = Path('/home/ubuntu/work/stutor-mobile/app/chat/[id].tsx').read_text()
target_path = Path('/home/ubuntu/stutor-mobile-v2/app/chat/[id].tsx')
target = target_path.read_text()
start = source.find('const styles = StyleSheet.create({')
end = source.find('\n});\nObject.assign(styles', start)
if start < 0 or end < 0:
    raise SystemExit('original base styles block not found')
base = source[start:end + len('\n});')]
marker = 'Object.assign(styles as Record<string, unknown>, StyleSheet.create({'
if 'const styles = StyleSheet.create({' in target:
    raise SystemExit('target already has base styles')
position = target.find(marker)
if position < 0:
    raise SystemExit('target extension styles marker not found')
target = target[:position] + base + '\n' + target[position:]
# Make the recovered composer layout resilient on narrow mobile/web widths.
target = target.replace('composerIcon: { width: 30, alignItems: "center" }', 'composerIcon: { width: 30, flexShrink: 0, alignItems: "center" }', 1)
target = target.replace('composerInput: { flex: 1, minHeight: 43,', 'composerInput: { flex: 1, minWidth: 0, minHeight: 43,', 1)
target = target.replace('sendButton: { width: 42, height: 42,', 'sendButton: { flexShrink: 0, width: 42, height: 42,', 1)
target_path.write_text(target)
print('restored base chat styles and patched composer layout')
