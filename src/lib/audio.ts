/**
 * What this browser's audio can do.
 */

/** The two `navigator` fields that tell an iPhone or iPad apart. */
export interface Platform {
  platform: string
  maxTouchPoints: number
}

/**
 * iPhone, iPad or iPod: every browser there is Safari underneath. iPadOS
 * asks for the desktop site and calls itself a Mac, but a Mac has no touch
 * screen. Read from `navigator.platform`, not the user agent string.
 */
function isAppleMobile(nav: Partial<Platform> | undefined): boolean {
  const platform = nav?.platform ?? ''
  return (
    /^iP(hone|ad|od)/.test(platform) ||
    (platform === 'MacIntel' && (nav?.maxTouchPoints ?? 0) > 1)
  )
}

/**
 * Can a page set the playback volume? Safari on iPhone and iPad ignores
 * `audio.volume`: only the hardware buttons change what is heard, so a
 * volume slider there would do nothing. Older iOS always reads the volume
 * back as 1, which setting it on a throwaway element reveals. Newer iOS
 * keeps the number but still ignores it (issue #29), so the platform is
 * checked as well.
 */
export function canSetVolume(
  make: () => { volume: number } = () => new Audio(),
  nav?: Partial<Platform>,
): boolean {
  try {
    // Read here, inside the try: somewhere without `navigator` is no iPhone.
    const where =
      nav ?? (typeof navigator === 'undefined' ? undefined : navigator)
    if (isAppleMobile(where)) return false
    const audio = make()
    audio.volume = 0.5
    return audio.volume === 0.5
  } catch {
    // No audio element at all, or one that refuses: nothing to slide.
    return false
  }
}
