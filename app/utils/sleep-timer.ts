import type { SleepTimerPreset } from "~/types/sleep-timer";

export const SLEEP_TIMER_PRESETS: readonly SleepTimerPreset[] = [
  { minutes: 15, label: "15 分钟" },
  { minutes: 30, label: "30 分钟" },
  { minutes: 45, label: "45 分钟" },
  { minutes: 60, label: "1 小时" },
  { minutes: 120, label: "2 小时" },
];

export const SLEEP_TIMER_EXTEND_MINUTES = 15;
export const SLEEP_TIMER_FADE_DURATION_MS = 5000;

export function getSleepTimerRemainingMinutes(totalSeconds: number) {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  return safe > 0 ? Math.ceil(safe / 60) : 0;
}

export function formatSleepTimerRemaining(totalSeconds: number) {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
