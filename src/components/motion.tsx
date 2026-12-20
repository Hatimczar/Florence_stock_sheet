'use client';

import { useEffect, useRef, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { BRAND_LOGO_PATHS } from '@/lib/brandLogoPaths';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Counts up from 0 to `value` once, the first time a real value arrives. Later changes snap. */
export function CountUp({ value, duration = 900 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(0);
  const played = useRef(false);

  useEffect(() => {
    if (!value) return;
    if (played.current || prefersReducedMotion()) {
      played.current = true;
      setShown(value);
      return;
    }
    played.current = true;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(value * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return <>{shown.toLocaleString()}</>;
}

/** Odometer-style number: when the value changes the old one rolls out and the new one rolls in. */
export function RollingNumber({ value }: { value: number | string }) {
  const prev = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [roll, setRoll] = useState<{ from: number | string; dir: 1 | -1; n: number } | null>(null);

  useEffect(() => {
    if (prev.current === value) return;
    const from = prev.current;
    const dir: 1 | -1 = typeof value === 'number' && typeof from === 'number' && value > from ? 1 : -1;
    prev.current = value;
    if (prefersReducedMotion()) return;
    setRoll((r) => ({ from, dir, n: (r?.n ?? 0) + 1 }));
    // Not cleared by this effect's cleanup: a re-run must not cancel the reset and leave the old number stuck.
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setRoll(null), 520);
  }, [value]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <span className="roll" data-dir={roll?.dir}>
      {roll && (
        <span key={`o${roll.n}`} className="roll-out" aria-hidden="true">
          {roll.from}
        </span>
      )}
      <span key={roll ? `i${roll.n}` : 'static'} className={roll ? 'roll-in' : undefined}>
        {value}
      </span>
    </span>
  );
}

/** Slow marquee of the brand marks we carry. Only vendors with a real logo are shown. */
export function LogoLoop({ vendors }: { vendors: string[] }) {
  const marks = vendors.filter((v) => BRAND_LOGO_PATHS[v.trim().toUpperCase()]).slice(0, 24);
  if (marks.length < 6) return null;
  const row = (hidden: boolean) => (
    <div className="logo-loop-row" aria-hidden={hidden || undefined}>
      {marks.map((v) => (
        <span className="logo-loop-item" key={v} title={v}>
          <BrandLogo vendor={v} size={22} />
          <span>{v}</span>
        </span>
      ))}
    </div>
  );
  return (
    <div className="logo-loop" role="group" aria-label="Brands we carry">
      <div className="logo-loop-track">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}

/** Segmented control with a gliding thumb. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div
      className="seg"
      role="radiogroup"
      aria-label={label}
      style={{ ['--n' as string]: options.length, ['--i' as string]: idx }}
    >
      <span className="seg-thumb" aria-hidden="true" />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={`seg-btn ${o.value === value ? 'on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
