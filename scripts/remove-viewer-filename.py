from pathlib import Path
p = Path('/home/ubuntu/stutor-mobile/app/chat/[id].tsx')
s = p.read_text()
old = 'style={styles.imageViewerName}>{current?.name || "Image"}</Text>'
new = 'style={styles.imageViewerCount}>{items.length > 1 ? `${index + 1} / ${items.length}` : "Photo"}</Text>'
if old not in s:
    raise SystemExit('viewer filename marker not found')
p.write_text(s.replace(old, new, 1))
print('Removed full-screen viewer filename label.')
