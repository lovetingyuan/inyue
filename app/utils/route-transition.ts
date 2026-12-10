import { START_LOCATION, type RouteLocationNormalizedLoaded } from "vue-router";
import type { RouteTransitionPlan } from "~/types/route-transition";

const accountRouteDepth: Record<string, number> = {
  "/login": 0,
  "/register": 1,
  "/forgot-password": 1,
  "/reset-password": 2,
};

const libraryRouteDepth: Record<string, number> = {
  "/": 0,
  "/songs/new": 1,
  "/settings": 1,
};

function normalizeRoutePath(path: string) {
  if (path.length > 1 && path.endsWith("/")) {
    return path.slice(0, -1);
  }
  return path;
}

function resolveRouteDomain(route: RouteLocationNormalizedLoaded, normalizedPath: string) {
  if (route.meta.layout === "account" || normalizedPath in accountRouteDepth) {
    return "account" as const;
  }
  return "library" as const;
}

export function resolveRouteTransitionPlan(
  to: RouteLocationNormalizedLoaded,
  from: RouteLocationNormalizedLoaded,
): RouteTransitionPlan | undefined {
  if (to === from || from === START_LOCATION || to.matched.length === 0) {
    return undefined;
  }

  const toPath = normalizeRoutePath(to.path);
  const fromPath = normalizeRoutePath(from.path);
  if (toPath === fromPath) {
    return undefined;
  }

  const toDomain = resolveRouteDomain(to, toPath);
  const fromDomain = resolveRouteDomain(from, fromPath);
  if (toDomain !== fromDomain) {
    return { type: "route-fade", scope: "root" };
  }

  const depths = toDomain === "account" ? accountRouteDepth : libraryRouteDepth;
  const toDepth = depths[toPath] ?? 1;
  const fromDepth = depths[fromPath] ?? 1;

  if (toDepth > fromDepth) {
    return { type: "route-forward", scope: "scoped" };
  }
  if (toDepth < fromDepth) {
    return { type: "route-back", scope: "scoped" };
  }
  return { type: "route-fade", scope: "scoped" };
}

export function canStartRouteTransition() {
  return (
    typeof document !== "undefined" &&
    typeof document.startViewTransition === "function" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    !document.documentElement.hasAttribute("data-vt-now-playing")
  );
}

export function supportsViewTransitionTypes() {
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("selector(:active-view-transition-type(route-forward))")
  );
}
