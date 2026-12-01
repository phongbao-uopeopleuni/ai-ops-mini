import React, { useEffect, useRef } from 'react';

interface GalaxyBackdropProps {
  activeTraffic?: number;
  className?: string;
}

interface Star {
  x: number;
  y: number;
  r: number;
  depth: number;
  baseAlpha: number;
  phase: number;
  speed: number;
  tint: string;
}

interface ShootingStreak {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

const STAR_TINTS = [
  '255, 255, 255',
  '219, 234, 254', // pale blue-white
  '186, 230, 253', // cool ice-blue
  '224, 231, 255', // soft indigo-white
  '254, 243, 199', // warm starlight
];

export const GalaxyBackdrop: React.FC<GalaxyBackdropProps> = ({
  activeTraffic = 0,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const trafficRef = useRef<number>(activeTraffic);

  useEffect(() => {
    trafficRef.current = activeTraffic;
  }, [activeTraffic]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let stars: Star[] = [];
    let streaks: ShootingStreak[] = [];
    let nextStreakAt = performance.now() + 2600;

    const buildStars = (w: number, h: number) => {
      const area = w * h;
      const count = Math.min(260, Math.max(95, Math.floor(area / 4200)));
      const next: Star[] = [];
      for (let i = 0; i < count; i++) {
        const depth = 0.25 + Math.random() * 0.75;
        const isBright = Math.random() > 0.88;
        next.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: isBright ? 1.2 + Math.random() * 1.1 : 0.45 + Math.random() * 0.9,
          depth,
          baseAlpha: isBright ? 0.65 + Math.random() * 0.3 : 0.22 + Math.random() * 0.48,
          phase: Math.random() * Math.PI * 2,
          speed: 0.4 + Math.random() * 1.4,
          tint: STAR_TINTS[Math.floor(Math.random() * STAR_TINTS.length)],
        });
      }
      stars = next;
    };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = Math.max(300, Math.floor(rect.width));
      height = Math.max(260, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildStars(width, height);
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const handlePointerMove = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerRef.current = {
        x: Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height)),
      };
    };

    const parentEl = canvas.parentElement;
    parentEl?.addEventListener('pointermove', handlePointerMove, { passive: true });

    const drawFrame = (now: number) => {
      const t = now * 0.001;
      const px = (pointerRef.current.x - 0.5) * 18;
      const py = (pointerRef.current.y - 0.5) * 12;
      const trafficBoost = Math.min(1, trafficRef.current * 0.22);

      // 1. Deep cosmos base gradient
      const bg = ctx.createLinearGradient(0, 0, width, height);
      bg.addColorStop(0, '#040712');
      bg.addColorStop(0.5, '#091024');
      bg.addColorStop(1, '#050917');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // 2. Diagonal Milky Way dust & soft nebula clouds
      const neb1 = ctx.createRadialGradient(
        width * 0.22 - px * 0.6,
        height * 0.28 - py * 0.6,
        10,
        width * 0.22 - px * 0.6,
        height * 0.28 - py * 0.6,
        width * 0.45,
      );
      neb1.addColorStop(0, `rgba(56, 189, 248, ${0.14 + trafficBoost * 0.06})`);
      neb1.addColorStop(0.45, 'rgba(37, 99, 235, 0.07)');
      neb1.addColorStop(1, 'rgba(4, 7, 18, 0)');
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, width, height);

      const neb2 = ctx.createRadialGradient(
        width * 0.78 + px * 0.5,
        height * 0.68 + py * 0.5,
        12,
        width * 0.78 + px * 0.5,
        height * 0.68 + py * 0.5,
        width * 0.48,
      );
      neb2.addColorStop(0, `rgba(99, 102, 241, ${0.15 + trafficBoost * 0.06})`);
      neb2.addColorStop(0.42, 'rgba(16, 185, 129, 0.06)');
      neb2.addColorStop(1, 'rgba(4, 7, 18, 0)');
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, width, height);

      const nebCore = ctx.createRadialGradient(
        width * 0.5,
        height * 0.46,
        8,
        width * 0.5,
        height * 0.46,
        width * 0.34,
      );
      nebCore.addColorStop(0, `rgba(59, 130, 246, ${0.09 + trafficBoost * 0.06})`);
      nebCore.addColorStop(1, 'rgba(4, 7, 18, 0)');
      ctx.fillStyle = nebCore;
      ctx.fillRect(0, 0, width, height);

      // 3. Faint orbital telemetry arcs & coordinate rings
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx.lineWidth = 1;
      const cx = width * 0.5 - px * 0.3;
      const cy = height * 0.5 - py * 0.3;
      for (const radiusRatio of [0.22, 0.38, 0.56]) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, width * radiusRatio, height * (radiusRatio * 0.92), -0.14, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Multi-depth twinkling starfield
      for (const s of stars) {
        const driftX = prefersReducedMotion ? 0 : Math.sin(t * 0.12 + s.phase) * 3 * s.depth;
        const sx = (s.x - px * s.depth + driftX + width) % width;
        const sy = (s.y - py * s.depth + height) % height;
        const twinkle = prefersReducedMotion ? 1 : 0.65 + 0.35 * Math.sin(t * s.speed + s.phase);
        const alpha = Math.min(1, s.baseAlpha * twinkle);

        if (s.r > 1.35) {
          const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, s.r * 3.8);
          halo.addColorStop(0, `rgba(${s.tint}, ${alpha * 0.55})`);
          halo.addColorStop(1, `rgba(${s.tint}, 0)`);
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(sx, sy, s.r * 3.8, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(${s.tint}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Occasional subtle micro-meteor / cosmic signal streaks
      if (!prefersReducedMotion) {
        if (now >= nextStreakAt && streaks.length < 2) {
          streaks.push({
            x: Math.random() * width * 0.7,
            y: Math.random() * height * 0.45,
            vx: 3.4 + Math.random() * 2.2,
            vy: 1.4 + Math.random() * 1.1,
            len: 36 + Math.random() * 34,
            life: 0,
            maxLife: 34 + Math.random() * 20,
          });
          nextStreakAt = now + (trafficRef.current > 0 ? 2200 : 4800) + Math.random() * 2800;
        }

        streaks = streaks.filter((st) => st.life < st.maxLife);
        for (const st of streaks) {
          st.x += st.vx;
          st.y += st.vy;
          st.life += 1;
          const progress = st.life / st.maxLife;
          const opacity = Math.sin(progress * Math.PI) * 0.55;
          const grad = ctx.createLinearGradient(st.x, st.y, st.x - st.vx * (st.len / 4), st.y - st.vy * (st.len / 4));
          grad.addColorStop(0, `rgba(186, 230, 253, ${opacity})`);
          grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(st.x, st.y);
          ctx.lineTo(st.x - st.vx * (st.len / 4), st.y - st.vy * (st.len / 4));
          ctx.stroke();
        }

        rafId = requestAnimationFrame(drawFrame);
      }
    };

    if (prefersReducedMotion) {
      drawFrame(performance.now());
    } else {
      rafId = requestAnimationFrame(drawFrame);
    }

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      parentEl?.removeEventListener('pointermove', handlePointerMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`absolute inset-0 w-full h-full pointer-events-none ${className}`}
    />
  );
};
