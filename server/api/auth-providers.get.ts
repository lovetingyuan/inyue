import { useRuntimeConfig } from "nitropack/runtime";
import { defineEventHandler } from "h3";
import type { AuthProviders } from "~~/shared/types/auth-providers";
import { getGoogleCredentials } from "../utils/google-auth";

export default defineEventHandler((event): AuthProviders => ({
  googleClientId: getGoogleCredentials(useRuntimeConfig(event))?.clientId ?? null,
}));
