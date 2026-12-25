import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export default function ThemeToggle() {
  const [light, setLight] = useState(() => document.documentElement.dataset.theme === 'light');
  const label = light ? 'Switch to dark mode' : 'Switch to light mode';
  const Icon = light ? Moon : Sun;

  function toggle() {
    const theme = light ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    setLight(!light);
    try {
      localStorage.setItem('kanflow:theme', theme);
    } catch {
      // The current page can still switch themes when storage is disabled.
    }
  }

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={toggle}
      className="shrink-0 rounded-xl border border-kf-divider-gray bg-kf-white p-2 text-kf-icon-secondary transition-colors hover:bg-kf-warm-gray"
    >
      <Icon size={20} strokeWidth={1.75} />
    </button>
  );
}
