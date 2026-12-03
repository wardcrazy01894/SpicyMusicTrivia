/**
 * What this browser's audio can do — asked of the browser itself, never read
 * off the user agent.
 */

/**
 * Can a page set the playback volume? Safari on iPhone and iPad ignores
 * `audio.volume` — it always reads 1, and only the hardware buttons change
 * what is heard — so a volume slider there would do nothing. Found out by
 * setting a volume on a throwaway element and reading it back.
 */
export function canSetVolume(
  make: () => { volume: number } = () => new Audio(),
): boolean {
  try {
    const audio = make()
    audio.volume = 0.5
    return audio.volume === 0.5
  } catch {
    // No audio element at all, or one that refuses: nothing to slide.
    return false
  }
}
