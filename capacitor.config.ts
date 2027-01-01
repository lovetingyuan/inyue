import type { CapacitorConfig } from "@capacitor/cli";
import type {} from "capacitor-android-resume-preview";
import { androidDevUserAgent, devOrigin } from "./shared/dev-server.mjs";

const liveReload = process.env.INYUE_ANDROID_DEV === "1";

export default {
  appId: "com.tingyuan.inyue",
  appName: "inYue",
  webDir: ".output-capacitor/public",
  ...(liveReload ? { server: { url: devOrigin } } : {}),
  android: {
    resolveServiceWorkerRequests: false,
    ...(liveReload ? { appendUserAgent: androidDevUserAgent } : {}),
  },
  loggingBehavior: "none",
  plugins: {
    SystemBars: {
      insetsHandling: "css",
      initialViewportFitValueHint: "cover",
    },
    SocialLogin: {
      providers: {
        google: true,
        facebook: false,
        apple: false,
        twitter: false,
      },
    },
    SplashScreen: {
      launchAutoHide: liveReload,
      ...(liveReload ? { launchShowDuration: 3000 } : {}),
    },
    ResumePreview: {
      enabled: false,
    },
  },
} satisfies CapacitorConfig;
