import { Capacitor, registerPlugin } from "@capacitor/core";
import type {
  NativeSleepTimerDurationOptions,
  NativeSleepTimerPlugin,
  NativeSleepTimerState,
} from "~/types/sleep-timer";

const nativeSleepTimer = registerPlugin<NativeSleepTimerPlugin>("SleepTimer");

export function isNativeSleepTimerAvailable() {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("SleepTimer");
}

export function setNativeSleepTimerDuration(options: NativeSleepTimerDurationOptions) {
  return nativeSleepTimer.setDuration(options);
}

export function cancelNativeSleepTimer() {
  return nativeSleepTimer.cancel();
}

export function updateNativeSleepTimerBaseVolume(volume: number) {
  return nativeSleepTimer.updateBaseVolume({ volume });
}

export function getNativeSleepTimerState() {
  return nativeSleepTimer.getState();
}

export function listenNativeSleepTimer(listener: (state: NativeSleepTimerState) => void) {
  return nativeSleepTimer.addListener("stateChange", listener);
}
