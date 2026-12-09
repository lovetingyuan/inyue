import { createError, defineEventHandler, getRouterParam } from "h3";
import { requireAccountSession } from "~~/server/utils/account-session";
import { playlists } from "../../database/library-schema";
import { libraryDatabase } from "../../utils/library";
import { cleanupUserFiles, withLibraryFiles } from "../../utils/library-files";
import {
  handlePlaylistWriteError,
  ownedPlaylist,
  planPlaylistReorder,
  playlistFields,
  playlistOwner,
  playlistRebalanceQueries,
} from "../../utils/library-playlists";
import { coverUpload, formText, uploadForm } from "../../utils/library-upload";

export default defineEventHandler(async (event) => {
  const { user } = await requireAccountSession(event, { user: { emailVerified: true } });
  const db = libraryDatabase(event);
  const id = getRouterParam(event, "id") ?? "";
  const existing = await ownedPlaylist(db, user.id, id);
  const form = await uploadForm(event);
  const name = formText(form, "name", 250, true) ?? "";
  const cover = await coverUpload(form.get("cover"));
  const remove = formText(form, "removeCover", 4) === "true";
  const afterPlaylistId = form.has("afterPlaylistId")
    ? (formText(form, "afterPlaylistId", 100) ?? "")
    : undefined;
  const orderPlan =
    afterPlaylistId !== undefined
      ? await planPlaylistReorder(db, user.id, id, afterPlaylistId)
      : null;
  const playlist = await withLibraryFiles(
    event,
    user.id,
    [cover],
    async ([coverId]) => {
      const mainUpdate = db
        .update(playlists)
        .set({
          name,
          ...(cover || remove ? { coverId } : {}),
          ...(orderPlan ? { sortOrder: orderPlan.sortOrder } : {}),
        })
        .where(playlistOwner(user.id, id))
        .returning(playlistFields);
      const updated = orderPlan?.rebalance.length
        ? (
            await db.batch([
              mainUpdate,
              ...playlistRebalanceQueries(db, user.id, orderPlan.rebalance),
            ])
          )[0][0]
        : await mainUpdate.get();
      if (!updated) {
        throw createError({ statusCode: 404, statusMessage: "PLAYLIST_NOT_FOUND" });
      }
      return updated;
    },
    existing.coverId,
  ).catch(handlePlaylistWriteError);
  await cleanupUserFiles(event, user.id);
  return playlist;
});
