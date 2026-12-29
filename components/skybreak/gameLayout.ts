export type SkybreakLetterboxInsets = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

export const SKYBREAK_GAME_ASPECT_RATIO = 4 / 3;

export function getSkybreakLetterboxInsets(
  width: number,
  height: number,
): SkybreakLetterboxInsets {
  const emptyInsets = { top: 0, bottom: 0, left: 0, right: 0 };
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return emptyInsets;
  }

  if (width / height < SKYBREAK_GAME_ASPECT_RATIO) {
    const contentHeight = width / SKYBREAK_GAME_ASPECT_RATIO;
    const verticalInset = Math.max(0, (height - contentHeight) / 2);
    return { ...emptyInsets, top: verticalInset, bottom: verticalInset };
  }

  const contentWidth = height * SKYBREAK_GAME_ASPECT_RATIO;
  const horizontalInset = Math.max(0, (width - contentWidth) / 2);
  return { ...emptyInsets, left: horizontalInset, right: horizontalInset };
}
