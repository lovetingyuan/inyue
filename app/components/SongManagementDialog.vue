<script setup lang="ts">
import { showMusicDialog } from "~/utils/music-dialog";
import { libraryError } from "~/utils/library-error";
import { useLibraryStore } from "~/stores/library";
import { useAppStore } from "~/stores/app";
import { useMusicApi } from "~/composables/useMusicApi";
import { useSongDetailsState } from "~/composables/useLibraryQueries";
import { useLibraryDelete } from "~/composables/useLibraryMutations";
import SongPlaylistPicker from "~/components/SongPlaylistPicker.vue";
import SongDetails from "~/components/SongDetails.vue";
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  useTemplateRef,
} from "vue";
import type {
  Song,
  SongDetails as SongDetailsData,
  SongListItem,
  SongDetailsPreview,
} from "~~/shared/types/library";

const SongEditor = defineAsyncComponent(() => import("~/components/SongEditor.vue"));

defineProps<{ coverUrls: Record<string, string> }>();

const app = useAppStore();
const library = useLibraryStore();
const { request } = useMusicApi();
const { data: details } = useSongDetailsState();
const dialog = useTemplateRef("dialog");
const songEditor = useTemplateRef("songEditor");
const playlistPicker = useTemplateRef("playlistPicker");
const editing = shallowRef<Song>();
const detailSong = shallowRef<SongDetailsPreview>();
const detailCoverUrl = ref<string>();
const selectedSong = shallowRef<SongListItem>();
const playlistSong = shallowRef<SongDetailsPreview>();
const targetSong = computed(() => details.value ?? selectedSong.value);
const panel = ref<"song" | "details" | "delete">();
const libraryDelete = useLibraryDelete();
const pending = libraryDelete.isLoading;
const dialogError = ref("");

function closePanel() {
  panel.value = undefined;
  detailSong.value = undefined;
  detailCoverUrl.value = undefined;
  selectedSong.value = undefined;
  playlistSong.value = undefined;
  editing.value = undefined;
  library.songId = undefined;
}

async function open(song: SongDetailsPreview, coverUrl?: string) {
  detailSong.value = song;
  detailCoverUrl.value = coverUrl;
  selectedSong.value = undefined;
  playlistSong.value = undefined;
  editing.value = undefined;
  library.songId = song.id;
  dialogError.value = "";
  panel.value = "details";
  await nextTick();
  showMusicDialog(dialog.value);
}

async function openEdit(song: SongListItem) {
  if (app.offline) {
    return;
  }
  detailSong.value = undefined;
  detailCoverUrl.value = undefined;
  selectedSong.value = song;
  playlistSong.value = undefined;
  let fullSong: SongDetailsData | undefined;
  try {
    ({ _data: fullSong } = await request<SongDetailsData>(`/api/songs/${song.id}`));
  } catch (cause) {
    if (selectedSong.value === song) {
      app.showToast(libraryError(cause), { tone: "error" });
    }
    return;
  }
  if (selectedSong.value !== song || !fullSong || app.offline) {
    return;
  }
  editing.value = fullSong;
  library.songId = song.id;
  dialogError.value = "";
  panel.value = "song";
  await nextTick();
  showMusicDialog(dialog.value);
}

async function openPlaylists(song: SongListItem) {
  if (app.offline) {
    return;
  }
  detailSong.value = undefined;
  detailCoverUrl.value = undefined;
  selectedSong.value = undefined;
  playlistSong.value = song;
  editing.value = undefined;
  library.songId = song.id;
  dialogError.value = "";
  panel.value = undefined;
  await nextTick();
  await playlistPicker.value?.open();
}

async function openDetailPlaylists() {
  if (app.offline) {
    return;
  }
  const song = details.value ?? detailSong.value;
  if (!song?.playlistIds) {
    return;
  }
  playlistSong.value = song;
  await nextTick();
  await playlistPicker.value?.open();
}

function closePlaylistPicker() {
  playlistSong.value = undefined;
  if (!panel.value) {
    closePanel();
  }
}

async function openDelete(song: SongListItem) {
  if (app.offline) {
    return;
  }
  detailSong.value = undefined;
  detailCoverUrl.value = undefined;
  selectedSong.value = song;
  playlistSong.value = undefined;
  editing.value = undefined;
  library.songId = song.id;
  dialogError.value = "";
  panel.value = "delete";
  await nextTick();
  showMusicDialog(dialog.value);
}

async function removeSong() {
  const id = targetSong.value?.id;
  if (!id || pending.value || app.offline) {
    return;
  }
  dialogError.value = "";
  try {
    await libraryDelete.mutateAsync({ kind: "song", id });
    dialog.value?.close();
    app.showToast("已删除歌曲", { tone: "success" });
  } catch (cause) {
    dialogError.value = libraryError(cause);
  }
}

onBeforeUnmount(() => {
  selectedSong.value = undefined;
  playlistSong.value = undefined;
  library.songId = undefined;
});

defineExpose({ open, openEdit, openPlaylists, openDelete });
</script>

<template>
  <dialog
    v-if="panel"
    ref="dialog"
    class="modal modal-bottom sm:modal-middle"
    :aria-label="panel === 'details' ? '歌曲详情' : panel === 'delete' ? '删除歌曲' : '编辑歌曲'"
    data-resume-preview
    @cancel="(pending || songEditor?.busy) && $event.preventDefault()"
    @close="closePanel"
  >
    <div
      class="modal-box"
      :class="
        panel === 'details'
          ? 'flex max-h-[min(85dvh,42rem)] flex-col overflow-hidden p-0'
          : 'safe-panel'
      "
    >
      <SongEditor
        v-if="panel === 'song' && editing"
        ref="songEditor"
        :song="editing"
        :cover-url="editing.coverId ? coverUrls[editing.coverId] : undefined"
        @cancel="dialog?.close()"
        @saved="dialog?.close()"
      />
      <SongDetails
        v-else-if="panel === 'details' && detailSong"
        :initial-song="detailSong"
        :initial-cover-url="
          detailCoverUrl ?? (detailSong.coverId ? coverUrls[detailSong.coverId] : undefined)
        "
        @close="dialog?.close()"
        @playlists="openDetailPlaylists"
      />
      <div v-else-if="panel === 'delete'" class="grid gap-3">
        <h2 class="text-lg font-semibold">删除《{{ targetSong?.title }}》？</h2>
        <p v-if="dialogError" class="text-sm text-error" role="alert">{{ dialogError }}</p>
        <div class="flex justify-end gap-2">
          <button class="btn" :disabled="pending" @click="dialog?.close()">取消</button>
          <button
            class="btn btn-error"
            :disabled="pending || app.offline"
            :aria-busy="pending"
            @click="removeSong"
          >
            <span v-if="pending" class="loading loading-spinner loading-xs" aria-hidden="true" />
            确认删除
          </button>
        </div>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop">
      <button tabindex="-1" :disabled="pending || songEditor?.busy">关闭曲库弹窗</button>
    </form>
  </dialog>
  <SongPlaylistPicker
    v-if="playlistSong"
    ref="playlistPicker"
    :initial-song="playlistSong"
    @close="closePlaylistPicker"
  />
</template>
