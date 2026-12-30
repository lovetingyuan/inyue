import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { AppTheme, NativeThemePlugin, ResumePaintRequest } from "~/types/native-theme";

const nativeTheme = registerPlugin<NativeThemePlugin>("NativeTheme");

function isNativeThemeAvailable() {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("NativeTheme");
}

export async function syncNativeTheme(theme: AppTheme) {
  if (!isNativeThemeAvailable()) {
    return;
  }
  await nativeTheme.setTheme({ theme });
}

export async function setResumePreview(enabled: boolean, reset = false) {
  if (isNativeThemeAvailable()) {
    await nativeTheme.setResumePreview({ enabled, reset });
  }
}

export async function confirmResumePaint(token: number) {
  if (isNativeThemeAvailable()) {
    await nativeTheme.confirmResumePaint({ token });
  }
}

export async function listenResumePaint(
  listener: (payload: ResumePaintRequest) => void,
): Promise<PluginListenerHandle | undefined> {
  if (!isNativeThemeAvailable()) {
    return undefined;
  }
  return nativeTheme.addListener("resumePaint", listener);
}
