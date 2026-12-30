import type { PluginListenerHandle } from "@capacitor/core";

export type AppTheme = "system" | "light" | "dark";

export interface ResumePaintRequest {
  token: number;
}

export interface NativeThemePlugin {
  setTheme(options: { theme: AppTheme }): Promise<void>;
  setResumePreview(options: { enabled: boolean; reset?: boolean }): Promise<void>;
  confirmResumePaint(options: { token: number }): Promise<void>;
  addListener(
    eventName: "resumePaint",
    listenerFunc: (payload: ResumePaintRequest) => void,
  ): Promise<PluginListenerHandle>;
}
