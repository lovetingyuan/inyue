import { defineEventHandler, setResponseStatus } from "h3";
import { requireAccountSession } from "~~/server/utils/account-session";
import { playlists } from "../../database/library-schema";
import { libraryDatabase } from "../../utils/library";
import { withLibraryFiles } from "../../utils/library-files";
import {
  handlePlaylistWriteError,
  planNewPlaylistOrder,
  playlistFields,
  playlistRebalanceQueries,
} from "../../utils/library-playlists";
import { coverUpload, formText, uploadForm } from "../../utils/library-upload";

export default defineEventHandler(async (event) => {
  const { user } = await requireAccountSession(event, { user: { emailVerified: true } });
  const form = await uploadForm(event);
  const name = formText(form, "name", 250, true) ?? "";
  const cover = await coverUpload(form.get("cover"));
  const afterPlaylistId = formText(form, "afterPlaylistId", 100) ?? "";
  const db = libraryDatabase(event);
  const orderPlan = await planNewPlaylistOrder(db, user.id, afterPlaylistId);
  const playlist = await withLibraryFiles(event, user.id, [cover], async ([coverId]) => {
    const mainInsert = db
      .insert(playlists)
      .values({
        id: crypto.randomUUID(),
        ownerId: user.id,
        name,
        coverId,
        sortOrder: orderPlan.sortOrder,
        createdAt: Date.now(),
      })
      .returning(playlistFields);
    if (orderPlan.rebalance.length) {
      const [rows] = await db.batch([
        mainInsert,
        ...playlistRebalanceQueries(db, user.id, orderPlan.rebalance),
      ]);
      return rows[0];
    }
    return mainInsert.get();
  }).catch(handlePlaylistWriteError);
  setResponseStatus(event, 201);
  return playlist ? { ...playlist, songCount: 0 } : playlist;
});
