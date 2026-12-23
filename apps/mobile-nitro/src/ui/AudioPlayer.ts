import { AudioPlayer, type AudioPlayerStatus } from "app-genticuikit";

export type { AudioPlayerStatus };

export function createAudioPlayer(): AudioPlayer {
  return new AudioPlayer();
}
