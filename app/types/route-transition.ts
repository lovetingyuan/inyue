export type RouteTransitionType =
  | "route-forward"
  | "route-back"
  | "route-fade"
  | "now-playing-open"
  | "now-playing-close";

export type RouteTransitionScope = "scoped" | "root" | "now-playing";

export interface RouteTransitionPlan {
  type: RouteTransitionType;
  scope: RouteTransitionScope;
}
