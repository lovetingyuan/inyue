import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { test } from "node:test";
import { createTestHarness } from "wrangler";

test("Worker auth, library, media and migrations", async (t) => {
  const origin = "http://127.0.0.1:8794";
  const sample = await readFile(new URL("./fixtures/silence.mp3", import.meta.url));
  const audio = new File([sample], "sample.mp3", { type: "audio/mpeg" });
  const image = new File(
    [
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMwTptpnDaTAUIBAB/uBMm6iK1UAAAAAElFTkSuQmCC",
        "base64",
      ),
    ],
    "cover.png",
    { type: "image/png" },
  );
  const lyrics = new File(["[00:00.00]Fixture lyrics"], "sample.lrc");
  const harness = createTestHarness({
    workers: [
      {
        configPath: ".output/server/wrangler.json",
        vars: {
          NUXT_PUBLIC_SITE_URL: origin,
          NUXT_MAIL_PREVIEW: true,
          NUXT_LIBRARY_QUOTA_BYTES: audio.size + 2 * image.size,
          NUXT_SENTRY_SERVER_DSN: "",
        },
        secrets: {
          NUXT_BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
          NUXT_MEDIA_SIGNING_SECRET: crypto.randomUUID() + crypto.randomUUID(),
          NUXT_RESEND_API_KEY: "",
        },
      },
    ],
  });
  t.after(() => harness.close());
  await harness.listen();
  const worker = harness.getWorker();
  await worker.applyD1Migrations("DB");
  const { DB: db } = await worker.getEnv();
  const android = "https://localhost";
  const email = `integration-${crypto.randomUUID()}@example.test`;
  const password = `Verify-${crypto.randomUUID()}`;
  const name = "Integration";
  const signIn = { email, password };
  const clientIp = `198.18.${crypto.getRandomValues(new Uint8Array(2)).join(".")}`;
  const previousLog = harness.getLogs().length;

  function call(path, { body, headers, method, requestOrigin = origin } = {}) {
    return harness.fetch(new URL(path, origin), {
      method: method ?? (body ? "POST" : "GET"),
      redirect: "manual",
      headers: {
        origin: requestOrigin,
        "cf-connecting-ip": clientIp,
        ...(body ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  async function check(response, status) {
    if (response.status !== status) {
      const problem = await response
        .clone()
        .json()
        .catch(() => null);
      assert.equal(
        response.status,
        status,
        `Expected HTTP ${status}, received ${response.status} (${problem?.statusMessage ?? problem?.code ?? response.statusText}).`,
      );
    }
    return response;
  }

  function cookie(response) {
    const value = response.headers.getSetCookie().find((line) => line.includes("session_token="));
    assert.ok(value);
    return value.split(";")[0];
  }

  async function mailLink(label, start) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const link = harness
        .getLogs()
        .slice(start)
        .find(({ message }) => message.includes(`[本地邮件预览] ${label}`))
        ?.message.match(/https?:\/\/[^\s]+/)?.[0];
      if (link) {
        assert.equal(new URL(link).origin, origin);
        return link;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw new Error(`Missing local mail preview for ${label}`);
  }

  await check(await call("/api/account"), 401);
  await check(await call("/api/account", { requestOrigin: "https://example.test" }), 403);
  const cors = await check(
    await call("/api/account", {
      method: "OPTIONS",
      requestOrigin: android,
      headers: {
        "access-control-request-method": "GET",
        "access-control-request-headers": "authorization",
      },
    }),
    204,
  );
  assert.equal(cors.headers.get("access-control-allow-origin"), android);
  await check(
    await call("/api/auth/sign-up/email", { body: { ...signIn, name, callbackURL: "/" } }),
    200,
  );
  const verification = await mailLink("验证邮箱", previousLog);
  await check(await call("/api/auth/sign-in/email", { body: signIn }), 403);
  const resendLog = harness.getLogs().length;
  await check(
    await call("/api/auth/send-verification-email", { body: { email, callbackURL: "/" } }),
    200,
  );
  await mailLink("验证邮箱", resendLog);
  await check(await call(verification), 302);

  const web = await check(await call("/api/auth/sign-in/email", { body: signIn }), 200);
  const webHeaders = { cookie: cookie(web) };
  const accountResponse = await check(await call("/api/account", { headers: webHeaders }), 200);
  const webAccount = await accountResponse.json();
  assert.equal(webAccount.email, email);
  assert.ok(Number(accountResponse.headers.get("x-inyue-session-expires")) > Date.now());
  assert.equal(accountResponse.headers.get("cache-control"), "private, no-store");

  const native = await check(
    await call("/api/auth/sign-in/email", { body: signIn, requestOrigin: android }),
    200,
  );
  const token = native.headers.get("set-auth-token");
  assert.ok(token);
  assert.equal(native.headers.get("access-control-allow-origin"), android);
  const headers = { authorization: `Bearer ${token}` };
  assert.equal(
    (
      await (
        await check(await call("/api/account", { headers, requestOrigin: android }), 200)
      ).json()
    ).email,
    email,
  );

  const song = await (
    await check(
      await multipart(
        "/api/songs",
        { title: "Étoile Sample", artist: "Integration", audio, cover: image, lyrics },
        webHeaders,
      ),
      201,
    )
  ).json();
  const media = await signedMedia(song.audioId, headers);
  const head = await check(await call(media, { method: "HEAD" }), 200);
  const size = Number(head.headers.get("content-length"));
  assert.ok(size > 128);
  assert.equal(head.headers.get("content-type"), "audio/mpeg");
  assert.equal(head.headers.get("accept-ranges"), "bytes");
  const partial = await check(await call(media, { headers: { range: "bytes=128-255" } }), 206);
  assert.equal(partial.headers.get("content-range"), `bytes 128-255/${size}`);
  assert.equal((await partial.arrayBuffer()).byteLength, 128);
  const invalid = await check(await call(media, { headers: { range: `bytes=${size}-` } }), 416);
  assert.equal(invalid.headers.get("content-range"), `bytes */${size}`);
  const suffix = await check(await call(media, { headers: { range: "bytes=-16" } }), 206);
  assert.equal((await suffix.arrayBuffer()).byteLength, 16);
  const altered = new URL(media);
  altered.searchParams.set("sig", "0".repeat(64));
  await check(await call(altered), 403);
  await check(await call("/api/auth/sign-out", { body: {}, headers, requestOrigin: android }), 200);
  await check(await call("/api/account", { headers, requestOrigin: android }), 401);
  await check(await call(media, { method: "HEAD" }), 403);

  const resetLog = harness.getLogs().length;
  await check(
    await call("/api/auth/request-password-reset", {
      body: { email, redirectTo: "/reset-password" },
    }),
    200,
  );
  const reset = await check(await call(await mailLink("重置密码", resetLog)), 302);
  const resetLocation = new URL(reset.headers.get("location"), origin);
  assert.equal(resetLocation.pathname, "/reset-password");
  const resetToken = resetLocation.searchParams.get("token");
  assert.ok(resetToken);
  const newPassword = `Reset-${crypto.randomUUID()}`;
  await check(
    await call("/api/auth/reset-password", { body: { token: resetToken, newPassword } }),
    200,
  );
  await check(
    await call("/api/auth/reset-password", { body: { token: resetToken, newPassword } }),
    400,
  );
  await check(await call("/api/account", { headers: webHeaders }), 401);
  const resetHeaders = { "cf-connecting-ip": clientIp.replace("198.18.", "198.19.") };
  await check(await call("/api/auth/sign-in/email", { body: signIn, headers: resetHeaders }), 401);
  await check(
    await call("/api/auth/sign-in/email", {
      body: { email, password: newPassword },
      headers: resetHeaders,
    }),
    200,
  );
  console.log(
    "Verified D1 registration, email verification, Cookie and Bearer sessions, CORS, password reset, R2 Range and signed URL revocation.",
  );

  const first = {
    cookie: cookie(
      await check(
        await call("/api/auth/sign-in/email", {
          body: { email, password: newPassword },
          headers: { "cf-connecting-ip": "198.17." + clientIp.split(".").slice(2).join(".") },
        }),
        200,
      ),
    ),
  };
  const secondEmail = `integration-${crypto.randomUUID()}@example.test`;
  const secondLog = harness.getLogs().length;
  await check(
    await call("/api/auth/sign-up/email", {
      body: { name, email: secondEmail, password, callbackURL: "/" },
    }),
    200,
  );
  await check(await call(await mailLink("验证邮箱", secondLog)), 302);
  const second = {
    cookie: cookie(
      await check(
        await call("/api/auth/sign-in/email", {
          body: { email: secondEmail, password },
          headers: resetHeaders,
        }),
        200,
      ),
    ),
  };
  async function signedMedia(fileId, headers) {
    const response = await check(
      await call("/api/account", { headers, requestOrigin: android }),
      200,
    );
    const signature = response.headers.get("x-inyue-media-auth");
    assert.ok(signature);
    const url = new URL(`/api/media/${fileId}`, origin);
    url.search = signature;
    return url;
  }

  async function multipart(path, fields, headers = first, method = "POST") {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      form.set(key, value);
    }
    const request = new Request(new URL(path, origin), {
      method,
      headers: { ...headers, origin },
      body: form,
    });
    return harness.fetch(request.url, {
      method,
      headers: request.headers,
      body: await request.arrayBuffer(),
    });
  }

  const fake = new File(["fake"], "fake.mp3", { type: "audio/mpeg" });
  await check(
    await multipart("/api/songs", { title: "Fake", artist: "Integration", audio: fake }),
    415,
  );
  await check(
    await multipart("/api/songs", {
      title: "Oversize",
      artist: "Integration",
      audio,
      cover: new File([new Uint8Array(1024 * 1024 + 1)], "large.png"),
    }),
    413,
  );
  assert.equal(
    (await (await check(await call("/api/account", { headers: first }), 200)).json()).storage
      .usedBytes,
    audio.size + image.size,
  );
  await check(await call(`/api/songs/${song.id}`, { headers: second }), 404);
  await check(
    await multipart(
      `/api/songs/${song.id}`,
      { title: "Changed", artist: "Integration" },
      second,
      "PATCH",
    ),
    404,
  );
  await check(await call(`/api/songs/${song.id}`, { headers: second, method: "DELETE" }), 404);
  const playlist = await (
    await check(await multipart("/api/playlists", { name: "First", cover: image }), 201)
  ).json();
  assert.equal(
    (await (await check(await call("/api/account", { headers: first }), 200)).json()).storage
      .usedBytes,
    audio.size + 2 * image.size,
  );
  const oldPlaylistCover = `/api/media/${playlist.coverId}`;
  const thumbnail = oldPlaylistCover + "?thumbnail=1";
  await check(await call(thumbnail), 403);
  const preview = await check(await call(thumbnail, { headers: first }), 200);
  assert.equal(preview.headers.get("content-type"), "image/webp");
  assert.equal(
    (await preview.arrayBuffer()).byteLength,
    Number(preview.headers.get("content-length")),
  );
  const replacedPlaylist = await (
    await check(
      await multipart(
        `/api/playlists/${playlist.id}`,
        { name: "Renamed", cover: image },
        first,
        "PATCH",
      ),
      200,
    )
  ).json();
  assert.notEqual(replacedPlaylist.coverId, playlist.coverId);
  await check(await call(oldPlaylistCover, { headers: first, method: "HEAD" }), 404);
  const updated = await (
    await check(
      await multipart(
        `/api/songs/${song.id}`,
        { title: song.title, artist: song.artist, cover: image },
        first,
        "PATCH",
      ),
      200,
    )
  ).json();
  assert.notEqual(updated.coverId, song.coverId);
  assert.equal(
    (await (await call("/api/account", { headers: first })).json()).storage.usedBytes,
    audio.size + 2 * image.size,
  );
  const secondPlaylist = await (
    await check(await multipart("/api/playlists", { name: "Second" }), 201)
  ).json();
  const outsiderPlaylist = await (
    await check(await multipart("/api/playlists", { name: "Other account" }, second), 201)
  ).json();
  const membership = (id) => `/api/playlists/${id}/songs/${song.id}`;
  const defaultSongIds = async () =>
    (
      await (
        await check(await call("/api/songs?playlist=default&ids=true", { headers: first }), 200)
      ).json()
    ).ids;
  assert.ok((await defaultSongIds()).includes(song.id));
  const searched = await (
    await check(await call("/api/songs?q=integration&ids=true", { headers: first }), 200)
  ).json();
  assert.deepEqual(searched.ids, [song.id]);
  await check(await call(membership(outsiderPlaylist.id), { headers: second, method: "PUT" }), 404);
  await check(await call(membership(playlist.id), { headers: first, method: "PUT" }), 204);
  await check(await call(membership(playlist.id), { headers: first, method: "PUT" }), 204);
  await check(await call(membership(secondPlaylist.id), { headers: first, method: "PUT" }), 204);
  assert.ok(!(await defaultSongIds()).includes(song.id));
  const songPage = await check(
    await call("/api/songs?summary=true&q=ÉTOILE", { headers: first }),
    200,
  );
  assert.equal(songPage.headers.get("x-inyue-owner"), webAccount.id);
  assert.equal(songPage.headers.get("cache-control"), "private, no-store");
  const listed = (await songPage.json()).items.find((item) => item.id === song.id);
  assert.ok(listed && !("lyrics" in listed));
  assert.deepEqual([...listed.playlistIds].sort(), [playlist.id, secondPlaylist.id].sort());
  await check(await call(membership(playlist.id), { headers: first, method: "DELETE" }), 204);
  assert.ok(!(await defaultSongIds()).includes(song.id));
  await check(
    await call(`/api/playlists/${secondPlaylist.id}`, { headers: first, method: "DELETE" }),
    204,
  );
  assert.ok((await defaultSongIds()).includes(song.id));
  await check(
    await call("/api/artists/favorite", {
      method: "PUT",
      headers: second,
      body: { name: "Integration", favorite: true },
    }),
    404,
  );
  const favorited = await (
    await check(
      await call("/api/artists/favorite", {
        method: "PUT",
        headers: first,
        body: { name: "Integration", favorite: true },
      }),
      200,
    )
  ).json();
  assert.equal(favorited.name, "Integration");
  assert.ok(typeof favorited.favoritedAt === "number" && favorited.favoritedAt > 0);
  const summaryWithFav = await (
    await check(await call("/api/playlists?summary=true", { headers: first }), 200)
  ).json();
  assert.equal(summaryWithFav.artists[0]?.name, "Integration");
  assert.equal(summaryWithFav.artists[0]?.favoritedAt, favorited.favoritedAt);
  const unfavorited = await (
    await check(
      await call("/api/artists/favorite", {
        method: "PUT",
        headers: first,
        body: { name: "Integration", favorite: false },
      }),
      200,
    )
  ).json();
  assert.equal(unfavorited.favoritedAt, null);
  await check(await call(`/api/media/${song.audioId}`, { headers: second, method: "HEAD" }), 404);
  const lookup = await (
    await check(
      await call("/api/songs/lookup?summary=true", { headers: first, body: { ids: [song.id] } }),
      200,
    )
  ).json();
  assert.equal(lookup.items[0].id, song.id);
  assert.ok(!("lyrics" in lookup.items[0]));
  const legacy = await (
    await check(await call("/api/songs?offset=0", { headers: first }), 200)
  ).json();
  assert.match(legacy.items[0].lyrics, /Fixture lyrics/);
  const currentNative = await check(
    await call("/api/auth/sign-in/email", {
      body: { email, password: newPassword },
      headers: { "cf-connecting-ip": "198.16.0.2" },
      requestOrigin: android,
    }),
    200,
  );
  const signed = await signedMedia(song.audioId, {
    authorization: `Bearer ${currentNative.headers.get("set-auth-token")}`,
  });
  await check(await call(signed, { method: "HEAD" }), 200);
  await check(await call(`/api/songs/${song.id}`, { headers: first, method: "DELETE" }), 204);
  await check(await call(signed, { method: "HEAD" }), 404);
  assert.ok(!(await defaultSongIds()).includes(song.id));
  await check(
    await call(`/api/playlists/${playlist.id}`, { headers: first, method: "DELETE" }),
    204,
  );
  assert.equal(
    (await (await check(await call("/api/account", { headers: first }), 200)).json()).storage
      .usedBytes,
    0,
  );
  console.log(
    "Verified song validation, two-account isolation, multi-playlist membership, signed media revocation and quota release.",
  );

  {
    const results = await Promise.all([
      multipart("/api/songs", { title: "Concurrent A", artist: "Integration", audio }),
      multipart("/api/songs", { title: "Concurrent B", artist: "Integration", audio }),
    ]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
    const winner = results.find(({ status }) => status === 201);
    assert.ok(winner);
    const uploaded = await winner.json();
    assert.equal(
      (await (await check(await call("/api/account", { headers: first }), 200)).json()).storage
        .usedBytes,
      audio.size,
    );
    await check(await call(`/api/songs/${uploaded.id}`, { headers: first, method: "DELETE" }), 204);
    console.log("Verified concurrent uploads cannot exceed the configured quota.");
  }

  const owner = (await (await call("/api/account", { headers: second })).json()).id;
  const makeSong = (order) => {
    const id = crypto.randomUUID();
    const audioId = crypto.randomUUID();
    return {
      id,
      statements: [
        db
          .prepare(
            "INSERT INTO library_file (id, owner_id, content_type, bytes, created_at, quota_bytes) VALUES (?, ?, 'audio/mpeg', 1, ?, ?)",
          )
          .bind(audioId, owner, order, audio.size),
        db
          .prepare(
            "INSERT INTO song (id, owner_id, title, artist, audio_id, created_at) VALUES (?, ?, 'Cursor fixture', 'Integration', ?, ?)",
          )
          .bind(id, owner, audioId, order),
      ],
    };
  };
  const rows = Array.from({ length: 51 }, (_, i) => makeSong(i));
  for (const row of rows) {
    await db.batch(row.statements);
  }
  const page = await (
    await check(await call("/api/songs?summary=true", { headers: second }), 200)
  ).json();
  assert.equal(page.items.length, 50);
  assert.ok(page.nextCursor);
  await check(await call(`/api/songs/${rows[50].id}`, { headers: second, method: "DELETE" }), 204);
  for (const order of [51, 52]) {
    await db.batch(makeSong(order).statements);
  }
  const next = await (
    await check(
      await call(`/api/songs?summary=true&cursor=${encodeURIComponent(page.nextCursor)}`, {
        headers: second,
      }),
      200,
    )
  ).json();
  assert.deepEqual(
    next.items.map(({ id }) => id),
    [rows[0].id],
  );
  assert.equal(next.nextCursor, null);
});
