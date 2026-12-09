import { Buffer } from "node:buffer";
import { createError, defineEventHandler, setResponseHeader } from "h3";
import { requireAccountSession } from "~~/server/utils/account-session";
import { userProfiles } from "../database/profile-schema";
import { accountProfile, isAvatarJpeg } from "../utils/account-profile";
import { libraryDatabase } from "../utils/library";
import { uploadForm } from "../utils/library-upload";
import { avatarMaxBytes, isProfileName } from "~~/shared/account-profile";
import { offlineExpiryHeader } from "~~/shared/offline-library";

const profileFields = new Set(["accountId", "name", "avatar", "resetAvatar"]);

export default defineEventHandler(async (event) => {
  const { user, session } = await requireAccountSession(event, { user: { emailVerified: true } });
  const form = await uploadForm(event, avatarMaxBytes + 8 * 1024);
  const account = form.get("accountId");
  if (
    typeof account !== "string" ||
    [...form.keys()].some((key) => !key || !profileFields.has(key))
  ) {
    throw createError({ statusCode: 400, statusMessage: "INVALID_FORM" });
  }
  if (account !== user.id) {
    throw createError({ statusCode: 409, statusMessage: "ACCOUNT_CHANGED" });
  }

  const nameField = form.get("name");
  const name = typeof nameField === "string" ? nameField.trim() : undefined;
  if (nameField !== undefined && (name === undefined || !name || !isProfileName(name))) {
    throw createError({ statusCode: 400, statusMessage: "INVALID_PROFILE_NAME" });
  }

  const avatar = form.get("avatar");
  const reset = form.get("resetAvatar");
  if (reset !== undefined && (avatar !== undefined || reset !== "true")) {
    throw createError({ statusCode: 400, statusMessage: "INVALID_FORM" });
  }
  let avatarBytes: Buffer | undefined;
  if (avatar !== undefined) {
    const avatarSize = typeof avatar === "string" ? Buffer.byteLength(avatar) : avatar.size;
    if (avatarSize > avatarMaxBytes) {
      throw createError({ statusCode: 413, statusMessage: "AVATAR_SIZE" });
    }
    if (typeof avatar === "string" || !avatar.name) {
      throw createError({ statusCode: 415, statusMessage: "INVALID_AVATAR" });
    }
    avatarBytes = Buffer.from(await avatar.arrayBuffer());
    if (!isAvatarJpeg(avatarBytes)) {
      throw createError({ statusCode: 415, statusMessage: "INVALID_AVATAR" });
    }
  }
  if (name === undefined && !avatarBytes && reset === undefined) {
    throw createError({ statusCode: 400, statusMessage: "INVALID_FORM" });
  }

  const changes = {
    ...(name !== undefined && { name }),
    ...(avatarBytes && { avatar: avatarBytes.toString("base64") }),
    ...(reset !== undefined && { avatar: null }),
  };
  const profile = await libraryDatabase(event)
    .insert(userProfiles)
    .values({ userId: user.id, ...changes })
    .onConflictDoUpdate({ target: userProfiles.userId, set: changes })
    .returning()
    .get();
  setResponseHeader(event, offlineExpiryHeader, String(new Date(session.expiresAt).getTime()));
  return accountProfile(user, profile);
});
