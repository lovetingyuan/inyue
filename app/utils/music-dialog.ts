import { computed, shallowReactive, type InjectionKey } from "vue";
import type { SongDetailsPreview } from "~~/shared/types/library";

export const openAppUpdateDialogKey: InjectionKey<() => void> = Symbol("openAppUpdateDialog");
export const openSongDetailsDialogKey: InjectionKey<
  (song: SongDetailsPreview, coverUrl?: string) => void
> = Symbol("openSongDetailsDialog");

const dialogs = shallowReactive<{ element: HTMLDialogElement }[]>([]);
// Only explicitly allowed music views may appear in the native resume preview.
export const dialogBlocksResumePreview = computed(() =>
  dialogs.some(
    ({ element }) => element.isConnected && !element.hasAttribute("data-resume-preview"),
  ),
);

export function showMusicDialog(dialog?: HTMLDialogElement | null) {
  if (!dialog || dialog.open) {
    return;
  }
  dialog.showModal();
  const entry = { element: dialog };
  dialogs.push(entry);
  dialog.addEventListener(
    "close",
    () => {
      const index = dialogs.indexOf(entry);
      if (index !== -1) {
        dialogs.splice(index, 1);
      }
    },
    { once: true },
  );
}

export function closeTopMusicDialog() {
  while (dialogs.length) {
    const dialog = dialogs.at(-1)?.element;
    if (dialog?.isConnected && dialog.open) {
      if (typeof dialog.requestClose === "function") {
        dialog.requestClose();
      } else if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) {
        dialog.close();
      }
      return true;
    }
    dialogs.pop();
  }
  return false;
}
