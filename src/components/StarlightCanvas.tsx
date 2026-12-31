import { useEffect, useRef } from 'react';
import { playGrandFinaleChord, playSoftPop, playSparkleChime, playStarTap } from '../audio/chimes';

export type ExperiencePhase = 'prompt' | 'assembling' | 'revealed';

interface StarlightCanvasProps {
  phase: ExperiencePhase;
  recipientName: string;
  playId: number;
  soundEnabled: boolean;
  finaleActive: boolean;
  isCreatorEasterEgg: boolean;
  starTapCount: number;
  onStarTap: () => void;
  onRevealComplete: () => void;
}

interface BgStar {
  x: number;
  y: number;
  size: number;
  alpha: number;
  twinkleSpeed: number;
  twinklePhase: number;
  depth: number;
  colorIndex: number;
}

interface Lantern {
  x: number;
  y: number;
  speed: number;
  size: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  alpha: number;
}

interface NameParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  targetX: number;
  targetY: number;
  size: number;
  colorIndex: number;
  order: number;
  delay: number;
  travelDur: number;
  arrived: boolean;
  settled: boolean;
  sparklePhase: number;
  alpha: number;
}

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
  style: 'chrysanthemum' | 'ring' | 'willow';
  prevX: number;
  prevY: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
}

interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
}

interface GoldConfetti {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vrot: number;
  color: string;
  alpha: number;
}

const PALETTE = [
  '#f6d58f', // champagne gold
  '#fff4d8', // warm ivory
  '#e7a951', // honey amber
  '#f1c4bd', // rose champagne
  '#c9ddf5', // pale moonlight
];

const CREATOR_PALETTE = [
  '#ffd97d',
  '#fff6d6',
  '#f4b942',
  '#ffebc2',
  '#d9a13b',
];

const STAR_COLORS = ['#fffaf0', '#f6e4bc', '#dce8fb', '#ffefc9'];
const CONFETTI_COLORS = ['#f6d58f', '#fff4d8', '#e5a448', '#d99e3a', '#f2cac4'];

// Lightweight hardware tier heuristic to keep rendering smooth on budget phones & older laptops
function detectLowEnd(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  return cores <= 4 || memory <= 4;
}

// Fast O(1) swap-and-pop removal avoids array shifting during particle loops
function swapRemove<T>(arr: T[], index: number): void {
  const last = arr.length - 1;
  if (index !== last) {
    arr[index] = arr[last];
  }
  arr.pop();
}

// Pre-render a soft radial glow sprite once so we never call createRadialGradient per frame
function createGlowSprite(size: number, innerRgb: string, midRgb: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${innerRgb}, 1)`);
  grad.addColorStop(0.28, `rgba(${midRgb}, 0.42)`);
  grad.addColorStop(1, `rgba(${midRgb}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

// Pre-render a crisp solid glowing dot sprite for smooth particle stamping
function createDotSprite(color: string, size = 16): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const half = size / 2;
  g.fillStyle = color;
  g.beginPath();
  g.arc(half, half, half * 0.42, 0, Math.PI * 2);
  g.fill();
  return c;
}

function sampleNameTargets(
  name: string,
  width: number,
  height: number,
  isCreator: boolean,
  isLowEnd: boolean
): Array<{ x: number; y: number; order: number }> {
  const cleanName = name.trim();
  if (!cleanName) return [];

  // Sample on a downscaled offscreen buffer (0.5x on low-end) to slash getImageData cost by 4x
  const sampleScale = isLowEnd ? 0.5 : 0.75;
  const sw = Math.max(160, Math.floor(width * sampleScale));
  const sh = Math.max(160, Math.floor(height * sampleScale));

  const off = document.createElement('canvas');
  const offCtx = off.getContext('2d', { willReadFrequently: true });
  if (!offCtx) return [];
  off.width = sw;
  off.height = sh;

  const isMobile = width < 640;
  const maxTextWidth = sw * (isMobile ? 0.86 : 0.78);
  const maxTextHeight = sh * (isMobile ? 0.25 : 0.27);
  const centerY = sh * (isMobile ? 0.42 : 0.44);

  let lines: string[] = [cleanName];
  if (cleanName.length > (isMobile ? 10 : 16) && cleanName.includes(' ')) {
    const words = cleanName.split(/\s+/);
    if (words.length >= 2) {
      const mid = Math.ceil(words.length / 2);
      lines = [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
    }
  }

  const fontFamily = '"Cormorant Garamond", Georgia, "Times New Roman", serif';
  let fontSize = Math.min(
    (isMobile ? 110 : 178) * sampleScale,
    maxTextHeight * (lines.length === 1 ? 0.92 : 0.48)
  );
  const minFontSize = 36 * sampleScale;

  while (fontSize > minFontSize) {
    offCtx.font = `600 ${fontSize}px ${fontFamily}`;
    const widest = Math.max(...lines.map((line) => offCtx.measureText(line).width));
    if (widest <= maxTextWidth) break;
    fontSize -= 2;
  }

  offCtx.font = `600 ${fontSize}px ${fontFamily}`;
  offCtx.fillStyle = '#fff';
  offCtx.textAlign = 'center';
  offCtx.textBaseline = 'middle';

  const lineHeight = fontSize * 1.08;
  const startY = centerY - ((lines.length - 1) * lineHeight) / 2;
  for (let i = 0; i < lines.length; i++) {
    offCtx.fillText(lines[i], sw / 2, startY + i * lineHeight);
  }

  // Conservative particle budgets tuned for butter-smooth 60fps everywhere
  const maxParticles = isLowEnd
    ? isMobile ? 280 : 420
    : isCreator
      ? isMobile ? 420 : 680
      : isMobile ? 360 : 620;

  const data = offCtx.getImageData(0, 0, sw, sh).data;

  // Scan bounds directly inside the vertical band where text actually lives
  const scanTop = Math.max(0, Math.floor(centerY - maxTextHeight * 0.72));
  const scanBottom = Math.min(sh - 1, Math.ceil(centerY + maxTextHeight * 0.72));

  let minX = sw;
  let maxX = 0;
  let minY = sh;
  let maxY = 0;
  let opaqueRough = 0;

  const roughStep = 3;
  for (let y = scanTop; y <= scanBottom; y += roughStep) {
    const row = y * sw;
    for (let x = 0; x < sw; x += roughStep) {
      if (data[(row + x) * 4 + 3] > 128) {
        opaqueRough++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (opaqueRough === 0) return [];

  const estimatedDensity = (opaqueRough * roughStep * roughStep) / maxParticles;
  const step = Math.max(2, Math.floor(Math.sqrt(estimatedDensity)));

  const rawPoints: Array<{ x: number; y: number }> = [];
  for (let y = minY; y <= maxY; y += step) {
    const row = y * sw;
    for (let x = minX; x <= maxX; x += step) {
      if (data[(row + x) * 4 + 3] > 125) {
        rawPoints.push({
          x: (x + (Math.random() - 0.5) * 0.8) / sampleScale,
          y: (y + (Math.random() - 0.5) * 0.8) / sampleScale,
        });
      }
    }
  }

  let chosen = rawPoints;
  if (rawPoints.length > maxParticles) {
    const ratio = maxParticles / rawPoints.length;
    chosen = rawPoints.filter(() => Math.random() < ratio);
  }

  const worldMinX = minX / sampleScale;
  const spanX = Math.max(1, (maxX - minX) / sampleScale);

  const points = chosen.map((p) => ({
    x: p.x,
    y: p.y,
    order: (p.x - worldMinX) / spanX,
  }));

  points.sort((a, b) => a.order - b.order);
  return points;
}

export default function StarlightCanvas({
  phase,
  recipientName,
  playId,
  soundEnabled,
  finaleActive,
  isCreatorEasterEgg,
  starTapCount,
  onStarTap,
  onRevealComplete,
}: StarlightCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<ExperiencePhase>(phase);
  const soundRef = useRef<boolean>(soundEnabled);
  const finaleRef = useRef<boolean>(finaleActive);
  const isCreatorRef = useRef<boolean>(isCreatorEasterEgg);
  const onStarTapRef = useRef(onStarTap);
  const onRevealCompleteRef = useRef(onRevealComplete);
  const starTapCountRef = useRef(starTapCount);
  const recipientNameRef = useRef(recipientName);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    recipientNameRef.current = recipientName;
  }, [recipientName]);
  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);
  useEffect(() => {
    finaleRef.current = finaleActive;
  }, [finaleActive]);
  useEffect(() => {
    isCreatorRef.current = isCreatorEasterEgg;
  }, [isCreatorEasterEgg]);
  useEffect(() => {
    onStarTapRef.current = onStarTap;
  }, [onStarTap]);
  useEffect(() => {
    onRevealCompleteRef.current = onRevealComplete;
  }, [onRevealComplete]);
  useEffect(() => {
    starTapCountRef.current = starTapCount;
  }, [starTapCount]);

  const engineApiRef = useRef<{
    rebuildName: (name: string) => void;
    clearName: () => void;
    triggerFinale: () => void;
    pulseStar: () => void;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // alpha: false lets the compositor skip blending an opaque canvas against the page
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isLowEnd = detectLowEnd();
    const maxSparks = isLowEnd ? 170 : 320;
    const maxConfetti = isLowEnd ? 48 : 85;
    const maxRockets = isLowEnd ? 4 : 7;

    // Cached offscreen sprites — zero per-frame gradient or arc allocations
    const lanternGlow = createGlowSprite(48, '255, 224, 152', '235, 168, 72');
    const starGlow = createGlowSprite(64, '255, 232, 168', '245, 208, 138');
    const nameGlowGold = createGlowSprite(24, '245, 208, 138', '245, 208, 138');
    const nameGlowCreator = createGlowSprite(24, '255, 217, 125', '244, 185, 66');
    const paletteSprites = PALETTE.map((hex) => createDotSprite(hex, 16));
    const creatorSprites = CREATOR_PALETTE.map((hex) => createDotSprite(hex, 16));

    let width = Math.max(1, window.innerWidth);
    let height = Math.max(1, window.innerHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, isLowEnd ? 1.25 : 1.75);

    const skyCanvas = document.createElement('canvas');
    let bgStars: BgStar[] = [];
    let lanterns: Lantern[] = [];
    let nameParticles: NameParticle[] = [];
    let rockets: Rocket[] = [];
    let sparks: Spark[] = [];
    let ripples: Ripple[] = [];
    let confetti: GoldConfetti[] = [];

    let animTime = 0;
    let assembleElapsed = 0;
    let hasTriggeredReveal = false;
    let lastChimeBand = -1;
    let nextFireworkAt = 2.0;
    let nextFinaleWaveAt = 0;
    let finaleEndAt = 0;
    let starGlowBoost = 0;
    let hasActiveNameMotion = false;
    let resizeTimer = 0;
    let isPaused = document.hidden;

    const getNorthStarPos = () => ({
      x: width < 640 ? width * 0.84 : width * 0.86,
      y: width < 640 ? height * 0.14 : height * 0.17,
    });

    const pointer = {
      x: -9999,
      y: -9999,
      active: false,
      lastX: -9999,
      lastY: -9999,
      nx: 0,
      ny: 0,
    };

    const buildSkyBackdrop = () => {
      // Backdrop renders at CSS resolution; crisp gradients cost zero per frame
      skyCanvas.width = width;
      skyCanvas.height = height;
      const sCtx = skyCanvas.getContext('2d', { alpha: false });
      if (!sCtx) return;

      const bgGrad = sCtx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#04060d');
      bgGrad.addColorStop(0.55, '#070c1a');
      bgGrad.addColorStop(0.85, '#0f1325');
      bgGrad.addColorStop(1, '#1a1622');
      sCtx.fillStyle = bgGrad;
      sCtx.fillRect(0, 0, width, height);

      const zenith = sCtx.createRadialGradient(
        width * 0.5,
        height * 0.36,
        0,
        width * 0.5,
        height * 0.36,
        Math.max(width, height) * 0.6
      );
      zenith.addColorStop(0, 'rgba(30, 44, 82, 0.28)');
      zenith.addColorStop(0.55, 'rgba(14, 20, 42, 0.08)');
      zenith.addColorStop(1, 'rgba(0, 0, 0, 0)');
      sCtx.fillStyle = zenith;
      sCtx.fillRect(0, 0, width, height);

      const horizon = sCtx.createRadialGradient(
        width * 0.5,
        height * 1.04,
        0,
        width * 0.5,
        height * 1.04,
        Math.max(width * 0.72, 420)
      );
      horizon.addColorStop(0, 'rgba(229, 174, 92, 0.22)');
      horizon.addColorStop(0.35, 'rgba(164, 108, 56, 0.09)');
      horizon.addColorStop(1, 'rgba(0, 0, 0, 0)');
      sCtx.fillStyle = horizon;
      sCtx.fillRect(0, 0, width, height);
    };

    const seedBackground = () => {
      const isMobile = width < 640;
      const starCount = isLowEnd ? (isMobile ? 55 : 85) : isMobile ? 75 : 120;
      bgStars = Array.from({ length: starCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height * 0.94,
        size: 1.1 + Math.random() * 1.5,
        alpha: 0.3 + Math.random() * 0.6,
        twinkleSpeed: 0.8 + Math.random() * 2.0,
        twinklePhase: Math.random() * Math.PI * 2,
        depth: 0.3 + Math.random() * 0.7,
        colorIndex: Math.floor(Math.random() * STAR_COLORS.length),
      }));

      const lanternCount = isLowEnd ? (isMobile ? 4 : 6) : isMobile ? 5 : 9;
      lanterns = Array.from({ length: lanternCount }, () => ({
        x: Math.random() * width,
        y: height * 0.25 + Math.random() * height * 0.9,
        speed: 8 + Math.random() * 10,
        size: 16 + Math.random() * 14,
        swayAmp: 10 + Math.random() * 16,
        swayFreq: 0.35 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.2 + Math.random() * 0.22,
      }));
    };

    const applyResize = () => {
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      dpr = Math.min(window.devicePixelRatio || 1, isLowEnd ? 1.25 : 1.75);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      buildSkyBackdrop();
      seedBackground();

      if (phaseRef.current !== 'prompt' && recipientNameRef.current.trim()) {
        const points = sampleNameTargets(
          recipientNameRef.current,
          width,
          height,
          isCreatorRef.current,
          isLowEnd
        );
        nameParticles = points.map((pt, i) => ({
          x: pt.x,
          y: pt.y,
          vx: 0,
          vy: 0,
          startX: pt.x,
          startY: pt.y,
          ctrlX: pt.x,
          ctrlY: pt.y,
          targetX: pt.x,
          targetY: pt.y,
          size: width < 640 ? 5.6 : 6.6,
          colorIndex: i % PALETTE.length,
          order: pt.order,
          delay: 0,
          travelDur: 0.1,
          arrived: true,
          settled: true,
          sparklePhase: Math.random() * Math.PI * 2,
          alpha: 0.95,
        }));
      }
    };

    const handleResize = () => {
      // Debounce resize so mobile address-bar jitter never stalls frames
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(applyResize, 120);
    };

    const spawnBurst = (
      bx: number,
      by: number,
      color: string,
      style: Rocket['style'] = 'chrysanthemum',
      scale = 1
    ) => {
      if (prefersReducedMotion) return;
      const room = maxSparks - sparks.length;
      if (room <= 4) return;

      const baseCount =
        style === 'ring' ? 28 : style === 'willow' ? 36 : 32;
      const count = Math.min(room, Math.floor(baseCount * (isLowEnd ? 0.72 : 1) * scale));

      for (let i = 0; i < count; i++) {
        const angle =
          style === 'ring'
            ? (Math.PI * 2 * i) / count
            : Math.random() * Math.PI * 2;
        const speedBase =
          style === 'ring'
            ? 100 + Math.random() * 14
            : style === 'willow'
              ? 42 + Math.random() * 115
              : 48 + Math.random() * 135;
        const speed = speedBase * scale;

        sparks.push({
          x: bx,
          y: by,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife:
            style === 'willow'
              ? 1.45 + Math.random() * 0.75
              : 0.85 + Math.random() * 0.55,
          size: style === 'willow' ? 2.4 : 2.1 + Math.random() * 1.1,
          color: i % 5 === 0 ? '#fff9ea' : color,
          gravity: style === 'willow' ? 76 : 52,
          drag: style === 'willow' ? 0.968 : 0.962,
        });
      }

      if (ripples.length < 6) {
        ripples.push({
          x: bx,
          y: by,
          radius: 6,
          maxRadius: 62 * scale,
          alpha: 0.24,
          color,
        });
      }

      playSoftPop(soundRef.current, Math.min(0.11, 0.06 * scale));
    };

    const launchRocket = (targetX?: number, targetY?: number, forcedStyle?: Rocket['style']) => {
      if (prefersReducedMotion || rockets.length >= maxRockets) return;
      const styles: Rocket['style'][] = ['chrysanthemum', 'willow', 'ring'];
      const palette = isCreatorRef.current || finaleRef.current ? CREATOR_PALETTE : PALETTE;
      const x = targetX ?? width * (0.14 + Math.random() * 0.72);
      const peakY = targetY ?? height * (0.14 + Math.random() * 0.32);
      const startY = height + 10;
      const distY = Math.max(120, startY - peakY);
      const vy = -Math.sqrt(2 * 185 * distY) * (0.95 + Math.random() * 0.08);
      const vx = (Math.random() - 0.5) * 24;

      rockets.push({
        x,
        y: startY,
        prevX: x,
        prevY: startY,
        vx,
        vy,
        targetY: peakY,
        color: palette[Math.floor(Math.random() * palette.length)],
        style: forcedStyle ?? styles[Math.floor(Math.random() * styles.length)],
      });
    };

    const spawnGoldConfetti = (amount: number) => {
      if (prefersReducedMotion) return;
      const room = maxConfetti - confetti.length;
      const count = Math.min(room, amount);
      for (let i = 0; i < count; i++) {
        confetti.push({
          x: Math.random() * width,
          y: -15 - Math.random() * height * 0.4,
          vx: (Math.random() - 0.5) * 30,
          vy: 38 + Math.random() * 54,
          w: 3 + Math.random() * 4,
          h: 2 + Math.random() * 2.6,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 4.2,
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          alpha: 0.8 + Math.random() * 0.2,
        });
      }
    };

    const rebuildName = (name: string) => {
      assembleElapsed = 0;
      hasTriggeredReveal = false;
      lastChimeBand = -1;
      nextFireworkAt = 3.0;
      hasActiveNameMotion = !prefersReducedMotion;

      const points = sampleNameTargets(name, width, height, isCreatorRef.current, isLowEnd);

      nameParticles = points.map((pt, i) => {
        const fromHorizon = Math.random() < 0.62;
        const startX = fromHorizon
          ? pt.x + (Math.random() - 0.5) * width * 0.42
          : Math.random() * width;
        const startY = fromHorizon
          ? height + 20 + Math.random() * 80
          : -20 + Math.random() * height * 0.42;

        const ctrlX = (startX + pt.x) / 2 + (Math.random() - 0.5) * 150;
        const ctrlY = Math.min(startY, pt.y) - 55 - Math.random() * 120;

        const delay = prefersReducedMotion ? 0 : 0.2 + pt.order * 1.85 + Math.random() * 0.2;
        const travelDur = prefersReducedMotion ? 0.01 : 0.88 + Math.random() * 0.36;

        return {
          x: prefersReducedMotion ? pt.x : startX,
          y: prefersReducedMotion ? pt.y : startY,
          vx: 0,
          vy: 0,
          startX,
          startY,
          ctrlX,
          ctrlY,
          targetX: pt.x,
          targetY: pt.y,
          size: width < 640 ? 5.6 + (i % 3) * 0.7 : 6.6 + (i % 3) * 0.85,
          colorIndex: i % PALETTE.length,
          order: pt.order,
          delay,
          travelDur,
          arrived: prefersReducedMotion,
          settled: prefersReducedMotion,
          sparklePhase: Math.random() * Math.PI * 2,
          alpha: prefersReducedMotion ? 1 : 0,
        };
      });

      if (prefersReducedMotion) {
        hasTriggeredReveal = true;
        onRevealCompleteRef.current();
      } else {
        launchRocket(width * 0.22, height * 0.22, 'willow');
        if (!isLowEnd) {
          launchRocket(width * 0.78, height * 0.24, 'chrysanthemum');
        }
      }
    };

    const clearName = () => {
      nameParticles = [];
      assembleElapsed = 0;
      hasTriggeredReveal = false;
      confetti = [];
    };

    const triggerFinale = () => {
      finaleEndAt = animTime + 10;
      nextFinaleWaveAt = animTime;
      playGrandFinaleChord(soundRef.current);
      spawnGoldConfetti(isLowEnd ? 40 : 75);
      spawnBurst(width * 0.5, height * 0.25, '#ffd97d', 'ring', 1.25);
      launchRocket(width * 0.22, height * 0.22, 'willow');
      if (!isLowEnd) {
        launchRocket(width * 0.78, height * 0.22, 'willow');
      }
    };

    const pulseStar = () => {
      starGlowBoost = 1;
      const star = getNorthStarPos();
      ripples.push({
        x: star.x,
        y: star.y,
        radius: 5,
        maxRadius: 64,
        alpha: 0.75,
        color: '#ffd97d',
      });
      const count = isLowEnd ? 6 : 10;
      for (let i = 0; i < count && sparks.length < maxSparks; i++) {
        const a = (Math.PI * 2 * i) / count;
        const spd = 28 + Math.random() * 28;
        sparks.push({
          x: star.x,
          y: star.y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: 0,
          maxLife: 0.6 + Math.random() * 0.25,
          size: 2.2,
          color: '#ffe5a3',
          gravity: 10,
          drag: 0.94,
        });
      }
    };

    engineApiRef.current = {
      rebuildName,
      clearName,
      triggerFinale,
      pulseStar,
    };

    applyResize();
    window.addEventListener('resize', handleResize);

    // Canvas is fixed inset-0, so clientX/clientY match directly without getBoundingClientRect() layout thrash
    const handlePointerMove = (e: PointerEvent) => {
      const x = e.clientX;
      const y = e.clientY;
      pointer.x = x;
      pointer.y = y;
      pointer.active = true;
      pointer.nx = (x / Math.max(1, width)) * 2 - 1;
      pointer.ny = (y / Math.max(1, height)) * 2 - 1;

      if (phaseRef.current === 'revealed') {
        hasActiveNameMotion = true;
      }

      if (!prefersReducedMotion && !isLowEnd && (e.buttons > 0 || e.pointerType === 'touch')) {
        const dx = x - pointer.lastX;
        const dy = y - pointer.lastY;
        if (dx * dx + dy * dy > 144 && sparks.length < maxSparks) {
          sparks.push({
            x,
            y,
            vx: (Math.random() - 0.5) * 18,
            vy: -10 + (Math.random() - 0.5) * 16,
            life: 0,
            maxLife: 0.48 + Math.random() * 0.25,
            size: 2,
            color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
            gravity: 14,
            drag: 0.95,
          });
          pointer.lastX = x;
          pointer.lastY = y;
        }
      } else {
        pointer.lastX = x;
        pointer.lastY = y;
      }
    };

    const handlePointerLeave = () => {
      pointer.active = false;
      pointer.x = -9999;
      pointer.y = -9999;
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('button, input, form, a, [data-interactive="true"]')) {
        return;
      }

      const x = e.clientX;
      const y = e.clientY;

      // Hidden North Star Easter egg (generous touch zone)
      const star = getNorthStarPos();
      if (Math.hypot(x - star.x, y - star.y) <= 34) {
        pulseStar();
        playStarTap(soundRef.current, Math.min(5, starTapCountRef.current + 1));
        onStarTapRef.current();
        return;
      }

      const palette = isCreatorRef.current || finaleRef.current ? CREATOR_PALETTE : PALETTE;
      const color = palette[Math.floor(Math.random() * palette.length)];
      if (y < height * 0.6) {
        const styles: Rocket['style'][] = ['chrysanthemum', 'willow', 'ring'];
        spawnBurst(x, y, color, styles[Math.floor(Math.random() * styles.length)], 1.0);
      } else {
        launchRocket(x, height * (0.2 + Math.random() * 0.24));
      }
    };

    const handleVisibilityChange = () => {
      isPaused = document.hidden;
      if (!isPaused) {
        lastTs = performance.now();
        rafId = requestAnimationFrame(frame);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const drawFourPointStar = (x: number, y: number, r: number, color: string, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.quadraticCurveTo(x + r * 0.14, y - r * 0.14, x + r, y);
      ctx.quadraticCurveTo(x + r * 0.14, y + r * 0.14, x, y + r);
      ctx.quadraticCurveTo(x - r * 0.14, y + r * 0.14, x - r, y);
      ctx.quadraticCurveTo(x - r * 0.14, y - r * 0.14, x, y - r);
      ctx.closePath();
      ctx.fill();
    };

    let rafId = 0;
    let lastTs = performance.now();

    const frame = (ts: number) => {
      if (isPaused) return;

      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      animTime += dt;

      // Precompute shared damping factors once per frame (not per particle)
      const springDamp = Math.pow(0.06, dt);
      const dragStd = Math.pow(0.962, dt * 60);
      const dragWillow = Math.pow(0.968, dt * 60);

      // 1. Cached midnight sky backdrop
      ctx.globalAlpha = 1;
      ctx.drawImage(skyCanvas, 0, 0, width, height);

      // 2. Twinkling stars using fast fillRect (zero arc tessellation)
      const pShiftX = isLowEnd ? 0 : pointer.nx * -7;
      const pShiftY = isLowEnd ? 0 : pointer.ny * -5;
      for (let i = 0; i < bgStars.length; i++) {
        const s = bgStars[i];
        const twinkle = 0.65 + 0.35 * Math.sin(animTime * s.twinkleSpeed + s.twinklePhase);
        ctx.globalAlpha = s.alpha * twinkle;
        ctx.fillStyle = STAR_COLORS[s.colorIndex];
        ctx.fillRect(s.x + pShiftX * s.depth, s.y + pShiftY * s.depth, s.size, s.size);
      }

      // 3. Drifting sky lanterns stamped from a cached radial glow sprite
      for (let i = 0; i < lanterns.length; i++) {
        const l = lanterns[i];
        if (!prefersReducedMotion) {
          l.y -= l.speed * dt;
          if (l.y < -30) {
            l.y = height + 30;
            l.x = Math.random() * width;
          }
        }
        const lx = l.x + Math.sin(animTime * l.swayFreq + l.phase) * l.swayAmp;
        ctx.globalAlpha = l.alpha;
        ctx.drawImage(lanternGlow, lx - l.size / 2, l.y - l.size / 2, l.size, l.size);
      }

      // 4. Hidden Interactive North Star (Easter Egg)
      const star = getNorthStarPos();
      const hoverDist = Math.hypot(pointer.x - star.x, pointer.y - star.y);
      const isHoveringStar = hoverDist < 38;
      if (starGlowBoost > 0) starGlowBoost = Math.max(0, starGlowBoost - dt * 1.4);

      const starPulse = 0.8 + 0.2 * Math.sin(animTime * 2.4);
      const taps = starTapCountRef.current;
      const starScale =
        1 + starGlowBoost * 0.7 + (isHoveringStar ? 0.3 : 0) + taps * 0.08 + (finaleRef.current ? 0.4 : 0);
      const haloDraw = (48 + taps * 10 + (isHoveringStar ? 18 : 0)) * starScale;

      ctx.globalAlpha = Math.min(0.85, 0.34 + taps * 0.09 + starGlowBoost * 0.35);
      ctx.drawImage(starGlow, star.x - haloDraw / 2, star.y - haloDraw / 2, haloDraw, haloDraw);

      drawFourPointStar(
        star.x,
        star.y,
        (7.5 + (isHoveringStar ? 2 : 0)) * starScale * starPulse,
        taps > 0 || finaleRef.current ? '#ffe49e' : '#f8f0df',
        0.94
      );

      if (taps > 0 && taps < 5 && !finaleRef.current) {
        const ringR = 17;
        for (let i = 0; i < 5; i++) {
          const angle = -Math.PI / 2 + (Math.PI * 2 * i) / 5;
          ctx.globalAlpha = i < taps ? 0.92 : 0.22;
          ctx.fillStyle = i < taps ? '#ffd97d' : '#f6efe2';
          ctx.fillRect(
            star.x + Math.cos(angle) * ringR - 1.4,
            star.y + Math.sin(angle) * ringR - 1.4,
            i < taps ? 3.2 : 2.2,
            i < taps ? 3.2 : 2.2
          );
        }
      }

      // 5. Ambient / Finale fireworks cadence
      if (!prefersReducedMotion && phaseRef.current === 'revealed') {
        if (animTime < finaleEndAt) {
          if (animTime >= nextFinaleWaveAt) {
            launchRocket(
              width * (0.14 + Math.random() * 0.72),
              height * (0.14 + Math.random() * 0.28),
              Math.random() > 0.35 ? 'willow' : 'ring'
            );
            nextFinaleWaveAt = animTime + (isLowEnd ? 0.68 : 0.45) + Math.random() * 0.25;
          }
        } else if (animTime >= nextFireworkAt) {
          launchRocket();
          nextFireworkAt = animTime + (isLowEnd ? 3.4 : 2.6) + Math.random() * 2.0;
        }
      }

      // 6. Rising rockets drawn as crisp tapered lines (zero trail arrays)
      ctx.lineWidth = 2;
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.prevX = r.x;
        r.prevY = r.y;
        r.vy += 185 * dt;
        r.x += r.vx * dt;
        r.y += r.vy * dt;

        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = r.color;
        ctx.beginPath();
        ctx.moveTo(r.prevX, r.prevY + 12);
        ctx.lineTo(r.x, r.y);
        ctx.stroke();

        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff9eb';
        ctx.fillRect(r.x - 1.5, r.y - 1.5, 3, 3);

        if (r.vy >= -22 || r.y <= r.targetY) {
          spawnBurst(r.x, r.y, r.color, r.style, finaleRef.current ? 1.1 : 0.92);
          swapRemove(rockets, i);
        }
      }

      // 7. Expanding halo ripples
      ctx.lineWidth = 1;
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.radius += (rp.maxRadius - rp.radius) * Math.min(1, dt * 4.5);
        rp.alpha -= dt * 0.54;
        if (rp.alpha <= 0.01) {
          swapRemove(ripples, i);
          continue;
        }
        ctx.globalAlpha = rp.alpha;
        ctx.strokeStyle = rp.color;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 8. Starlight Name Particles (Act II assembly + Act III interactive spring shimmer)
      if (nameParticles.length > 0) {
        if (phaseRef.current === 'assembling') {
          assembleElapsed += dt;
        }

        let arrivedCount = 0;
        let stillMoving = false;
        const movingRecent: NameParticle[] = [];
        const isInteractive =
          !isLowEnd && phaseRef.current === 'revealed' && pointer.active && !prefersReducedMotion;
        const repelRadius = width < 640 ? 68 : 102;
        const repelRadiusSq = repelRadius * repelRadius;
        const runPhysics = phaseRef.current === 'assembling' || hasActiveNameMotion || isInteractive;
        const sprites = isCreatorRef.current ? creatorSprites : paletteSprites;
        const haloSprite = isCreatorRef.current || finaleRef.current ? nameGlowCreator : nameGlowGold;

        if (runPhysics) {
          for (let i = 0; i < nameParticles.length; i++) {
            const p = nameParticles[i];

            if (!p.arrived) {
              stillMoving = true;
              const localT = (assembleElapsed - p.delay) / p.travelDur;
              if (localT <= 0) continue;
              if (localT >= 1) {
                p.x = p.targetX;
                p.y = p.targetY;
                p.vx = 0;
                p.vy = 0;
                p.arrived = true;
                p.settled = true;
                p.alpha = 1;
                arrivedCount++;

                const band = Math.floor(p.order * 6);
                if (band > lastChimeBand) {
                  lastChimeBand = band;
                  playSparkleChime(soundRef.current, band);
                }
              } else {
                const ease = 1 - (1 - localT) * (1 - localT) * (1 - localT);
                const inv = 1 - ease;
                p.x = inv * inv * p.startX + 2 * inv * ease * p.ctrlX + ease * ease * p.targetX;
                p.y = inv * inv * p.startY + 2 * inv * ease * p.ctrlY + ease * ease * p.targetY;
                p.alpha = Math.min(1, localT * 2.2);
                if (!isLowEnd && localT > 0.35 && localT < 0.94 && i % 4 === 0) {
                  movingRecent.push(p);
                }
              }
            } else {
              arrivedCount++;
              if (isInteractive) {
                const dx = p.x - pointer.x;
                const dy = p.y - pointer.y;
                const distSq = dx * dx + dy * dy;
                if (distSq < repelRadiusSq && distSq > 0.01) {
                  const dist = Math.sqrt(distSq);
                  const force = (1 - dist / repelRadius) * 260;
                  p.vx += (dx / dist) * force * dt * 6;
                  p.vy += (dy / dist) * force * dt * 6;
                  p.settled = false;
                }
              }

              if (!p.settled) {
                p.vx += (p.targetX - p.x) * 32 * dt;
                p.vy += (p.targetY - p.y) * 32 * dt;
                p.vx *= springDamp;
                p.vy *= springDamp;
                p.x += p.vx * dt;
                p.y += p.vy * dt;

                if (
                  Math.abs(p.vx) < 0.4 &&
                  Math.abs(p.vy) < 0.4 &&
                  Math.abs(p.targetX - p.x) < 0.35 &&
                  Math.abs(p.targetY - p.y) < 0.35
                ) {
                  p.x = p.targetX;
                  p.y = p.targetY;
                  p.vx = 0;
                  p.vy = 0;
                  p.settled = true;
                } else {
                  stillMoving = true;
                }
              }
            }
          }
          if (!stillMoving && !isInteractive) {
            hasActiveNameMotion = false;
          }
        } else {
          arrivedCount = nameParticles.length;
        }

        // Delicate constellation lines mid-flight (desktop/mid-tier only)
        if (movingRecent.length > 1) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = isCreatorRef.current ? 'rgba(255, 217, 125, 0.22)' : 'rgba(245, 208, 138, 0.16)';
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          for (let i = 0; i < movingRecent.length; i++) {
            const a = movingRecent[i];
            for (let j = i + 1; j < Math.min(movingRecent.length, i + 3); j++) {
              const b = movingRecent[j];
              const dx = a.x - b.x;
              const dy = a.y - b.y;
              if (dx * dx + dy * dy < 1700) {
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
              }
            }
          }
          ctx.stroke();
        }

        // Stamp cached soft halo sprite sparsely + cached dot sprites for every particle
        const haloStride = isLowEnd ? 5 : 3;
        const haloAlpha = finaleRef.current ? 0.2 : 0.15;
        ctx.globalAlpha = haloAlpha;
        for (let i = 0; i < nameParticles.length; i += haloStride) {
          const p = nameParticles[i];
          if (p.arrived) {
            const h = p.size * 2.2;
            ctx.drawImage(haloSprite, p.x - h / 2, p.y - h / 2, h, h);
          }
        }

        for (let i = 0; i < nameParticles.length; i++) {
          const p = nameParticles[i];
          if (p.alpha <= 0.02) continue;
          const shimmer = prefersReducedMotion
            ? 0.94
            : 0.8 + 0.2 * Math.sin(animTime * 2.6 + p.sparklePhase);
          ctx.globalAlpha = p.alpha * shimmer;
          const drawSize = p.arrived ? p.size : p.size * 1.15;
          ctx.drawImage(
            sprites[p.colorIndex],
            p.x - drawSize / 2,
            p.y - drawSize / 2,
            drawSize,
            drawSize
          );
        }

        if (
          !hasTriggeredReveal &&
          phaseRef.current === 'assembling' &&
          nameParticles.length > 0 &&
          arrivedCount >= nameParticles.length * 0.94
        ) {
          hasTriggeredReveal = true;
          onRevealCompleteRef.current();
          if (!prefersReducedMotion) {
            launchRocket(width * 0.5, height * 0.19, 'ring');
          }
        }
      }

      // 9. Firework sparks rendered with fast fillRect & swap-remove
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          swapRemove(sparks, i);
          continue;
        }
        const drag = sp.drag > 0.965 ? dragWillow : dragStd;
        sp.vx *= drag;
        sp.vy *= drag;
        sp.vy += sp.gravity * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;

        const lifeLeft = 1 - sp.life / sp.maxLife;
        const sz = sp.size * (0.45 + 0.55 * lifeLeft);
        ctx.globalAlpha = lifeLeft;
        ctx.fillStyle = sp.color;
        ctx.fillRect(sp.x - sz / 2, sp.y - sz / 2, sz, sz);
      }

      // 10. Gold confetti embers (simple rotated squares without heavy save/restore state thrash)
      if (confetti.length > 0) {
        for (let i = confetti.length - 1; i >= 0; i--) {
          const c = confetti[i];
          c.rot += c.vrot * dt;
          c.x += (c.vx + Math.sin(animTime * 2.1 + i) * 16) * dt;
          c.y += c.vy * dt;
          if (c.y > height + 18) {
            if (animTime < finaleEndAt - 2) {
              c.y = -12;
              c.x = Math.random() * width;
            } else {
              swapRemove(confetti, i);
              continue;
            }
          }
          const scaleX = Math.max(0.25, Math.abs(Math.cos(c.rot)));
          ctx.globalAlpha = c.alpha * (0.6 + 0.4 * scaleX);
          ctx.fillStyle = c.color;
          ctx.fillRect(c.x, c.y, c.w * scaleX, c.h);
        }
      }

      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(frame);
    };

    if (!isPaused) {
      rafId = requestAnimationFrame(frame);
    }

    return () => {
      cancelAnimationFrame(rafId);
      if (resizeTimer) window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!engineApiRef.current) return;
    if (phase === 'prompt') {
      engineApiRef.current.clearName();
    } else if (phase === 'assembling' && recipientName.trim()) {
      const start = async () => {
        if (document.fonts) {
          try {
            await Promise.race([
              document.fonts.ready,
              new Promise((resolve) => setTimeout(resolve, 600)),
            ]);
          } catch {
            // Proceed with fallback serif
          }
        }
        engineApiRef.current?.rebuildName(recipientName);
      };
      start();
    }
  }, [playId, phase, recipientName]);

  useEffect(() => {
    if (finaleActive && engineApiRef.current) {
      engineApiRef.current.triggerFinale();
    }
  }, [finaleActive]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 h-full w-full touch-none select-none"
    />
  );
}
