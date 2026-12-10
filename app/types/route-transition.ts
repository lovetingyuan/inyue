export type RouteTransitionType = "route-forward" | "route-back" | "route-fade";

export type RouteTransitionScope = "scoped" | "root";

export interface RouteTransitionPlan {
  type: RouteTransitionType;
  scope: RouteTransitionScope;
}
