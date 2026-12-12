import {
  createError,
  defineEventHandler,
  getRequestHeader,
  sendNoContent,
  sendStream,
  setResponseHeader,
  setResponseHeaders,
  setResponseStatus,
} from "h3";
import { getLatestGitHubRelease } from "../../utils/github-release";

const upstreamHeaderTimeoutMs = 15_000;
const maxApkBytes = 256 * 1024 * 1024;
const apkContentType = "application/vnd.android.package-archive";

function sanitizeApkFileName(rawName: string | null, tag: string): string {
  const safeTag = tag.trim().replace(/[^A-Za-z0-9._-]/g, "_") || "latest";
  const fallback = `inyue-${safeTag}.apk`;
  if (!rawName) {
    return fallback;
  }
  const cleaned = rawName.trim().replace(/[^A-Za-z0-9._-]/g, "_");
  return cleaned.length > 4 && cleaned.toLowerCase().endsWith(".apk") ? cleaned : fallback;
}

function parseContentLength(raw: string | null): number | null {
  if (!raw) {
    return null;
  }
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export default defineEventHandler(async (event) => {
  if (!["GET", "HEAD"].includes(event.method)) {
    throw createError({ statusCode: 405, statusMessage: "Method Not Allowed" });
  }

  const release = await getLatestGitHubRelease();
  if (!release?.apkUrl) {
    throw createError({ statusCode: 404, statusMessage: "APK_NOT_FOUND" });
  }

  const range = getRequestHeader(event, "range")?.trim();
  const requestHeaders: Record<string, string> = {
    "user-agent": "inYue-App",
    accept: `${apkContentType},application/octet-stream,*/*`,
    "accept-encoding": "identity",
  };
  if (range) {
    requestHeaders.range = range;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), upstreamHeaderTimeoutMs);
  let upstream: Response;
  try {
    upstream = await fetch(release.apkUrl, {
      method: event.method === "HEAD" ? "HEAD" : "GET",
      headers: requestHeaders,
      redirect: "follow",
      signal: controller.signal,
    });
  } catch {
    throw createError({ statusCode: 502, statusMessage: "APK_UPSTREAM_UNAVAILABLE" });
  } finally {
    clearTimeout(timer);
  }

  if (upstream.status === 416 && range) {
    await upstream.body?.cancel();
    const contentRange = upstream.headers.get("content-range");
    if (contentRange) {
      setResponseHeader(event, "content-range", contentRange);
    }
    return sendNoContent(event, 416);
  }

  if (upstream.status === 404 || upstream.status === 410) {
    await upstream.body?.cancel();
    throw createError({ statusCode: 404, statusMessage: "APK_NOT_FOUND" });
  }

  const okStatus = upstream.status === 200 || (Boolean(range) && upstream.status === 206);
  if (!okStatus) {
    await upstream.body?.cancel();
    throw createError({ statusCode: 502, statusMessage: "APK_UPSTREAM_ERROR" });
  }

  const upstreamType = upstream.headers.get("content-type")?.toLowerCase() ?? "";
  if (upstreamType.startsWith("text/html")) {
    await upstream.body?.cancel();
    throw createError({ statusCode: 502, statusMessage: "APK_UPSTREAM_INVALID" });
  }

  const contentLength = parseContentLength(upstream.headers.get("content-length"));
  if (contentLength !== null && contentLength > maxApkBytes) {
    await upstream.body?.cancel();
    throw createError({ statusCode: 502, statusMessage: "APK_SIZE_LIMIT" });
  }

  const fileName = sanitizeApkFileName(release.apkName, release.tag);
  const responseHeaders: Record<string, string | number> = {
    "content-type": apkContentType,
    "content-disposition": `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
  };

  const acceptRanges = upstream.headers.get("accept-ranges");
  if (acceptRanges) {
    responseHeaders["accept-ranges"] = acceptRanges;
  }
  const contentRange = upstream.headers.get("content-range");
  if (upstream.status === 206 && contentRange) {
    responseHeaders["content-range"] = contentRange;
  }
  const etag = upstream.headers.get("etag");
  if (etag) {
    responseHeaders.etag = etag;
  }
  const lastModified = upstream.headers.get("last-modified");
  if (lastModified) {
    responseHeaders["last-modified"] = lastModified;
  }
  if (contentLength !== null) {
    responseHeaders["content-length"] = contentLength;
    if (event.method === "HEAD") {
      responseHeaders["x-music-content-length"] = contentLength;
    }
  }

  if (event.method === "HEAD") {
    await upstream.body?.cancel();
    setResponseHeaders(event, responseHeaders);
    return sendNoContent(event, upstream.status);
  }

  if (!upstream.body) {
    throw createError({ statusCode: 502, statusMessage: "APK_UPSTREAM_EMPTY" });
  }

  setResponseStatus(event, upstream.status);
  setResponseHeaders(event, responseHeaders);
  return sendStream(event, upstream.body);
});
