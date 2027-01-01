<script setup lang="ts">
import { useSessionStore } from "~/stores/session";
import { useAppStore } from "~/stores/app";
import { useAppSession } from "~/composables/useAppSession";
import StartupScreen from "~/components/StartupScreen.vue";
import AppToast from "~/components/AppToast.vue";
import { computed, defineAsyncComponent, onServerPrefetch, watch, type Ref } from "vue";
import { NuxtLayout, NuxtPage, NuxtPwaManifest, NuxtRouteAnnouncer } from "#components";
import { navigateTo, useCookie, useHead, useNuxtApp, useRouter, useRuntimeConfig } from "#app";
import { useStorage } from "@vueuse/core";
import { storeToRefs } from "pinia";
import type { AppTheme } from "~/types/native-theme";
import type { SongLayoutPreference } from "~/types/song-layout";
import type { AppThemeColor } from "~/types/theme";
import { libraryReturnPath } from "~/utils/account-navigation";
import { dialogBlocksResumePreview } from "~/utils/music-dialog";
import { defaultThemeColor, isAppThemeColor } from "~/utils/theme-colors";

defineOptions({ name: "App" });

const IntegrationPlaybackView = defineAsyncComponent(
  () => import("~/components/IntegrationPlaybackView.vue"),
);

const app = useAppStore();
const session = useSessionStore();
const router = useRouter();
const route = router.currentRoute;
const nuxtApp = useNuxtApp();
const integrationPlayback = useRuntimeConfig().public.integrationPlayback;

useAppSession();

const {
  theme: storedTheme,
  themeColor: storedThemeColor,
  songLayout: storedSongLayout,
} = storeToRefs(app);
const preferenceCookieMaxAge = 60 * 60 * 24 * 365;

function parseTheme(value: unknown): AppTheme | undefined {
  return value === "system" || value === "light" || value === "dark" ? value : undefined;
}

function parseThemeColor(value: unknown): AppThemeColor | undefined {
  return typeof value === "string" && isAppThemeColor(value) ? value : undefined;
}

function parseSongLayout(value: unknown): SongLayoutPreference | undefined {
  return value === "list" || value === "grid" || value === "grid-medium" || value === "grid-large"
    ? value
    : undefined;
}

function bindPreference<T extends string>(
  key: string,
  state: Ref<T>,
  fallback: T,
  parse: (value: unknown) => T | undefined,
) {
  const cookie = app.native
    ? undefined
    : useCookie<T | undefined>(key, {
        decode: (value) => {
          if (typeof value !== "string") {
            return undefined;
          }
          try {
            return parse(decodeURIComponent(value));
          } catch {
            return undefined;
          }
        },
        encode: (value) => encodeURIComponent(value ?? ""),
        maxAge: preferenceCookieMaxAge,
        path: "/",
        sameSite: "lax",
        watch: "shallow",
      });

  if (cookie?.value) {
    state.value = cookie.value;
  }

  if (app.native) {
    useStorage<T>(key, state, undefined, {
      initOnMounted: false,
      listenToStorageChanges: false,
      writeDefaults: false,
      serializer: {
        read: (value) => parse(value) ?? fallback,
        write: (value) => value,
      },
    });
    return;
  }

  if (!import.meta.client) {
    return;
  }

  const local = useStorage<T | null>(key, null, undefined, {
    initOnMounted: nuxtApp.payload.serverRendered,
    listenToStorageChanges: false,
    writeDefaults: false,
    serializer: {
      read: (value) => parse(value) ?? null,
      write: (value) => value ?? "",
    },
  });
  watch(
    local,
    (value) => {
      if (!cookie) {
        return;
      }
      if (!cookie.value) {
        if (value) {
          state.value = value;
          cookie.value = value;
        }
      } else if (value !== cookie.value) {
        local.value = cookie.value;
      }
    },
    { immediate: true },
  );
  watch(state, (value) => {
    if (cookie) {
      cookie.value = value;
    }
    local.value = value;
  });
}

bindPreference("music-theme", storedTheme, "system", parseTheme);
bindPreference("music-theme-color", storedThemeColor, defaultThemeColor, parseThemeColor);
bindPreference("music-song-layout", storedSongLayout, "list", parseSongLayout);
useHead({
  htmlAttrs: {
    "data-theme": () => (storedTheme.value === "system" ? undefined : storedTheme.value),
    "data-theme-color": () =>
      storedThemeColor.value === defaultThemeColor ? undefined : storedThemeColor.value,
  },
});

if (import.meta.client) {
  watch(
    storedTheme,
    (value) => {
      if (!app.native) {
        return;
      }
      void import("~/utils/native-theme")
        .then(({ syncNativeTheme }) => syncNativeTheme(value))
        .catch(() => {});
    },
    { immediate: true },
  );
}

const accountRoute = computed(() => route.value.meta.layout === "account");
const libraryVisible = computed(
  () => session.account && !accountRoute.value && !integrationPlayback,
);
const showIntegration = computed(() => session.account && integrationPlayback && !app.offline);
const redirect = computed(() => {
  if (!session.ready || app.offline || session.signingOut) {
    return undefined;
  }
  const { path, query } = route.value;
  if (path === "/") {
    if (typeof query.token === "string" || query.error === "INVALID_TOKEN") {
      return session.account
        ? { path: "/" }
        : { path: "/reset-password", query: { token: query.token, error: query.error } };
    }
    if (query.google === "failed") {
      return session.account
        ? { path: "/" }
        : { path: "/login", query: { google: "failed", error: query.error } };
    }
  }
  if (session.account && accountRoute.value) {
    return { path: libraryReturnPath(query.redirect) ?? "/" };
  }
  if (!session.account && !accountRoute.value) {
    return { path: "/login", query: { redirect: libraryReturnPath(path) } };
  }
  return undefined;
});
const showStartup = computed(
  () =>
    !session.ready ||
    Boolean(redirect.value) ||
    (!app.offline && !session.account && !accountRoute.value),
);

if (import.meta.client && app.native) {
  const allowPreview = computed(
    () =>
      Boolean(libraryVisible.value) &&
      !showStartup.value &&
      !session.signingOut &&
      !dialogBlocksResumePreview.value,
  );
  watch(
    [allowPreview, () => session.generation, () => route.value.path],
    ([enabled, generation], previous) => {
      const accountChanged = previous !== undefined && generation !== previous[1];
      void import("capacitor-android-resume-preview")
        .then(({ ResumePreview }) =>
          ResumePreview.setEnabled({ enabled, reset: accountChanged }),
        )
        .catch(() => {});
    },
    { immediate: true },
  );
}

if (import.meta.server) {
  onServerPrefetch(async () => {
    await session.refreshAccount();
    const target = redirect.value;
    if (target) {
      await nuxtApp.runWithContext(() => navigateTo(target));
    }
  });
} else {
  watch(redirect, (target) => {
    if (target) {
      void router.replace(target);
    }
  });
}
</script>

<template>
  <NuxtRouteAnnouncer />
  <NuxtPwaManifest />
  <StartupScreen v-if="showStartup" />
  <NuxtLayout v-else :name="libraryVisible ? 'library' : 'account'">
    <IntegrationPlaybackView v-if="showIntegration" :key="session.userId" />
    <NuxtPage
      v-else-if="libraryVisible || (!session.account && accountRoute)"
      :key="session.userId"
    />
  </NuxtLayout>
  <AppToast />
</template>
