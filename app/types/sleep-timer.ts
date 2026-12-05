import type { PluginListenerHandle } from "@capacitor/core";

export type SleepTimerDurationMinutes = 15 | 30 | 45 | 60 | 120;

export interface SleepTimerPreset {
  minutes: SleepTimerDurationMinutes;
  label: string;
}

export interface NativeSleepTimerState {
  active: boolean;
  remainingMs: number;
  expired: boolean;
  didPause: boolean;
}

export interface NativeSleepTimerDurationOptions {
  durationMs: number;
  baseVolume: number;
  fadeDurationMs: number;
}

export interface NativeSleepTimerPlugin {
  setDuration(options: NativeSleepTimerDurationOptions): Promise<NativeSleepTimerState>;
  cancel(): Promise<NativeSleepTimerState>;
  updateBaseVolume(options: { volume: number }): Promise<void>;
  getState(): Promise<NativeSleepTimerState>;
  addListener(
    eventName: "stateChange",
    listenerFunc: (state: NativeSleepTimerState) => void,
  ): Promise<PluginListenerHandle>;
}
