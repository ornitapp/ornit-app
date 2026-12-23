'use client';
import { useEffect, useRef, useState } from 'react';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const NOISE = '0123456789abcdef#';

/** Teks yang terurai dari karakter acak, saat muncul dan setiap kali isinya berubah. */
export function Decode({ children: text, ms = 700, delay = 0, onView }: { children: string; ms?: number; delay?: number; onView?: boolean }) {
  const [shown, setShown] = useState(text);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (calm()) return;
    let start = performance.now() + delay, timer: ReturnType<typeof setInterval> | undefined;
    const step = () => {
      const done = Math.max(0, (performance.now() - start) / ms);
      if (done >= 1) { clearInterval(timer); setShown(text); return; }
      setShown([...text].map((c, i) => (c === ' ' || i / text.length < done ? c : NOISE[Math.floor(Math.random() * NOISE.length)])).join(''));
    };
    const run = () => { start = performance.now() + delay; timer = setInterval(step, 45); };
    // onView: baru terurai saat judulnya masuk layar.
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); run(); } }, { rootMargin: '0px 0px -8% 0px' });
    if (onView) seen.observe(ref.current!); else run();
    return () => { seen.disconnect(); clearInterval(timer); setShown(text); };
  }, [text, ms, delay, onView]);
  return <><span className="sr">{text}</span><span ref={ref} aria-hidden="true">{shown.length === text.length ? shown : text}</span></>;
}

/** Memberi data-on saat masuk layar, sekali. Tanpa JS isinya tetap tampil. */
export function Stage({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (calm()) return;
    if (el.getBoundingClientRect().top > innerHeight * 0.8) el.dataset.on = 'wait';
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.dataset.on = 'yes'; seen.disconnect(); } }, { rootMargin: '0px 0px -22% 0px' });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}

const WINGS = [['#.....#', '.#...#.', '..###..', '...#...'], ['.......', '.##.##.', '#.###.#', '...#...'], ['...#...', '..###..', '.#...#.', '#.....#']];
// atas (%), ukuran (px), lama terbang (dtk), mulai (dtk), jarak di belakang pemimpin (px)
const BIRDS = [
  // kawanan depan, membentuk V
  [17, 35, 26, 0.6, 0], [19.4, 28, 26, 0.6, 34], [14.6, 28, 26, 0.6, 38], [21.8, 28, 26, 0.6, 72], [12.4, 21, 26, 0.6, 78], [24, 21, 26, 0.6, 112],
  // kawanan jauh, lebih kecil dan lambat
  [9, 14, 44, 3, 0], [10.4, 14, 44, 3, 24], [7.7, 14, 44, 3, 30], [11.6, 14, 44, 3, 52],
  // penyusul
  [15, 28, 30, 13, 0], [17.4, 21, 30, 13, 36], [22, 28, 28, 19, 0], [13, 21, 34, 21, 0],
];

/** Kawanan burung piksel yang melintas di langit. */
export function Flock() {
  return (
    <div className="flock" aria-hidden="true">
      {BIRDS.map(([top, size, time, wait, behind], n) => (
        <span key={top} style={{ top: `${top}%`, left: -behind, '--f': `${-((n * 0.17) % 0.66)}s`, animationDuration: `${time}s`, animationDelay: `${wait}s` } as React.CSSProperties}>
          <svg width={size} height={(size * 4) / 7} viewBox="0 0 7 4" fill="currentColor">
            {WINGS.map((rows, f) => <g key={f}>{rows.flatMap((row, y) => [...row].map((c, x) => c === '#' && <rect key={`${x}${y}`} x={x} y={y} width="1.02" height="1.02" />))}</g>)}
          </svg>
        </span>
      ))}
    </div>
  );
}
