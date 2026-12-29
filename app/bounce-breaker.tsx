import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useFocusEffect } from "expo-router";
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View,
  type ViewInstance,
} from "react-native";

import { AppIcon, useStuTorPalette } from "@/components/stutor-ui";
import { ScreenContainer } from "@/components/screen-container";
import { AnimatedGameSprite, type GameSpriteMotion, type RegisterGameSprite } from "@/components/animated-game-sprite";
import { advanceCombo, levelConfig, livesAfterBallDrop, powerupForBrick, resetCombo, resolveBrickBounce, scoreForBrick, type PowerType } from "@/lib/bounce-breaker-logic";
import { hasUsableBoardDimensions, touchXInBoard } from "@/lib/bounce-breaker-render";
import { getBounceBreakerSubsteps } from "@/lib/bounce-breaker-timing";
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming, type SharedValue } from "react-native-reanimated";

const HIGH_SCORE_KEY = "@stutor/bounce-breaker/high-score";
const MUTE_KEY = "@stutor/bounce-breaker/muted";
const START_PADDLE_WIDTH = 0.18;
const TABLET_PADDLE_WIDTH = 0.12;
const TABLET_WIDE_PADDLE_WIDTH = 0.20;
const MAX_LEVEL = 7;
const STARTING_LIVES = 3;
const BALL_SIZE = 16;

type Phase = "menu" | "playing" | "paused" | "resuming" | "lifeLost" | "levelClear" | "over";
type Brick = { id: number; x: number; y: number; width: number; height: number; hitsRemaining: number; wall: boolean; powerup?: PowerType };
type Ball = { id: number; x: number; y: number; vx: number; vy: number; laser: boolean };
type Powerup = { id: number; type: PowerType; x: number; y: number; vy: number };
type Particle = { id: number; x: number; y: number; vx: number; vy: number; ttl: number; color: string };
type BrickTileProps = { brick: Brick; accent: string; borderColor: string };

function sameEntityIds<T extends { id: number }>(left: T[], right: T[]): boolean {
  return left.length === right.length && left.every((item, index) => item.id === right[index]?.id);
}

const POWERUPS: Record<PowerType, { label: string; icon: string; color: string }> = {
  wide: { label: "WIDE PADDLE", icon: "↔", color: "#73D2A4" },
  multi: { label: "MULTI BALL", icon: "✦", color: "#F6C453" },
  slow: { label: "SLOW BALL", icon: "◌", color: "#73B8F6" },
  laser: { label: "LASER BALL", icon: "✦", color: "#FF7F9D" },
  shield: { label: "BALL SHIELD", icon: "⬢", color: "#B795FF" },
};

const BrickTile = memo(function BrickTile({ brick, accent, borderColor }: BrickTileProps) {
  const backgroundColor = brick.wall ? "#080B12" : brick.hitsRemaining >= 3 ? "#E33B4F" : brick.hitsRemaining === 2 ? "#F0B429" : brick.id % 2 ? "#4B8DFF" : accent;
  const outlineColor = brick.wall ? "#000000" : brick.hitsRemaining > 1 ? "#FFE08A" : brick.id % 2 ? "#8CB8FF" : borderColor;
  return <View pointerEvents="none" style={[styles.brick, { left: `${brick.x * 100}%`, top: `${brick.y * 100}%`, width: `${brick.width * 100}%`, height: `${brick.height * 100}%`, backgroundColor, borderColor: outlineColor }]} />;
});

function createBricks(level: number): Brick[] {
  const { rows, columns } = levelConfig(level);
  const width = columns >= 11 ? 0.074 : columns >= 10 ? 0.082 : columns === 9 ? 0.09 : columns === 8 ? 0.102 : 0.115;
  const gap = columns >= 11 ? 0.011 : columns >= 10 ? 0.012 : 0.014;
  const startX = (1 - (columns * width + (columns - 1) * gap)) / 2;
  const centerX = (columns - 1) / 2;
  const centerY = (rows - 1) / 2;
  const bricks = Array.from({ length: rows * columns }, (_, id) => {
    const row = Math.floor(id / columns);
    const column = id % columns;
    const diamondDistance = Math.abs(column - centerX) + Math.abs(row - centerY);
    const basePattern = level % 4 === 1
      ? true
      : level % 4 === 2
        ? (row + column) % 5 !== 0 || row === 0 || row === rows - 1
        : level % 4 === 3
          ? diamondDistance <= Math.max(columns, rows) * 0.72
          : row === 0 || row === rows - 1 || column === 0 || column === columns - 1 || (row + column) % 3 === 0;
    const wallRow = level >= 4 && (row === 1 || (level >= 6 && row === 3) || (level >= 7 && row === 5));
    const gateColumn = (level + row * 2) % columns;
    const pattern = wallRow ? column !== gateColumn && column !== (gateColumn + 1) % columns : basePattern;
    const wall = wallRow && pattern;
    const hitsRemaining = !pattern || wall ? 0 : level >= 6 && row === 0 ? 3 : level >= 4 && (row === 0 || column === 0 || column === columns - 1) ? 2 : 1;
    return { id, x: startX + column * (width + gap), y: 0.07 + row * 0.048, width, height: 0.031, hitsRemaining, wall, powerup: powerupForBrick(id, level) || undefined };
  });
  return bricks;
}

function createBall(id: number, level: number, x = 0.5, y = 0.88, direction = 1): Ball {
  const speed = levelConfig(level).speed;
  return { id, x, y, vx: speed * direction, vy: -speed * 1.15, laser: false };
}

function playSound(player: { seekTo: (seconds: number) => void; play: () => void }, muted: boolean) {
  if (muted) return;
  try { player.seekTo(0); player.play(); } catch { /* sound is optional on unsupported preview devices */ }
}

/* eslint-disable react-hooks/immutability, react-hooks/refs -- Reanimated SharedValues and PanResponder refs are mutated only by timer/gesture callbacks. */
export default function BounceBreakerScreen() {
  const palette = useStuTorPalette();
  const { width, height } = useWindowDimensions();
  const tablet = width >= 768;
  const basePaddleWidth = tablet ? TABLET_PADDLE_WIDTH : START_PADDLE_WIDTH;
  const compact = height < 700;
  const bounceSound = useAudioPlayer(require("../assets/sounds/bounce-breaker/bounce.wav"));
  const breakSound = useAudioPlayer(require("../assets/sounds/bounce-breaker/break.wav"));
  const powerupSound = useAudioPlayer(require("../assets/sounds/bounce-breaker/powerup.wav"));
  const clearSound = useAudioPlayer(require("../assets/sounds/bounce-breaker/level-clear.wav"));
  const [phase, setPhase] = useState<Phase>("menu");
  const [level, setLevel] = useState(1);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [lives, setLives] = useState(STARTING_LIVES);
  const [bestScore, setBestScore] = useState(0);
  const [muted, setMuted] = useState(false);
  const [resumeCountdown, setResumeCountdown] = useState(3);
  const paddleXMotion = useSharedValue(0.5);
  const paddleWidthMotion = useSharedValue(basePaddleWidth);
  const [boardWidth, setBoardWidth] = useState(1);
  const [boardHeight, setBoardHeight] = useState(1);
  const [boardLeft, setBoardLeft] = useState(0);
  const boardRef = useRef<ViewInstance>(null);
  const usePixelBoardLayout = hasUsableBoardDimensions(boardWidth, boardHeight);
  const paddleStyle = useAnimatedStyle(() => ({
    ...(usePixelBoardLayout
      ? {
          left: 0,
          width: paddleWidthMotion.value * boardWidth,
          transform: [{ translateX: (paddleXMotion.value - paddleWidthMotion.value / 2) * boardWidth }],
        }
      : {
          left: `${(paddleXMotion.value - paddleWidthMotion.value / 2) * 100}%`,
          width: `${paddleWidthMotion.value * 100}%`,
        }),
    backgroundColor: palette.accent,
  }), [boardWidth, boardHeight, palette.accent, usePixelBoardLayout]);
  const [balls, setBalls] = useState<Ball[]>([createBall(1, 1)]);
  const [bricks, setBricks] = useState<Brick[]>(() => createBricks(1));
  const [powerups, setPowerups] = useState<Powerup[]>([]);
  const [particles, setParticles] = useState<Particle[]>([]);
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));
  const [activePowerups, setActivePowerups] = useState<PowerType[]>([]);
  const ballRef = useRef(balls);
  const bricksRef = useRef(bricks);
  const powerupsRef = useRef(powerups);
  const paddleXRef = useRef(0.5);
  const paddleWidthRef = useRef(basePaddleWidth);
  const scoreRef = useRef(score);
  const comboRef = useRef(0);
  const wideUntilRef = useRef(0);
  const slowUntilRef = useRef(0);
  const laserUntilRef = useRef(0);
  const shieldRef = useRef(false);
  const activePowerupsRef = useRef<PowerType[]>([]);
  const particleId = useRef(1);
  const lastBrickSoundAtRef = useRef(0);
  const lastImpactShakeAtRef = useRef(0);
  const particlesRef = useRef(particles);
  const spawnedParticlesRef = useRef<Particle[]>([]);
  const ballMotionRef = useRef(new Map<number, SharedValue<GameSpriteMotion>>());
  const powerupMotionRef = useRef(new Map<number, SharedValue<GameSpriteMotion>>());
  const particleMotionRef = useRef(new Map<number, SharedValue<GameSpriteMotion>>());
  const paddleGlideFrameRef = useRef<number | null>(null);
  const registerBallMotion = useCallback<RegisterGameSprite>((id, motion) => { if (motion) ballMotionRef.current.set(id, motion); else ballMotionRef.current.delete(id); }, []);
  const registerPowerupMotion = useCallback<RegisterGameSprite>((id, motion) => { if (motion) powerupMotionRef.current.set(id, motion); else powerupMotionRef.current.delete(id); }, []);
  const registerParticleMotion = useCallback<RegisterGameSprite>((id, motion) => { if (motion) particleMotionRef.current.set(id, motion); else particleMotionRef.current.delete(id); }, []);
  const bestScoreRef = useRef(bestScore);
  const bestScoreSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const livesRef = useRef(lives);
  const mutedRef = useRef(muted);
  const levelRef = useRef(level);
  const nextBallId = useRef(3);
  const nextPowerupId = useRef(1);
  const simulationGenerationRef = useRef(0);
  const simulationFrameRef = useRef<number | null>(null);
  const lifeLossHandledRef = useRef(false);

  useEffect(() => () => {
    if (paddleGlideFrameRef.current !== null) cancelAnimationFrame(paddleGlideFrameRef.current);
    if (bestScoreSaveTimerRef.current !== null) {
      clearTimeout(bestScoreSaveTimerRef.current);
      bestScoreSaveTimerRef.current = null;
      void AsyncStorage.setItem(HIGH_SCORE_KEY, String(bestScoreRef.current)).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    void AsyncStorage.multiGet([HIGH_SCORE_KEY, MUTE_KEY]).then(([high, mute]) => {
      const hydratedBest = Math.max(Number(high[1] || 0), bestScoreRef.current);
      setBestScore(hydratedBest);
      bestScoreRef.current = hydratedBest;
      setMuted(mute[1] === "true");
      mutedRef.current = mute[1] === "true";
    });
    void setAudioModeAsync({ playsInSilentMode: true });
  }, []);

  const syncBest = (nextScore: number) => {
    if (nextScore <= bestScoreRef.current) return;
    bestScoreRef.current = nextScore;
    if (bestScoreSaveTimerRef.current !== null) clearTimeout(bestScoreSaveTimerRef.current);
    bestScoreSaveTimerRef.current = setTimeout(() => {
      bestScoreSaveTimerRef.current = null;
      void AsyncStorage.setItem(HIGH_SCORE_KEY, String(bestScoreRef.current)).catch(() => undefined);
    }, 2000);
  };

  const flushBestScore = (nextScore = bestScoreRef.current) => {
    if (nextScore > bestScoreRef.current) bestScoreRef.current = nextScore;
    if (bestScoreSaveTimerRef.current !== null) clearTimeout(bestScoreSaveTimerRef.current);
    bestScoreSaveTimerRef.current = null;
    void AsyncStorage.setItem(HIGH_SCORE_KEY, String(bestScoreRef.current)).catch(() => undefined);
  };

  const spawnParticles = (x: number, y: number, color: string) => {
    const burst = Array.from({ length: 3 }, (_, index) => ({ id: particleId.current++, x, y, vx: Math.cos(index * Math.PI / 4) * 0.004, vy: Math.sin(index * Math.PI / 4) * 0.004, ttl: 1, color }));
    spawnedParticlesRef.current = [...spawnedParticlesRef.current, ...burst].slice(-28);
    const now = Date.now();
    if (now - lastImpactShakeAtRef.current >= 85) {
      lastImpactShakeAtRef.current = now;
      cancelAnimation(shake);
      shake.value = withSequence(
        withTiming(3, { duration: 45, easing: Easing.out(Easing.cubic) }),
        withTiming(-2, { duration: 55, easing: Easing.inOut(Easing.cubic) }),
        withTiming(0, { duration: 80, easing: Easing.out(Easing.cubic) }),
      );
    }
  };

  const resetRun = (nextLevel = 1, keepScore = false) => {
    lifeLossHandledRef.current = false;
    const nextBricks = createBricks(nextLevel);
    const nextBall = createBall(1, nextLevel);
    levelRef.current = nextLevel;
    ballRef.current = [nextBall];
    bricksRef.current = nextBricks;
    powerupsRef.current = [];
    paddleXRef.current = 0.5;
    paddleWidthRef.current = basePaddleWidth;
    paddleXMotion.value = 0.5;
    paddleWidthMotion.value = basePaddleWidth;
    setLevel(nextLevel);
    setBalls([nextBall]);
    setBricks(nextBricks);
    setPowerups([]);
    paddleXMotion.value = 0.5;
    paddleWidthMotion.value = basePaddleWidth;
    setActivePowerups([]);
    activePowerupsRef.current = [];
    comboRef.current = 0;
    setCombo(0);
    wideUntilRef.current = 0;
    slowUntilRef.current = 0;
    laserUntilRef.current = 0;
    shieldRef.current = false;
    nextBallId.current = 3;
    nextPowerupId.current = 1;
    particlesRef.current = [];
    spawnedParticlesRef.current = [];
    cancelAnimation(shake);
    shake.value = 0;
    setParticles([]);
    if (!keepScore) {
      scoreRef.current = 0;
      setScore(0);
      livesRef.current = STARTING_LIVES;
      setLives(STARTING_LIVES);
    }
  };

  const startRun = () => { resetRun(1); setPhase("playing"); };

  useFocusEffect(useCallback(() => {
    setBestScore(bestScoreRef.current);
    return () => {
      // Invalidate the current callback before a blur can let one more frame tick.
      flushBestScore();
      simulationGenerationRef.current += 1;
      if (simulationFrameRef.current !== null) cancelAnimationFrame(simulationFrameRef.current);
      simulationFrameRef.current = null;
      if (paddleGlideFrameRef.current !== null) cancelAnimationFrame(paddleGlideFrameRef.current);
      paddleGlideFrameRef.current = null;
      setPhase((current) => current === "playing" || current === "resuming" ? "paused" : current);
    };
  }, []));

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") return;
      // AppState can suspend RAF without running the phase effect first. Invalidate
      // the callback and cancel both loops so a stale resume cannot advance gameplay.
      flushBestScore();
      simulationGenerationRef.current += 1;
      if (simulationFrameRef.current !== null) cancelAnimationFrame(simulationFrameRef.current);
      simulationFrameRef.current = null;
      if (paddleGlideFrameRef.current !== null) cancelAnimationFrame(paddleGlideFrameRef.current);
      paddleGlideFrameRef.current = null;
      setPhase((current) => current === "playing" || current === "resuming" ? "paused" : current);
    });
    return () => subscription.remove();
  }, []);

  const continueAfterLifeLost = () => {
    lifeLossHandledRef.current = false;
    const retryBall = createBall(nextBallId.current++, levelRef.current, paddleXRef.current, 0.88, livesRef.current % 2 ? 1 : -1);
    ballRef.current = [retryBall];
    setBalls([retryBall]);
    setPhase("playing");
  };
  const continueLevel = () => {
    if (level >= MAX_LEVEL) { setPhase("over"); return; }
    resetRun(level + 1, true);
    setPhase("playing");
  };

  const beginResume = () => {
    setResumeCountdown(3);
    setPhase("resuming");
  };
  const togglePause = () => {
    if (phase === "playing") setPhase("paused");
    else if (phase === "paused") beginResume();
  };

  useEffect(() => {
    if (phase !== "resuming") return undefined;
    const timer = setTimeout(() => {
      if (resumeCountdown <= 1) {
        setResumeCountdown(0);
        setPhase("playing");
      } else {
        setResumeCountdown((value) => value - 1);
      }
    }, 650);
    return () => clearTimeout(timer);
  }, [phase, resumeCountdown]);

  const toggleMute = () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    void AsyncStorage.setItem(MUTE_KEY, String(next));
  };

  useEffect(() => {
    if (phase !== "playing") return;
    const generation = ++simulationGenerationRef.current;
    let previousTime: number | null = null;

    const refreshActivePowerups = (now: number) => {
      const active: PowerType[] = [];
      if (now < wideUntilRef.current) active.push("wide");
      if (now < slowUntilRef.current) active.push("slow");
      if (now < laserUntilRef.current) active.push("laser");
      if (shieldRef.current) active.push("shield");
      const previous = activePowerupsRef.current;
      if (previous.length !== active.length || previous.some((value, index) => value !== active[index])) {
        activePowerupsRef.current = active;
        setActivePowerups(active);
      }
      return active;
    };

    const tick = (time: number) => {
      if (generation !== simulationGenerationRef.current) return;
      const frameSteps = getBounceBreakerSubsteps(previousTime, time);
      previousTime = time;
      for (const frameStep of frameSteps) {
        const now = Date.now();
        const currentBalls = ballRef.current;
        const nextBalls: Ball[] = [];
        let nextBricks = bricksRef.current;
        const currentPowerups = powerupsRef.current;
        const nextPowerups: Powerup[] = currentPowerups.length ? [] : currentPowerups;
        for (const powerup of currentPowerups) {
          const nextY = powerup.y + powerup.vy * frameStep;
          if (nextY < 1.04) nextPowerups.push({ ...powerup, y: nextY });
        }
        let nextScore = scoreRef.current;
        let nextCombo = comboRef.current;
        const motionScale = now < slowUntilRef.current ? 0.68 : 1;
        const currentParticles = particlesRef.current;
        const movedParticles: Particle[] = currentParticles.length ? [] : currentParticles;
        for (const particle of currentParticles) {
          const ttl = particle.ttl - 0.07 * frameStep;
          if (ttl > 0) movedParticles.push({ ...particle, x: particle.x + particle.vx * frameStep, y: particle.y + particle.vy * frameStep, ttl });
        }

        for (const ball of currentBalls) {
          const previousX = ball.x;
          const previousY = ball.y;
          const next = { ...ball, x: ball.x + ball.vx * frameStep * motionScale, y: ball.y + ball.vy * frameStep * motionScale, laser: now < laserUntilRef.current };
          if (next.x <= 0.025 || next.x >= 0.975) {
            next.x = Math.max(0.025, Math.min(0.975, next.x));
            next.vx *= -1;
            playSound(bounceSound, mutedRef.current);
          }
          if (next.y <= 0.03) {
            next.y = 0.03;
            next.vy = Math.abs(next.vy);
            playSound(bounceSound, mutedRef.current);
          }
          const paddleTop = 0.92;
          if (next.vy > 0 && next.y >= paddleTop - 0.025 && next.y <= paddleTop + 0.04 && Math.abs(next.x - paddleXRef.current) <= paddleWidthRef.current / 2 + 0.025) {
            next.y = paddleTop - 0.026;
            next.vy = -Math.abs(next.vy) * 1.008;
            next.vx += (next.x - paddleXRef.current) * 0.004;
            const speed = Math.hypot(next.vx, next.vy);
            const maxSpeed = levelConfig(levelRef.current).speed * 1.9;
            if (speed > maxSpeed) {
              next.vx = (next.vx / speed) * maxSpeed;
              next.vy = (next.vy / speed) * maxSpeed;
            }
            playSound(bounceSound, mutedRef.current);
          }
          if (next.vy > 0 && shieldRef.current && next.y >= 0.965) {
            next.y = 0.962;
            next.vy = -Math.abs(next.vy);
            shieldRef.current = false;
            playSound(powerupSound, mutedRef.current);
            spawnParticles(next.x, 0.965, POWERUPS.shield.color);
          }
          let hitBrick: Brick | undefined;
          for (const brick of nextBricks) {
            if ((brick.wall || brick.hitsRemaining > 0) && next.x >= brick.x - 0.018 && next.x <= brick.x + brick.width + 0.018 && next.y >= brick.y - 0.025 && next.y <= brick.y + brick.height + 0.025) {
              hitBrick = brick;
              break;
            }
          }
          if (hitBrick) {
            const destroyed = !hitBrick.wall && (hitBrick.hitsRemaining <= 1 || next.laser);
            if (!hitBrick.wall) nextBricks = nextBricks.map((brick) => brick.id === hitBrick.id ? { ...brick, hitsRemaining: next.laser ? 0 : Math.max(0, brick.hitsRemaining - 1) } : brick);
            if (next.laser && !hitBrick.wall) {
              next.y += next.vy > 0 ? 0.03 : -0.03;
            } else {
              const bounced = resolveBrickBounce({ x: next.x, y: next.y, vx: next.vx, vy: next.vy }, hitBrick, previousX, previousY);
              next.x = bounced.x;
              next.y = bounced.y;
              next.vx = bounced.vx;
              next.vy = bounced.vy;
            }
            const comboBeforeHit = nextCombo;
            if (destroyed) {
              nextCombo = advanceCombo(nextCombo);
              nextScore += scoreForBrick(levelRef.current, comboBeforeHit, next.laser);
            } else if (!hitBrick.wall) {
              nextScore += Math.max(4, Math.round(scoreForBrick(levelRef.current, 0, false) * 0.35));
            }
            if (now - lastBrickSoundAtRef.current >= 55) {
              lastBrickSoundAtRef.current = now;
              playSound(hitBrick.wall ? bounceSound : destroyed ? breakSound : bounceSound, mutedRef.current);
            }
            if (destroyed) {
              spawnParticles(hitBrick.x + hitBrick.width / 2, hitBrick.y + hitBrick.height / 2, hitBrick.id % 2 ? palette.accent : palette.accent2);

              const powerType = hitBrick.powerup;
              if (powerType) {
                nextPowerups.push({ id: nextPowerupId.current++, type: powerType, x: hitBrick.x + hitBrick.width / 2, y: hitBrick.y + 0.03, vy: 0.0032 });
              }
            }
          }
          if (next.y <= 1.04) nextBalls.push(next);
        }

        const collected: PowerType[] = [];
        const fallingPowerups = nextPowerups.length ? nextPowerups.splice(0, nextPowerups.length) : nextPowerups;
        for (const powerup of fallingPowerups) {
          const caught = powerup.y >= 0.88 && Math.abs(powerup.x - paddleXRef.current) <= paddleWidthRef.current / 2 + 0.035;
          if (caught) collected.push(powerup.type);
          else if (powerup.y < 1.04) nextPowerups.push(powerup);
        }
        if (collected.length) {
          playSound(powerupSound, mutedRef.current);
          const primary = collected[collected.length - 1];
          if (primary === "wide") wideUntilRef.current = Math.max(wideUntilRef.current, now + 9000);
          if (primary === "slow") slowUntilRef.current = Math.max(slowUntilRef.current, now + 7000);
          if (primary === "laser") laserUntilRef.current = Math.max(laserUntilRef.current, now + 7000);
          if (primary === "shield") shieldRef.current = true;
          if (primary === "multi") {
            const source = nextBalls[0] || createBall(1, levelRef.current, paddleXRef.current, 0.88, 1);
            nextBalls.push({ ...source, id: nextBallId.current++, vx: -source.vx, vy: source.vy * 1.02 });
          }
        }

        const targetPaddleWidth = now < wideUntilRef.current ? (tablet ? TABLET_WIDE_PADDLE_WIDTH : 0.28) : basePaddleWidth;
        if (paddleWidthRef.current !== targetPaddleWidth) {
          paddleWidthRef.current = targetPaddleWidth;
          const centeredPaddleX = Math.max(targetPaddleWidth / 2, Math.min(1 - targetPaddleWidth / 2, paddleXRef.current));
          if (centeredPaddleX !== paddleXRef.current) {
            paddleXRef.current = centeredPaddleX;
            paddleXMotion.value = centeredPaddleX;
          }
          paddleWidthMotion.value = targetPaddleWidth;
        }
        let active = refreshActivePowerups(now);
        const laserActive = active.includes("laser");
        const normalizedBalls = nextBalls.map((ball) => ({ ...ball, laser: laserActive }));
        const spawnedParticles = spawnedParticlesRef.current;
        spawnedParticlesRef.current = [];
        const nextParticles = movedParticles.length || spawnedParticles.length
          ? [...movedParticles, ...spawnedParticles].slice(-28)
          : movedParticles;
        if (nextScore !== scoreRef.current) {
          scoreRef.current = nextScore;
          setScore(nextScore);
          syncBest(nextScore);
        }
        if (nextBricks.every((brick) => brick.wall || brick.hitsRemaining <= 0)) {
          scoreRef.current = nextScore;
          setScore(nextScore);
          flushBestScore(nextScore);
          setBestScore(bestScoreRef.current);
          playSound(clearSound, mutedRef.current);
          setPhase("levelClear");
        } else if (!normalizedBalls.length && !lifeLossHandledRef.current) {
          lifeLossHandledRef.current = true;
          const nextLives = livesAfterBallDrop(livesRef.current);
          nextCombo = resetCombo();
          scoreRef.current = nextScore;
          setScore(nextScore);
          flushBestScore(nextScore);
          setBestScore(bestScoreRef.current);
          livesRef.current = nextLives;
          setLives(nextLives);
          setPhase(nextLives > 0 ? "lifeLost" : "over");
        }

        const bricksChanged = nextBricks !== bricksRef.current;
        const ballsChanged = !sameEntityIds(ballRef.current, normalizedBalls);
        const powerupsChanged = !sameEntityIds(powerupsRef.current, nextPowerups);
        const particlesChanged = !sameEntityIds(particlesRef.current, nextParticles);
        const comboChanged = nextCombo !== comboRef.current;
        bricksRef.current = nextBricks;
        ballRef.current = normalizedBalls;
        powerupsRef.current = nextPowerups;
        scoreRef.current = nextScore;
        comboRef.current = nextCombo;
        particlesRef.current = nextParticles;
        if (bricksChanged) setBricks(nextBricks);
        if (ballsChanged) setBalls(normalizedBalls);
        if (powerupsChanged) setPowerups(nextPowerups);
        if (comboChanged) setCombo(nextCombo);
        if (particlesChanged) setParticles(nextParticles);
        for (const ball of normalizedBalls) ballMotionRef.current.get(ball.id) && (ballMotionRef.current.get(ball.id)!.value = { x: ball.x, y: ball.y, laser: ball.laser });
        for (const powerup of nextPowerups) powerupMotionRef.current.get(powerup.id) && (powerupMotionRef.current.get(powerup.id)!.value = { x: powerup.x, y: powerup.y });
        for (const particle of nextParticles) particleMotionRef.current.get(particle.id) && (particleMotionRef.current.get(particle.id)!.value = { x: particle.x, y: particle.y, ttl: particle.ttl });
      }
      simulationFrameRef.current = requestAnimationFrame(tick);
    };

    simulationFrameRef.current = requestAnimationFrame(tick);
    return () => {
      if (generation === simulationGenerationRef.current) simulationGenerationRef.current += 1;
      if (simulationFrameRef.current !== null) cancelAnimationFrame(simulationFrameRef.current);
      simulationFrameRef.current = null;
    };
  }, [basePaddleWidth, phase, palette.accent, palette.accent2, tablet]);

  const movePaddleTo = useCallback((touchX: number) => {
    const localX = Math.max(0, Math.min(boardWidth, touchX));
    const next = Math.max(paddleWidthRef.current / 2, Math.min(1 - paddleWidthRef.current / 2, localX / boardWidth));
    paddleXRef.current = next;
    paddleXMotion.value = next;
  }, [boardWidth, paddleXMotion]);
  const nudgePaddle = (direction: -1 | 1) => {
    if (phase !== "playing") return;
    const next = Math.max(paddleWidthRef.current / 2, Math.min(1 - paddleWidthRef.current / 2, paddleXRef.current + direction * 0.018));
    paddleXRef.current = next;
    paddleXMotion.value = next;
  };
  const stopPaddleGlide = () => {
    if (paddleGlideFrameRef.current !== null) cancelAnimationFrame(paddleGlideFrameRef.current);
    paddleGlideFrameRef.current = null;
  };
  const startPaddleGlide = (direction: -1 | 1) => {
    stopPaddleGlide();
    if (phase !== "playing") return;
    const glide = () => {
      nudgePaddle(direction);
      paddleGlideFrameRef.current = requestAnimationFrame(glide);
    };
    glide();
  };
  const getGestureBoardX = useCallback((locationX: number, pageX: number, fallbackX: number) => touchXInBoard({
    locationX,
    pageX,
    boardLeft,
    fallbackX,
  }), [boardLeft]);
  const paddleGesture = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => phase === "playing",
    onMoveShouldSetPanResponder: () => phase === "playing",
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event, gestureState) => {
      const localX = getGestureBoardX(event.nativeEvent.locationX, event.nativeEvent.pageX, gestureState.x0 - boardLeft);
      movePaddleTo(localX);
    },
    onPanResponderMove: (event, gestureState) => {
      const localX = getGestureBoardX(event.nativeEvent.locationX, event.nativeEvent.pageX, gestureState.moveX - boardLeft);
      movePaddleTo(localX);
    },
  }), [boardLeft, getGestureBoardX, movePaddleTo, phase]);

  const visibleBricks = bricks.filter((brick) => brick.wall || brick.hitsRemaining > 0);
  const gameTitle = phase === "paused" ? "Game paused" : phase === "resuming" ? "Get ready" : phase === "lifeLost" ? "Life lost" : phase === "levelClear" ? `Level ${level} clear` : phase === "over" ? (visibleBricks.length === 0 ? "Arcade complete" : "Ball dropped") : "Bounce Breaker";
  const overlayTitle = phase === "menu" ? "Break the study blocks" : phase === "paused" ? "Take a breath" : phase === "resuming" ? String(resumeCountdown) : phase === "lifeLost" ? `${lives} lives remaining` : phase === "levelClear" ? `Level ${Math.min(level + 1, MAX_LEVEL)} ready` : visibleBricks.length === 0 ? "Perfect arcade run" : "Nice try";
  const overlayBody = phase === "menu" ? `Start small, grow your paddle with powerups, and clear ${MAX_LEVEL} levels.` : phase === "paused" ? "Your score, ball positions, powerups, and combo are safely frozen." : phase === "lifeLost" ? "The ball missed the paddle. Take a breath, then tap below to launch the next ball." : phase === "levelClear" ? level >= MAX_LEVEL ? "You cleared every level. Your best score is saved locally." : "The next level adds a denser pattern and a little more speed." : `Final score: ${score}. Best score: ${bestScore}.`;

  return (
    <ScreenContainer edges={["top", "bottom", "left", "right"]} containerClassName="bg-background">
      <Animated.View style={[styles.screen, compact && styles.screenCompact, { paddingTop: compact ? 6 : 10, paddingBottom: compact ? 6 : 10 }, shakeStyle]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to secret menu" onPress={() => router.back()} style={({ pressed }) => [styles.back, pressed && styles.pressed]}><AppIcon name="arrow-back" color={palette.text} size={20} /></Pressable>
          <View style={styles.headerCopy}><Text style={[styles.kicker, { color: palette.accent }]}>SECRET ARCADE · LEVEL {level}/{MAX_LEVEL}</Text><Text style={[styles.title, { color: palette.text }]}>{gameTitle}</Text></View>
          {phase === "playing" || phase === "paused" ? <Pressable accessibilityRole="button" accessibilityLabel={phase === "paused" ? "Resume game" : "Pause game"} onPress={togglePause} style={[styles.iconButton, { backgroundColor: palette.cardAlt }]}><AppIcon name={phase === "paused" ? "play-arrow" : "pause"} color={palette.accent} size={18} /></Pressable> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={muted ? "Turn sound on" : "Mute game sounds"} onPress={toggleMute} style={[styles.iconButton, { backgroundColor: palette.cardAlt }]}><AppIcon name={muted ? "volume-off" : "volume-up"} color={palette.accent} size={18} /></Pressable>
          {tablet ? <View style={[styles.tabletHeaderStats, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}><View style={styles.tabletHeaderScore}><Text style={[styles.scoreLabel, { color: palette.muted }]}>SCORE</Text><Text style={[styles.score, { color: palette.accent }]}>{score}</Text></View><View style={[styles.tabletHeaderDivider, { backgroundColor: palette.border }]} /><LifeHearts lives={lives} animateEmpty={phase === "lifeLost"} /></View> : null}
          {!tablet ? <View style={[styles.livesPill, { backgroundColor: palette.cardAlt }]}><LifeHearts lives={lives} animateEmpty={phase === "lifeLost"} /></View> : null}
          {!tablet ? <View style={[styles.scorePill, { backgroundColor: palette.accentSoft }]}><Text style={[styles.scoreLabel, { color: palette.muted }]}>{combo > 1 ? `COMBO ×${combo}` : "SCORE"}</Text><Text style={[styles.score, { color: palette.accent }]}>{score}</Text></View> : null}
        </View>
          <View style={[styles.gameArea, tablet && styles.gameAreaTablet]}>
            <View style={[styles.boardColumn, tablet && styles.boardColumnTablet]}>
            <View ref={boardRef} onLayout={({ nativeEvent: { layout } }) => {
              setBoardWidth((previous) => previous === layout.width ? previous : Math.max(1, layout.width));
              setBoardHeight((previous) => previous === layout.height ? previous : Math.max(1, layout.height));
              boardRef.current?.measureInWindow((x, _y, measuredWidth, measuredHeight) => {
                setBoardLeft((previous) => previous === x ? previous : x);
                setBoardWidth((previous) => previous === measuredWidth ? previous : Math.max(1, measuredWidth));
                setBoardHeight((previous) => previous === measuredHeight ? previous : Math.max(1, measuredHeight));
              });
            }} {...paddleGesture.panHandlers} style={[styles.board, compact && styles.boardCompact, { backgroundColor: palette.cardAlt, borderColor: palette.border }]}>
              <View pointerEvents="none" style={styles.boardGlow} />
              {visibleBricks.map((brick) => <BrickTile key={brick.id} brick={brick} accent={palette.accent} borderColor={palette.border} />)}
              {powerups.map((powerup) => <AnimatedGameSprite key={powerup.id} id={powerup.id} initial={powerup} register={registerPowerupMotion} boardWidth={boardWidth} boardHeight={boardHeight} style={[styles.powerup, { backgroundColor: POWERUPS[powerup.type].color }]}><Text style={styles.powerupText}>{POWERUPS[powerup.type].icon}</Text></AnimatedGameSprite>)}
              {particles.map((particle) => <AnimatedGameSprite key={particle.id} id={particle.id} initial={particle} register={registerParticleMotion} boardWidth={boardWidth} boardHeight={boardHeight} style={[styles.particle, { backgroundColor: particle.color }]} />)}
              {balls.map((ball) => <AnimatedGameSprite key={ball.id} id={ball.id} initial={ball} register={registerBallMotion} boardWidth={boardWidth} boardHeight={boardHeight} style={styles.ball} fillColor={palette.warning} laserColor="#FF7F9D" />)}
              <Animated.View pointerEvents="none" style={[styles.paddle, tablet && styles.paddleTablet, paddleStyle]} />
              {activePowerups.includes("shield") ? <View pointerEvents="none" style={[styles.floorShield, { backgroundColor: POWERUPS.shield.color }]} /> : null}
              {activePowerups.length ? <View pointerEvents="none" style={styles.activeRow}>{activePowerups.map((power) => <View key={power} style={[styles.activePill, { backgroundColor: POWERUPS[power].color }]}><Text style={styles.activeText}>{POWERUPS[power].icon} {POWERUPS[power].label}</Text></View>)}</View> : null}
              {phase !== "playing" ? <View style={[styles.overlay, { backgroundColor: palette.card + "E8" }]}><Text style={[styles.overlayKicker, { color: palette.accent }]}>{phase === "menu" ? "ONE-THUMB ARCADE" : phase === "paused" ? "SESSION PAUSED" : phase === "resuming" ? "GET READY" : phase === "lifeLost" ? "LIFE LOST" : phase === "levelClear" ? "LEVEL COMPLETE" : "ROUND COMPLETE"}</Text><Text style={[styles.overlayTitle, phase === "resuming" && styles.resumeNumber, { color: palette.text }]}>{overlayTitle}</Text>{phase !== "resuming" ? <><Text style={[styles.overlayBody, { color: palette.muted }]}>{overlayBody}</Text><View style={styles.bestRow}><Text style={[styles.bestLabel, { color: palette.muted }]}>LOCAL BEST</Text><Text style={[styles.bestValue, { color: palette.accent }]}>{bestScore}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={phase === "paused" ? "Resume game" : phase === "lifeLost" ? `Play with ${lives} lives remaining` : phase === "menu" ? "Start Bounce Breaker" : phase === "levelClear" && level < MAX_LEVEL ? "Continue to next level" : "Play Bounce Breaker again"} onPress={phase === "paused" ? togglePause : phase === "lifeLost" ? continueAfterLifeLost : phase === "levelClear" ? continueLevel : startRun} style={[styles.startButton, { backgroundColor: palette.accent }]}><AppIcon name={phase === "paused" || phase === "lifeLost" ? "play-arrow" : phase === "levelClear" ? "arrow-forward" : phase === "menu" ? "sports-tennis" : "replay"} color="#FFFFFF" size={20} /><Text style={styles.startText}>{phase === "paused" ? "Resume game" : phase === "lifeLost" ? `Play with ${lives} lives` : phase === "levelClear" && level < MAX_LEVEL ? "Next level" : phase === "levelClear" ? "Play again" : phase === "menu" ? "Start Bounce Breaker" : "Play again"}</Text></Pressable></> : null}</View> : null}
            </View>
          </View>
          {tablet ? <>
            <View style={styles.tabletLeftControl}>
              <Pressable accessibilityRole="button" accessibilityLabel="Move paddle left" onPressIn={() => startPaddleGlide(-1)} onPressOut={stopPaddleGlide} style={[styles.directionButton, { backgroundColor: palette.accentSoft, borderColor: palette.border }]}><AppIcon name="chevron-left" color={palette.accent} size={28} /></Pressable>
            </View>
            <View style={styles.tabletRightControl}>
              <Pressable accessibilityRole="button" accessibilityLabel="Move paddle right" onPressIn={() => startPaddleGlide(1)} onPressOut={stopPaddleGlide} style={[styles.directionButton, { backgroundColor: palette.accentSoft, borderColor: palette.border }]}><AppIcon name="chevron-right" color={palette.accent} size={28} /></Pressable>
            </View>
          </> : null}
        </View>
        <Text style={[styles.hint, { color: palette.muted }]}>{phase === "playing" ? `Drag to guide the paddle · ${visibleBricks.length} blocks left${combo > 1 ? ` · ×${combo} combo` : ""}` : "No scrolling · skill combos, powerups, particles, sound, and local best score"}</Text>
      </Animated.View>
    </ScreenContainer>
  );
}

/* eslint-enable react-hooks/immutability, react-hooks/refs */
function LifeHearts({ lives, animateEmpty }: { lives: number; animateEmpty: boolean }) {
  const palette = useStuTorPalette();
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (!animateEmpty) return;
    pulse.value = withSequence(withTiming(1.35, { duration: 180, easing: Easing.out(Easing.cubic) }), withTiming(1, { duration: 360, easing: Easing.inOut(Easing.cubic) }));
  }, [animateEmpty, lives, pulse]);
  const emptyStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }], opacity: 0.55 + (pulse.value - 1) * 0.9 }));
  return <View style={styles.heartRow}>{[0, 1, 2].map((index) => <Animated.Text key={index} style={[styles.heart, { color: index < lives ? "#FF6B81" : palette.muted + "88" }, index === lives && animateEmpty && emptyStyle]}>{index < lives ? "♥" : "♡"}</Animated.Text>)}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 18, overflow: "hidden" },
  screenCompact: { paddingHorizontal: 12 },
  header: { width: "100%", flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 10 },
  back: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  iconButton: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.7 },
  headerCopy: { flex: 1 },
  kicker: { fontSize: 8, letterSpacing: 1.1, fontWeight: "900" },
  title: { fontSize: 20, lineHeight: 25, fontWeight: "900" },
  scorePill: { minWidth: 58, borderRadius: 13, paddingHorizontal: 9, paddingVertical: 4, alignItems: "center" },
  gameArea: { flex: 1, width: "100%" },
  gameAreaTablet: { position: "relative", alignItems: "center" },
  boardColumn: { flex: 1, width: "100%" },
  boardColumnTablet: { flex: 1, width: "72%", height: "100%", maxWidth: 780, alignSelf: "center" },
  tabletLeftControl: { position: "absolute", left: "16%", top: "50%", marginTop: -28 },
  tabletHeaderStats: { minWidth: 112, height: 36, borderRadius: 12, borderWidth: 1, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  tabletHeaderScore: { alignItems: "center", justifyContent: "center" },
  tabletHeaderDivider: { width: 1, height: 20 },
  tabletRightControl: { position: "absolute", right: "16%", top: "50%", marginTop: -28 },
  directionButton: { width: 56, height: 56, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  scoreLabel: { fontSize: 7, letterSpacing: 0.8, fontWeight: "900" },
  score: { fontSize: 17, lineHeight: 20, fontWeight: "900" },
  livesPill: { minWidth: 48, borderRadius: 13, paddingHorizontal: 8, paddingVertical: 7, alignItems: "center" },
  heartRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  heart: { fontSize: 16, lineHeight: 19, fontWeight: "900" },
  board: { flex: 1, width: "100%", minHeight: 360, borderWidth: 1, borderRadius: 26, overflow: "hidden", position: "relative" },
  boardCompact: { minHeight: 300, borderRadius: 20 },
  boardGlow: { position: "absolute", left: "10%", right: "10%", top: "4%", height: "36%", borderRadius: 999, backgroundColor: "#657EEB18" },
  brick: { position: "absolute", borderRadius: 4, borderWidth: 1, opacity: 0.96, shadowColor: "#FFFFFF", shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  ball: { position: "absolute", width: BALL_SIZE, height: BALL_SIZE, marginLeft: -BALL_SIZE / 2, marginTop: -BALL_SIZE / 2, borderRadius: BALL_SIZE / 2, borderWidth: 2, borderColor: "#FFFFFFCC", shadowColor: "#F6C453", shadowOpacity: 0.9, shadowRadius: 12, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
  paddle: { position: "absolute", bottom: "6%", height: 13, borderRadius: 8, shadowColor: "#657EEB", shadowOpacity: 0.85, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 5 },
  paddleTablet: { height: 17, borderRadius: 10 },
  powerup: { position: "absolute", width: 29, height: 29, marginLeft: -14, marginTop: -14, borderRadius: 10, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#FFFFFFAA" },
  powerupText: { color: "#132044", fontSize: 16, fontWeight: "900" },
  particle: { position: "absolute", width: 7, height: 7, marginLeft: -3, marginTop: -3, borderRadius: 4 },
  floorShield: { position: "absolute", left: "4%", right: "4%", bottom: "4%", height: 6, borderRadius: 6, opacity: 0.95, shadowColor: "#B795FF", shadowOpacity: 0.9, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 8 },
  activeRow: { position: "absolute", top: 12, left: 12, right: 12, flexDirection: "row", flexWrap: "wrap", gap: 5 },
  activePill: { borderRadius: 9, paddingHorizontal: 7, paddingVertical: 4 },
  activeText: { color: "#10203F", fontSize: 8, fontWeight: "900" },
  overlay: { position: "absolute", left: 16, right: 16, top: "12%", padding: 21, borderRadius: 22, alignItems: "center", gap: 8 },
  overlayKicker: { fontSize: 9, letterSpacing: 1.3, fontWeight: "900" },
  overlayTitle: { fontSize: 22, lineHeight: 27, fontWeight: "900", textAlign: "center" },
  resumeNumber: { fontSize: 58, lineHeight: 66 },
  overlayBody: { fontSize: 12, lineHeight: 18, fontWeight: "600", textAlign: "center" },
  bestRow: { flexDirection: "row", alignItems: "baseline", gap: 8, marginTop: 2 },
  bestLabel: { fontSize: 9, letterSpacing: 1, fontWeight: "900" },
  bestValue: { fontSize: 20, fontWeight: "900" },
  startButton: { minHeight: 46, marginTop: 5, paddingHorizontal: 17, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  startText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  hint: { minHeight: 42, paddingTop: 10, fontSize: 10, fontWeight: "700", textAlign: "center" },
});
