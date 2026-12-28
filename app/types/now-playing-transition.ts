export type NowPlayingTransitionTarget = "none" | "player" | "page";

export type NowPlayingTransitionSlot =
  | "panel"
  | "playerContent"
  | "pageContent"
  | "cover"
  | "title"
  | "artist"
  | "progress"
  | "elapsed"
  | "duration"
  | "prev"
  | "play"
  | "next"
  | "mute"
  | "volume";

export interface NowPlayingTransitionState {
  target: NowPlayingTransitionTarget;
  includeCover: boolean;
}
