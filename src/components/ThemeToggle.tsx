'use client';

import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Sun, Moon } from 'lucide-react';

type Theme = 'light' | 'dark';

/**
 * Light/Dark toggle. The new theme is revealed through a circle growing out of the button
 * (View Transitions API) with a soft glow on the leading edge — same as the Price Calculator.
 * Persists to localStorage ('florence-theme').
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('dark');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const current = (document.documentElement.getAttribute('data-theme') as Theme | null) ?? 'dark';
    setTheme(current);
    setMounted(true);
  }, []);

  // Avoid a mismatched icon flash before we know the real theme on mount.
  if (!mounted) return <span style={{ width: 32, height: 32, display: 'inline-block' }} />;

  const apply = (next: Theme) => {
    flushSync(() => setTheme(next));
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('florence-theme', next);
  };

  const toggle = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduceMotion || !document.startViewTransition) {
      apply(next);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

    // The glow has its own view-transition-name, so it floats above both snapshots
    // instead of being clipped away with the new theme.
    const glow = document.createElement('div');
    glow.className = 'wipe-glow';
    glow.style.setProperty('--wipe-x', `${x}px`);
    glow.style.setProperty('--wipe-y', `${y}px`);
    glow.style.setProperty('--wipe-c', next === 'dark' ? 'rgba(10, 132, 255, 0.55)' : 'rgba(255, 255, 255, 0.9)');
    document.body.appendChild(glow);

    const transition = document.startViewTransition(() => apply(next));
    transition.finished.finally(() => glow.remove());
    try {
      await transition.ready;
    } catch {
      glow.remove();
      return;
    }
    const timing = { duration: 700, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' };
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { ...timing, pseudoElement: '::view-transition-new(root)' }
    );
    // Runs a little past the screen corner so the glow fully leaves the viewport
    glow.animate({ '--wipe-r': ['0px', `${radius + 140}px`] }, timing);
  };

  return (
    <button
      onClick={toggle}
      aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      className="toolbar-btn"
      style={{ padding: 8, borderRadius: '50%' }}
    >
      {theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
    </button>
  );
}
