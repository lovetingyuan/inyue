<script setup lang="ts">
import { useSessionStore } from "~/stores/session";
import { useAppStore } from "~/stores/app";
import { useAppSession } from "~/composables/useAppSession";
import StartupScreen from "~/components/StartupScreen.vue";
import AppToast from "~/components/AppToast.vue";
import { computed, defineAsyncComponent, onServerPrefetch, watch } from "vue";
import { NuxtLayout, NuxtPage, NuxtPwaManifest, NuxtRouteAnnouncer } from "#components";
import { navigateTo, useHead, useNuxtApp, useRouter, useRuntimeConfig } from "#app";
import { useStorage } from "@vueuse/core";
import { storeToRefs } from "pinia";
import type { AppTheme } from "~/types/native-theme";
import type { SongLayoutPreference } from "~/types/song-layout";
import type { AppThemeColor } from "~/types/theme";
import { libraryReturnPath } from "~/utils/account-navigation";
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
const theme = useStorage<AppTheme>("music-theme", storedTheme, undefined, {
  initOnMounted: nuxtApp.payload.serverRendered,
  listenToStorageChanges: false,
  writeDefaults: false,
  serializer: {
    read: (value) => (value === "light" || value === "dark" ? value : "system"),
    write: (value) => value,
  },
});
const themeColor = useStorage<AppThemeColor>("music-theme-color", storedThemeColor, undefined, {
  initOnMounted: nuxtApp.payload.serverRendered,
  listenToStorageChanges: false,
  writeDefaults: false,
  serializer: {
    read: (value) => (isAppThemeColor(value) ? value : defaultThemeColor),
    write: (value) => value,
  },
});
useStorage<SongLayoutPreference>("music-song-layout", storedSongLayout, undefined, {
  initOnMounted: nuxtApp.payload.serverRendered,
  listenToStorageChanges: false,
  writeDefaults: false,
  serializer: {
    read: (value) =>
      value === "grid" || value === "grid-medium" || value === "grid-large" ? value : "list",
    write: (value) => value,
  },
});
useHead({
  htmlAttrs: {
    "data-theme": () => (theme.value === "system" ? undefined : theme.value),
    "data-theme-color": () =>
      themeColor.value === defaultThemeColor ? undefined : themeColor.value,
  },
});

if (import.meta.client) {
  watch(
    theme,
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
