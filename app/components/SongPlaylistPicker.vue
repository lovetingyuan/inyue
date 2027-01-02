<script setup lang="ts">
import { showMusicDialog } from "~/utils/music-dialog";
import { libraryError } from "~/utils/library-error";
import { useAppStore } from "~/stores/app";
import {
  useCoverQuery,
  usePlaylistState,
  useSongDetailsState,
} from "~/composables/useLibraryQueries";
import { useSongMembershipSave } from "~/composables/useLibraryMutations";
import MusicArtwork from "~/components/MusicArtwork.vue";
import { computed, nextTick, ref, useId, useTemplateRef, watch } from "vue";
import type { SongDetailsPreview } from "~~/shared/types/library";

const props = defineProps<{ initialSong?: SongDetailsPreview }>();
const emit = defineEmits<{ close: [] }>();
const { data: details } = useSongDetailsState();
const song = computed(() => details.value ?? props.initialSong);
const { playlists } = usePlaylistState();
const membership = useSongMembershipSave();
const dialog = useTemplateRef("dialog");
const list = useTemplateRef("list");
const heading = useTemplateRef("heading");
const titleId = useId();
const selected = ref(new Set<string>());
const saving = membership.isLoading;
const app = useAppStore();
const error = ref("");
const playlistErrors = ref(new Map<string, string>());
const partialSave = ref(false);
const opened = ref(false);
const { urls: covers } = useCoverQuery(
  () => (opened.value ? playlists.value.flatMap(({ coverId }) => (coverId ? [coverId] : [])) : []),
  "thumb",
);
const changes = computed(() => {
  const saved = new Set(song.value?.playlistIds);
  return playlists.value.filter(({ id }) => selected.value.has(id) !== saved.has(id));
});

async function open() {
  if (app.offline || dialog.value?.open || !song.value?.playlistIds) {
    return;
  }
  selected.value = new Set(song.value.playlistIds);
  error.value = "";
  playlistErrors.value.clear();
  partialSave.value = false;
  opened.value = true;
  await nextTick();
  showMusicDialog(dialog.value);
  if (list.value) {
    list.value.scrollTop = 0;
  }
  requestAnimationFrame(() => {
    if (dialog.value?.open && !dialog.value.contains(document.activeElement)) {
      heading.value?.focus();
    }
  });
}

async function save() {
  if (app.offline) {
    return;
  }
  const songId = song.value?.id;
  if (saving.value || !songId || !changes.value.length) {
    return;
  }
  error.value = "";
  playlistErrors.value.clear();
  partialSave.value = false;
  const updates = changes.value.map(({ id }) => ({ id, included: selected.value.has(id) }));
  try {
    const result = await membership.mutateAsync({ songId, changes: updates });
    if (result.succeeded.length === updates.length) {
      const added = updates.some((item) => item.included);
      const removed = updates.some((item) => !item.included);
      dialog.value?.close();
      app.showToast(added && removed ? "已更新所属歌单" : added ? "已加入歌单" : "已移出歌单", {
        tone: "success",
      });
    } else {
      partialSave.value = result.succeeded.length > 0;
      error.value = result.error;
      for (const { id, message } of result.failed) {
        if (playlists.value.some((item) => item.id === id)) {
          playlistErrors.value.set(id, message);
        } else {
          error.value ||= message;
        }
      }
    }
  } catch (cause) {
    error.value = libraryError(cause);
  }
}

watch(
  () => opened.value && app.offline,
  (offline) => {
    if (offline) {
      app.notifyOffline();
    }
  },
  { immediate: true },
);

function handleClose() {
  opened.value = false;
  emit("close");
}

defineExpose({ open });
</script>

<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom sm:modal-middle open:visible"
    :aria-labelledby="titleId"
    data-resume-preview
    @cancel="saving && $event.preventDefault()"
    @close="handleClose"
  >
    <form
      class="modal-box flex max-h-[min(78dvh,36rem)] flex-col overflow-hidden p-0 sm:max-w-md"
      @submit.prevent="save"
    >
      <header class="flex shrink-0 items-center border-b border-base-300/70 px-4 py-4 sm:px-5">
        <h2
          :id="titleId"
          ref="heading"
          class="text-lg font-bold outline-none"
          tabindex="-1"
          autofocus
        >
          加入歌单
        </h2>
      </header>
      <div ref="list" class="min-h-0 overflow-y-auto overscroll-contain px-3 py-2 sm:px-4">
        <fieldset class="min-w-0" :disabled="saving || app.offline" aria-label="选择歌单">
          <ul v-if="playlists.length" class="grid gap-1">
            <li v-for="item in playlists" :key="item.id">
              <label
                class="validator flex min-h-14 cursor-pointer items-center gap-3 rounded-field border px-2.5 py-2 hover:bg-base-200/80 has-checked:bg-primary/10 has-disabled:cursor-not-allowed has-disabled:opacity-60"
                :class="
                  playlistErrors.has(item.id)
                    ? 'border-error'
                    : 'border-transparent focus-within:border-primary'
                "
              >
                <MusicArtwork :src="item.coverId ? covers[item.coverId] : undefined" class="w-9" />
                <span class="min-w-0 flex-1 truncate text-sm font-medium" :title="item.name">{{
                  item.name
                }}</span>
                <input
                  v-model="selected"
                  type="checkbox"
                  :value="item.id"
                  class="checkbox checkbox-sm shrink-0"
                  :class="playlistErrors.has(item.id) ? 'checkbox-error' : 'checkbox-primary'"
                  :aria-invalid="playlistErrors.has(item.id)"
                  :aria-describedby="
                    playlistErrors.has(item.id) ? `${titleId}-${item.id}-error` : undefined
                  "
                  @change="playlistErrors.delete(item.id)"
                />
              </label>
              <p
                v-if="playlistErrors.has(item.id)"
                :id="`${titleId}-${item.id}-error`"
                class="validator-hint mt-1 px-2.5"
                role="alert"
              >
                {{ playlistErrors.get(item.id) }}
              </p>
            </li>
          </ul>
          <p v-else class="px-2 py-8 text-center text-sm text-base-content/70">还没有自建歌单</p>
        </fieldset>
      </div>
      <footer
        class="shrink-0 border-t border-base-300/70 px-4 pt-3 pb-[calc(0.75rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:px-5"
      >
        <p v-if="partialSave" class="mb-2 text-sm" role="status">部分歌单已保存。</p>
        <p v-if="error" class="mb-2 text-sm text-error" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <button
            type="button"
            class="btn btn-ghost min-w-18"
            :disabled="saving"
            @click="dialog?.close()"
          >
            取消
          </button>
          <button
            type="submit"
            class="btn btn-primary min-w-18"
            :disabled="saving || !changes.length || app.offline"
            :aria-busy="saving"
          >
            <span v-if="saving" class="loading loading-spinner loading-xs" aria-hidden="true" />
            {{ saving ? "保存中…" : "保存" }}
          </button>
        </div>
      </footer>
    </form>
    <form method="dialog" class="modal-backdrop">
      <button tabindex="-1" :disabled="saving">关闭歌单选择</button>
    </form>
  </dialog>
</template>
