import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const AVATAR_COLORS = ['#d6dad5', '#afb5ae', '#e4e1da', '#bec4c5', '#a8aca9', '#cbc7c3'];

export function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = seed.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function getAvatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

/** Priority pill styles — DESIGN.md semantic colors */
export function getPriorityColor(priority: string) {
  switch (priority) {
    case 'high':
      return 'bg-kf-error/10 text-kf-error border border-kf-error/30';
    case 'medium':
      return 'bg-kf-warning/10 text-kf-warning border border-kf-warning/30';
    case 'low':
      return 'bg-kf-success/10 text-kf-success border border-kf-success/30';
    default:
      return 'bg-kf-warm-gray text-kf-slate border border-kf-divider-gray';
  }
}
