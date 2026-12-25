import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ThemeToggle from './ThemeToggle';

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});

it('switches the workspace theme and saves both choices', () => {
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { setItem });
  render(<ThemeToggle />);
  for (const theme of ['light', 'dark']) {
    fireEvent.click(screen.getByRole('button', { name: `Switch to ${theme} mode` }));
    expect(document.documentElement.dataset.theme).toBe(theme);
    expect(setItem).toHaveBeenLastCalledWith('kanflow:theme', theme);
  }
});

it('uses the restored theme even when storage cannot be written', () => {
  document.documentElement.dataset.theme = 'light';
  vi.stubGlobal('localStorage', { setItem: () => { throw new Error('Storage disabled'); } });
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
  expect(document.documentElement.dataset.theme).toBe('dark');
});
