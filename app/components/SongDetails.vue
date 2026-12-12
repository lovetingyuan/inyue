<script setup lang="ts">
import { libraryError } from "~/utils/library-error";
import { linkifyText } from "~/utils/linkify-text";
import { useAppStore } from "~/stores/app";
import {
  useCoverQuery,
  usePlaylistState,
  useSongDetailsState,
} from "~/composables/useLibraryQueries";
import MusicArtwork from "~/components/MusicArtwork.vue";
import { computed, useId } from "vue";
import { FileText, Pencil, X } from "@lucide/vue";
import type { SongDetailsPreview } from "~~/shared/types/library";

const props = defineProps<{ initialSong: SongDetailsPreview; initialCoverUrl?: string }>();
const { data: details, error: queryError, asyncStatus } = useSongDetailsState();
const { playlists, allCount } = usePlaylistState();
const song = computed(() => details.value ?? props.initialSong);
const app = useAppStore();
const playlistsHeadingId = useId();
const covers = useCoverQuery(() => (song.value.coverId ? [song.value.coverId] : []));
const coverUrl = computed(() => {
  const id = song.value.coverId;
  if (!id) {
    return undefined;
  }
  return (
    covers.urls.value[id] ?? (id === props.initialSong.coverId ? props.initialCoverUrl : undefined)
  );
});
const error = computed(() =>
  !details.value && queryError.value && asyncStatus.value !== "loading"
    ? app.offline
      ? "歌曲详情尚未缓存。"
      : libraryError(queryError.value)
    : "",
);
const albumAndYear = computed(() => {
  const { album, year } = song.value;
  return [album, year ? `${year}年` : ""].filter(Boolean).join(" · ");
});
const credits = computed(() => {
  const lyricist = song.value.lyricist?.trim();
  const composer = song.value.composer?.trim();
  if (lyricist && composer && lyricist === composer) {
    return [{ label: "词曲", value: lyricist }];
  }
  return [
    ...(lyricist ? [{ label: "作词", value: lyricist }] : []),
    ...(composer ? [{ label: "作曲", value: composer }] : []),
  ];
});
const songPlaylists = computed(() => {
  const ids = song.value.playlistIds;
  if (!ids) {
    return [];
  }
  if (!ids.length) {
    return [{ id: "default", name: "默认歌单" }];
  }
  const idSet = new Set(ids);
  const matched = playlists.value.filter((item) => idSet.has(item.id));
  if (matched.length) {
    return matched.map(({ id, name }) => ({ id, name }));
  }
  return allCount.value !== undefined ? [{ id: "default", name: "默认歌单" }] : [];
});
const descriptionSegments = computed(() => {
  const description = song.value.description;
  return description?.trim() ? linkifyText(description) : [];
});
const hasDetails = computed(() =>
  Boolean(credits.value.length || songPlaylists.value.length || descriptionSegments.value.length),
);
const loading = computed(
  () => !details.value && !hasDetails.value && asyncStatus.value === "loading",
);
const emit = defineEmits<{ close: []; playlists: [] }>();
</script>

<template>
  <div
    class="flex min-h-0 flex-col pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))]"
  >
    <header
      class="relative shrink-0 bg-linear-to-br from-primary/15 via-base-200/80 to-base-100 px-4 py-5 sm:px-6"
    >
      <button
        type="button"
        class="btn btn-ghost btn-circle absolute top-2 right-2"
        aria-label="关闭歌曲详情"
        @click="emit('close')"
      >
        <X class="size-5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
      </button>
      <div class="flex items-center gap-3.5 pr-10 sm:gap-4">
        <MusicArtwork :src="coverUrl" zoomable class="w-18 shadow-md sm:w-22" />
        <div class="min-w-0 select-text">
          <h2
            class="line-clamp-2 wrap-anywhere text-xl leading-tight font-bold tracking-tight sm:text-2xl"
            :title="song.title"
          >
            {{ song.title }}
          </h2>
          <p class="mt-1 truncate text-sm font-medium" :title="song.artist">{{ song.artist }}</p>
          <p
            v-if="albumAndYear"
            class="mt-0.5 truncate text-xs text-base-content/70"
            :title="albumAndYear"
          >
            {{ albumAndYear }}
          </p>
        </div>
      </div>
    </header>
    <div role="status">
      <div v-if="loading" class="flex justify-center py-8">
        <span class="loading loading-spinner loading-sm" aria-hidden="true" />
        <span class="sr-only">正在加载歌曲详情…</span>
      </div>
      <div
        v-else-if="!error && !hasDetails"
        class="flex flex-col items-center justify-center gap-2.5 px-4 py-12 text-sm text-base-content/60 sm:px-6"
      >
        <FileText class="size-8 shrink-0 opacity-50" :stroke-width="1.5" aria-hidden="true" />
        <p>暂无歌曲详情</p>
      </div>
    </div>
    <div
      v-if="hasDetails"
      class="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
    >
      <dl v-if="credits.length" class="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <div
          v-for="credit in credits"
          :key="credit.label"
          class="flex min-w-0 items-baseline gap-2"
        >
          <dt class="shrink-0 text-base-content/65">{{ credit.label }}</dt>
          <dd class="wrap-anywhere font-medium select-text">{{ credit.value }}</dd>
        </div>
      </dl>
      <section v-if="descriptionSegments.length">
        <h3 class="mb-1 text-xs font-semibold text-base-content/65">简介</h3>
        <p
          class="select-text text-sm/relaxed wrap-anywhere whitespace-pre-wrap text-base-content/85"
        >
          <template v-for="(segment, index) in descriptionSegments" :key="index">
            <a
              v-if="segment.type === 'link'"
              :href="segment.href"
              class="link link-primary underline-offset-2"
              :target="app.native ? undefined : '_blank'"
              :rel="app.native ? undefined : 'noopener noreferrer'"
              >{{ segment.text }}</a
            >
            <template v-else>{{ segment.text }}</template>
          </template>
        </p>
      </section>
      <section
        v-if="songPlaylists.length"
        :aria-labelledby="playlistsHeadingId"
        class="flex items-start gap-2.5"
      >
        <h3
          :id="playlistsHeadingId"
          class="shrink-0 text-xs/6 font-semibold text-base-content/65"
        >
          所属歌单
        </h3>
        <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <ul class="contents">
            <li
              v-for="item in songPlaylists"
              :key="item.id"
              class="badge badge-soft max-w-full rounded-full text-xs font-medium"
              :title="item.name"
            >
              <span class="min-w-0 truncate">{{ item.name }}</span>
            </li>
          </ul>
          <button
            type="button"
            class="btn btn-ghost btn-xs shrink-0 gap-1 text-base-content/70"
            aria-label="编辑所属歌单"
            aria-haspopup="dialog"
            :disabled="app.offline"
            @click="emit('playlists')"
          >
            <Pencil class="size-3.5 shrink-0" :stroke-width="1.8" aria-hidden="true" />
            编辑
          </button>
        </div>
      </section>
    </div>
    <p v-if="error" class="shrink-0 px-4 py-4 text-sm text-error sm:px-6" role="alert">
      {{ error }}
    </p>
  </div>
</template>
