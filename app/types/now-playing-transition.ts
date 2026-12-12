export type NowPlayingTransitionTarget = "none" | "player" | "dialog";

export type NowPlayingTransitionSlot =
  | "panel"
  | "playerContent"
  | "dialogContent"
  | "cover"
  | "title"
  | "artist"
  | "progress"
  | "elapsed"
  | "duration"
  | "prev"
  | "play"
  | "next";

export interface NowPlayingTransitionState {
  target: NowPlayingTransitionTarget;
  includeCover: boolean;
}
