from pathlib import Path

path = Path('/home/ubuntu/stutor-mobile/app/chat/[id].tsx')
text = path.read_text()
text = text.replace(
    'import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";',
    'import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";',
)
text = text.replace(
    'const transitionToPhoto = (next: number, direction = next > index ? 1 : -1) => {\n    if (next < 0 || next >= items.length || next === index || transitionLock.current) return;\n    transitionLock.current = true;\n    resetZoom();\n    const distance = Math.max(260, viewerWidth);\n    slideX.value = withTiming(direction > 0 ? -distance : distance, { duration: 280 }, (finished) => {',
    'const transitionToPhoto = (next: number, direction = next > index ? 1 : -1) => {\n    if (next < 0 || next >= items.length || next === index || transitionLock.current) return;\n    transitionLock.current = true;\n    scale.value = 1; storedScale.value = 1; translateX.value = 0; translateY.value = 0;\n    const distance = Math.max(260, viewerWidth);\n    slideX.value = withTiming(direction > 0 ? -distance : distance, { duration: 360, easing: Easing.out(Easing.cubic) }, (finished) => {',
)
text = text.replace(
    'const gesture = Gesture.Exclusive(doubleTap, Gesture.Simultaneous(pinch, pan));',
    'const gesture = Gesture.Simultaneous(pinch, pan);',
)
text = text.replace(
    'const inlineImageWidth = Math.min(320, Math.max(238, windowWidth - 76));\n  const inlineImageHeight = Math.round(inlineImageWidth * 0.72);',
    'const inlineImageWidth = Math.min(304, Math.max(226, windowWidth - 92));\n  const inlineImageHeight = Math.round(inlineImageWidth * 0.74);',
)
text = text.replace(
    'const photoGridWidth = Math.min(320, Math.max(238, windowWidth - 76));\n  const photoCellWidth = Math.floor((photoGridWidth - 5) / 2);',
    'const photoGridWidth = Math.min(304, Math.max(226, windowWidth - 92));\n  const photoCellWidth = Math.floor((photoGridWidth - 5) / 2);',
)
text = text.replace('sentPhotoGrid: { width: 320, minHeight: 240', 'sentPhotoGrid: { width: 304, minHeight: 220')
text = text.replace('sentPhotoCell: { width: 157, height: 122', 'sentPhotoCell: { width: 149, height: 110')
text = text.replace('sentPhotoSingle: { width: 320, height: 236', 'sentPhotoSingle: { width: 304, height: 210')
text = text.replace('sentPhotoFeature: { width: 157, height: 245', 'sentPhotoFeature: { width: 149, height: 226')
text = text.replace('composer: { minHeight: 72,', 'composer: { minHeight: 62,')
text = text.replace('composerIcon: { width: 40, height: 44,', 'composerIcon: { width: 38, height: 40,')
text = text.replace('composerInput: { flex: 1, minWidth: 0, minHeight: 44, maxHeight: 104,', 'composerInput: { flex: 1, minWidth: 0, minHeight: 40, maxHeight: 76,')
text = text.replace('sendButton: { flexShrink: 0, width: 44, height: 44,', 'sendButton: { flexShrink: 0, width: 40, height: 40,')
text = text.replace('photoCollageGrid: { minHeight: 190,', 'photoCollageGrid: { minHeight: 156,')
text = text.replace('photoCollageCell: { width: "48.8%", height: 92,', 'photoCollageCell: { width: "48.8%", height: 76,')
text = text.replace('photoCollageSingle: { width: "100%", height: 190', 'photoCollageSingle: { width: "100%", height: 156')
text = text.replace('photoCollageFeature: { width: "48.8%", height: 190', 'photoCollageFeature: { width: "48.8%", height: 156')
path.write_text(text)
print('Applied smooth swipe gesture, compact media groups, and smaller composer sizing.')
