import {
  getQuery,
  getRequestHeader,
  removeResponseHeader,
  sendNoContent,
  sendStream,
  setResponseHeader,
  setResponseHeaders,
  setResponseStatus,
} from "h3";
import type { CoverImagesBinding } from "../../_cloudflare/env";
import type { H3Event } from "h3";
import { mediaRange } from "./media-range";
import type { MediaBucket } from "../types/integration-media";

function isImagesBinding(binding: unknown): binding is CoverImagesBinding {
  return (
    typeof binding === "object" &&
    binding !== null &&
    "input" in binding &&
    typeof binding.input === "function"
  );
}

export async function serveMedia(
  event: H3Event,
  bucket: MediaBucket,
  key: string,
  contentType: string,
  knownSize?: number,
) {
  const header = getRequestHeader(event, "range");
  const images = event.context.cloudflare?.env.IMAGES;
  if (
    contentType.startsWith("image/") &&
    getQuery(event).thumbnail === "1" &&
    isImagesBinding(images)
  ) {
    const source = await bucket.get(key, {});
    if (!source) {
      return sendNoContent(event, 404);
    }
    try {
      const result = await images
        .input(source.body)
        .transform({ width: 160, height: 160, fit: "cover" })
        .output({ format: "image/webp", quality: 80 });
      const thumbnail = await result.response().arrayBuffer();
      setResponseHeaders(event, {
        "content-type": result.contentType(),
        "content-length": thumbnail.byteLength,
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
      });
      if (event.method === "HEAD") {
        setResponseHeader(event, "x-music-content-length", thumbnail.byteLength);
        return sendNoContent(event, 200);
      }
      return new Uint8Array(thumbnail);
    } catch (error) {
      console.warn("Cover thumbnail unavailable, serving original", error);
    }
  }
  if (event.method !== "HEAD" && !header && knownSize === undefined) {
    const body = await bucket.get(key, {});
    if (!body) {
      return sendNoContent(event, 404);
    }
    setResponseHeaders(event, {
      "content-type": contentType,
      "accept-ranges": "bytes",
      "x-content-type-options": "nosniff",
      "content-length": body.size,
    });
    return sendStream(event, body.body);
  }
  let size: number;
  if (event.method !== "HEAD" && knownSize !== undefined) {
    size = knownSize;
  } else {
    const object = await bucket.head(key);
    if (!object) {
      return sendNoContent(event, 404);
    }
    size = object.size;
  }
  setResponseHeaders(event, {
    "content-type": contentType,
    "accept-ranges": "bytes",
    "x-content-type-options": "nosniff",
  });
  const range = header ? mediaRange(header, size) : undefined;
  if (range === null) {
    setResponseHeader(event, "content-range", `bytes */${size}`);
    return sendNoContent(event, 416);
  }
  setResponseHeader(event, "content-length", range?.length ?? size);
  if (range) {
    setResponseStatus(event, 206);
    setResponseHeader(
      event,
      "content-range",
      `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`,
    );
  }
  if (event.method === "HEAD") {
    setResponseHeader(event, "x-music-content-length", range?.length ?? size);
    return sendNoContent(event, range ? 206 : 200);
  }
  const body = await bucket.get(key, { range });
  if (!body) {
    removeResponseHeader(event, "content-length");
    removeResponseHeader(event, "content-type");
    removeResponseHeader(event, "content-range");
    return sendNoContent(event, 404);
  }
  return sendStream(event, body.body);
}
