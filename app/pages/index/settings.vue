<script setup lang="ts">
import AccountAvatar from "~/components/AccountAvatar.vue";
import AccountProfileDialog from "~/components/AccountProfileDialog.vue";
import LogoutConfirmDialog from "~/components/LogoutConfirmDialog.vue";
import OfflineCacheSettings from "~/components/OfflineCacheSettings.vue";
import ThemeColorPicker from "~/components/ThemeColorPicker.vue";
import { useAppStore } from "~/stores/app";
import { useSessionStore } from "~/stores/session";
import { useUpdateStore } from "~/stores/update";
import { openAppUpdateDialogKey } from "~/utils/music-dialog";
import { useHead, useRouter } from "#app";
import { definePageMeta } from "#imports";
import { ArrowLeft, HardDrive, LogOut, Pencil, Share2, SlidersHorizontal } from "@lucide/vue";
import { useEventListener, usePreferredDark } from "@vueuse/core";
import { storeToRefs } from "pinia";
import { computed, inject, onMounted, ref, shallowRef, useId, useTemplateRef } from "vue";
import type { AppTheme } from "~/types/native-theme";
import type { SongLayoutPreference } from "~/types/song-layout";
import { appName, appSlogan, githubRepositoryUrl, officialSiteUrl } from "~~/shared/app-brand";

defineOptions({ name: "SettingsPage" });
definePageMeta({ name: "settings" });
useHead({ title: `设置 · ${appName}` }, { tagPriority: "critical" });

const themeOptions: readonly { value: AppTheme; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];
const songLayoutOptions: readonly { value: SongLayoutPreference; label: string }[] = [
  { value: "list", label: "列表" },
  { value: "grid", label: "小网格" },
  { value: "grid-medium", label: "中网格" },
  { value: "grid-large", label: "大网格" },
];
const themeLabelId = useId();
const themeGroupName = useId();
const songLayoutLabelId = useId();
const songLayoutGroupName = useId();

const router = useRouter();
const session = useSessionStore();
const update = useUpdateStore();
const { account } = storeToRefs(session);
const { theme, themeColor, songLayout, offline, native } = storeToRefs(useAppStore());
const { currentVersion, checking } = storeToRefs(update);
const openUpdateDialog = inject(openAppUpdateDialogKey);
const updateFeedback = ref("");
const prefersDark = usePreferredDark();
const githubIcon = computed(() =>
  theme.value === "dark" || (theme.value === "system" && prefersDark.value)
    ? "/assets/icon/github-white.svg"
    : "/assets/icon/github-black.svg",
);
const profileEditor = useTemplateRef("profileEditor");
const logoutConfirm = useTemplateRef("logoutConfirm");
const sharing = ref(false);
const shareFeedback = ref<"copied" | "manual" | "failed">();
const buildInfo = shallowRef<Window["__INYUE_BUILD_INFO__"]>();
const buildLabel = computed(() => {
  const time = buildInfo.value?.time;
  if (!Number.isFinite(time) || !time) {
    return "未知";
  }
  const formatted = new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(time));
  return buildInfo.value?.hash ? `${formatted} · ${buildInfo.value.hash}` : formatted;
});

onMounted(readBuildInfo);
useEventListener("load", readBuildInfo, { once: true });

function readBuildInfo() {
  buildInfo.value = window.__INYUE_BUILD_INFO__;
}

function leave() {
  if (window.history.state?.back) {
    router.back();
  } else {
    void router.replace("/");
  }
}

function formatBytes(size: number) {
  return size >= 1024 ** 3
    ? `${(size / 1024 ** 3).toFixed(2)} GiB`
    : `${(size / 1024 ** 2).toFixed(1)} MiB`;
}

async function checkForUpdate() {
  if (!native.value) {
    return;
  }
  updateFeedback.value = "";
  const hasUpdate = await update.checkForUpdate(true);
  if (hasUpdate) {
    if (router.currentRoute.value.name === "settings") {
      openUpdateDialog?.();
    }
  } else {
    updateFeedback.value = hasUpdate === false ? "暂无新版" : "检查失败";
  }
}

async function shareApp() {
  if (sharing.value) {
    return;
  }

  const data = { title: appName, text: appName, url: officialSiteUrl };
  sharing.value = true;
  shareFeedback.value = undefined;
  try {
    if (native.value) {
      const { Share } = await import("@capacitor/share");
      await Share.share({ ...data, dialogTitle: `分享 ${appName}` });
    } else if (typeof navigator.share === "function" && navigator.canShare?.(data) !== false) {
      await navigator.share(data);
    } else {
      shareFeedback.value = "manual";
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${appName} ${officialSiteUrl}`);
        shareFeedback.value = "copied";
      }
    }
  } catch (error) {
    const canceled =
      (error instanceof DOMException && error.name === "AbortError") ||
      (native.value && error instanceof Error && error.message === "Share canceled");
    if (!canceled && shareFeedback.value !== "manual") {
      shareFeedback.value = "failed";
    }
  } finally {
    sharing.value = false;
  }
}
</script>

<template>
  <section
    v-if="account"
    class="flex min-h-0 min-w-0 flex-1 flex-col"
    aria-labelledby="settings-title"
  >
    <header class="shrink-0 px-4 pt-4 pb-2 sm:px-8 sm:pt-6 sm:pb-3">
      <div class="mx-auto max-w-5xl">
        <div class="flex items-center gap-1.5">
          <h1 id="settings-title" aria-labelledby="settings-title-label">
            <button
              type="button"
              class="btn btn-ghost -ml-3 text-base"
              aria-label="设置，返回"
              @click="leave"
            >
              <ArrowLeft class="size-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
              <span id="settings-title-label">设置</span>
            </button>
          </h1>
          <span
            role="status"
            :class="offline ? 'badge badge-warning badge-sm md:hidden' : 'sr-only'"
          >
            {{ offline ? "离线" : "" }}
          </span>
          <button
            type="button"
            class="btn btn-ghost btn-sm -mr-2 ml-auto"
            :disabled="sharing || session.signingOut"
            :aria-busy="sharing"
            @click="shareApp"
          >
            <span v-if="sharing" class="loading loading-spinner loading-xs" aria-hidden="true" />
            <Share2 v-else class="size-4" aria-hidden="true" />
            分享
          </button>
        </div>

        <p
          role="status"
          class="wrap-anywhere text-sm text-base-content/75"
          :class="shareFeedback ? 'mt-2 text-right' : 'sr-only'"
        >
          <template v-if="shareFeedback === 'copied'">已复制分享链接</template>
          <template v-else-if="shareFeedback === 'failed'">分享失败，请重试。</template>
          <template v-else-if="shareFeedback === 'manual'">
            手动复制官网链接
            <a class="link select-text" :href="officialSiteUrl">{{ officialSiteUrl }}</a>
          </template>
        </p>
      </div>
    </header>

    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-4 sm:px-8 sm:pb-6">
      <div class="mx-auto max-w-5xl">
        <section
          class="card mb-4 border border-primary/15 bg-linear-to-br from-primary/12 via-base-100 to-base-100 sm:mb-5"
          aria-labelledby="settings-profile"
        >
          <div class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-5 sm:p-5">
            <div class="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
              <AccountAvatar
                :image="account.image"
                :name="account.name"
                class="size-12 text-xl sm:size-14 sm:text-2xl"
              />
              <div class="min-w-0 flex-1">
                <h2
                  id="settings-profile"
                  class="truncate text-lg font-bold tracking-tight sm:text-xl"
                  :title="account.name"
                >
                  {{ account.name }}
                </h2>
                <p class="mt-0.5 flex items-start gap-1.5 text-sm text-base-content/75">
                  <span class="min-w-0 wrap-anywhere leading-4">{{ account.email }}</span>
                  <img
                    v-if="account.google"
                    src="/assets/icon/google-g.png"
                    width="16"
                    height="16"
                    class="mt-0.5 size-4 shrink-0 rounded-sm bg-google-icon-background object-contain p-0.5"
                    alt="Google 登录"
                    title="Google 登录"
                  />
                </p>
              </div>
            </div>
            <div
              class="flex shrink-0 items-center justify-end gap-1 border-t border-base-300/70 pt-2.5 sm:border-t-0 sm:pt-0"
            >
              <button
                type="button"
                class="btn btn-ghost btn-xs sm:btn-sm"
                aria-haspopup="dialog"
                :disabled="session.signingOut || offline"
                @click="profileEditor?.open(account)"
              >
                <Pencil class="size-4" aria-hidden="true" />
                编辑资料
              </button>
              <button
                type="button"
                class="btn btn-error btn-ghost btn-xs sm:btn-sm"
                aria-haspopup="dialog"
                :disabled="session.signingOut || offline"
                @click="logoutConfirm?.open()"
              >
                <LogOut class="size-4" aria-hidden="true" />
                退出登录
              </button>
            </div>
          </div>
        </section>

        <p v-if="session.logoutError" class="alert alert-error mb-4" role="alert">
          {{ session.logoutError }}
        </p>

        <div class="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <section
            class="card card-border min-w-0 bg-base-100"
            aria-labelledby="settings-preferences"
          >
            <div class="p-4 sm:p-5">
              <h2
                id="settings-preferences"
                class="mb-4 flex items-center gap-2 text-base font-semibold"
              >
                <SlidersHorizontal class="size-4 text-base-content/65" aria-hidden="true" />
                偏好设置
              </h2>
              <div class="grid gap-4">
                <div class="grid gap-2">
                  <span :id="themeLabelId" class="text-sm font-medium">主题模式</span>
                  <div class="join w-full" role="radiogroup" :aria-labelledby="themeLabelId">
                    <input
                      v-for="option in themeOptions"
                      :key="option.value"
                      v-model="theme"
                      type="radio"
                      class="join-item btn min-w-0 flex-1 px-1"
                      :name="themeGroupName"
                      :value="option.value"
                      :aria-label="option.label"
                    />
                  </div>
                </div>
                <ThemeColorPicker v-model="themeColor" />
                <div class="grid gap-2">
                  <span :id="songLayoutLabelId" class="text-sm font-medium">歌曲布局</span>
                  <div class="join w-full" role="radiogroup" :aria-labelledby="songLayoutLabelId">
                    <input
                      v-for="option in songLayoutOptions"
                      :key="option.value"
                      v-model="songLayout"
                      type="radio"
                      class="join-item btn min-w-0 flex-1 px-1"
                      :name="songLayoutGroupName"
                      :value="option.value"
                      :aria-label="option.label"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          <div class="grid min-w-0 gap-4 sm:gap-5">
            <section class="card card-border bg-base-100" aria-labelledby="settings-storage">
              <div class="grid gap-3 p-4 sm:p-5">
                <h2 id="settings-storage" class="flex items-center gap-2 text-base font-semibold">
                  <HardDrive class="size-4 text-base-content/65" aria-hidden="true" />
                  存储
                </h2>
                <label class="grid gap-2">
                  <span
                    class="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm"
                  >
                    <span class="font-medium">存储用量</span>
                    <span class="text-base-content/75 tabular-nums text-xs sm:text-sm">
                      {{ formatBytes(account.storage.usedBytes) }} /
                      {{ formatBytes(account.storage.quotaBytes) }}
                    </span>
                  </span>
                  <progress
                    class="progress progress-primary h-1.5 w-full"
                    :value="account.storage.usedBytes"
                    :max="account.storage.quotaBytes || 1"
                  />
                </label>
                <OfflineCacheSettings
                  v-if="native"
                  :account-id="account.id"
                  class="mt-1 border-t border-base-300 pt-3"
                />
              </div>
            </section>

            <section class="card card-border bg-base-100" aria-labelledby="settings-about">
              <div class="grid gap-3 p-4 sm:p-5">
                <div class="flex items-center gap-2.5">
                  <img
                    src="/assets/icon/inyue.svg"
                    width="32"
                    height="32"
                    class="shrink-0"
                    alt=""
                  />
                  <div class="min-w-0 flex-1">
                    <h2 id="settings-about" class="text-base font-semibold leading-tight">
                      关于 {{ appName }}
                    </h2>
                    <p class="text-xs text-base-content/65">{{ appSlogan }}</p>
                  </div>
                  <a
                    :href="githubRepositoryUrl"
                    class="btn btn-ghost btn-square btn-sm -mr-2 shrink-0"
                    :target="native ? undefined : '_blank'"
                    :rel="native ? undefined : 'noopener noreferrer'"
                    aria-label="打开 GitHub 仓库"
                  >
                    <img :src="githubIcon" class="size-4 object-contain" alt="" />
                  </a>
                </div>
                <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                  <dt class="self-center text-base-content/65">版本</dt>
                  <dd class="flex flex-wrap items-center justify-between gap-x-2">
                    <span class="tabular-nums">v{{ currentVersion }}</span>
                    <div v-if="native" class="ml-auto flex items-center gap-2">
                      <span role="status" class="text-xs text-base-content/75">
                        {{ updateFeedback }}
                      </span>
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        aria-haspopup="dialog"
                        :disabled="checking"
                        :aria-busy="checking"
                        @click="checkForUpdate"
                      >
                        <span
                          v-if="checking"
                          class="loading loading-spinner loading-xs"
                          aria-hidden="true"
                        />
                        {{ checking ? "检查中…" : "检查更新" }}
                      </button>
                    </div>
                  </dd>
                  <dt class="text-base-content/65">构建</dt>
                  <dd class="wrap-anywhere tabular-nums">{{ buildLabel }}</dd>
                </dl>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>

    <AccountProfileDialog :key="account.id" ref="profileEditor" />
    <LogoutConfirmDialog ref="logoutConfirm" />
  </section>
</template>
