import { describe, expect, it } from 'vitest'
import {
  isClean,
  isGoodLine,
  isLyricAnswer,
  lyricLines,
  pickFinish,
  pickOpening,
} from './lyrics'
import { FAKE_LYRICS } from '../test/fixture'

describe('lyricLines', () => {
  it('drops blanks, section markers and bare asides', () => {
    const lines = lyricLines(FAKE_LYRICS)
    expect(lines).not.toContain('[Chorus]')
    expect(lines).not.toContain('(x2)')
    expect(lines).not.toContain('')
    expect(lines[0]).toBe('Walking down to the river in the morning light')
  })
})

describe('isGoodLine', () => {
  it('wants a few real words', () => {
    expect(isGoodLine('Oh oh oh oh')).toBe(false)
    expect(isGoodLine('La la la la la')).toBe(false)
    expect(isGoodLine('Too short')).toBe(false)
    expect(isGoodLine('Seven little sparrows sitting on the wire')).toBe(true)
    expect(isGoodLine('word '.repeat(40))).toBe(false)
  })
  it('lets profanity through: the site is for adults', () => {
    for (const line of [
      'I walked the whole goddamn way to town',
      'This shit is bananas all the fucking time',
      'Kiss my ass and call me a bitch tonight',
      'We built a dam across the river',
    ]) {
      expect(isClean(line), line).toBe(true)
      expect(isGoodLine(line), line).toBe(true)
    }
  })
  it('still keeps slurs out of the game, whole words only', () => {
    expect(isClean('Some line that throws a faggot in')).toBe(false)
    // The spellings lyrics actually use.
    for (const w of ['niggaz', 'niggah', 'nigguh', 'tranny', 'gook', 'coon'])
      expect(isClean(`Rolling through the city with my ${w} tonight`), w).toBe(
        false,
      )
    expect(isClean('A raccoon in the cocoon by the lagoon')).toBe(true)
    expect(isGoodLine('Some line that throws a faggot in')).toBe(false)
    expect(isClean('He ran the spice rack like a chinked armor joke')).toBe(
      true,
    )
    expect(isClean('Pass the class and grab a glass')).toBe(true)
  })
  it('asks for a swear word like any other ending', () => {
    const lyrics = [
      'Driving all night with the radio loud',
      'Nobody told me this town was full of shit',
      'Counting the streetlights one by one',
      'Nobody told me this town was full of shit',
      'Morning comes over the water tower',
      'Nobody told me this town was full of shit',
      'Tell my mother I am doing fine',
      'Sleeping in the car beside the river',
      'Carry the lantern down to the shore',
      'Wake me when the summer rolls around',
    ].join('\n')
    const q = pickFinish(lyrics, 'Water Tower')
    expect(q?.shown).toBe('Nobody told me this town was full of')
    expect(q?.answer).toBe('shit')
  })
})

describe('pickOpening', () => {
  it('returns the first four good lines, skipping noise', () => {
    expect(pickOpening(FAKE_LYRICS, 'The Ambers')).toEqual([
      'Walking down to the river in the morning light',
      'Carrying my lantern through the silver trees',
      'Nobody told me the water runs so cold',
      'I kept on walking with my pockets full of stone',
    ])
  })
  it('refuses lines that name the artist, and songs that are too short', () => {
    expect(pickOpening(FAKE_LYRICS, 'Silver Trees')).toBeNull()
    expect(pickOpening('One good line is all there is here\n', 'x')).toBeNull()
  })
})

describe('pickFinish', () => {
  it('blanks the end of the most repeated line and offers other endings', () => {
    const f = pickFinish(FAKE_LYRICS, 'Lantern Song')!
    expect(f.shown).toBe('Meet me where the copper mountains')
    expect(f.answer).toBe('glow')
    expect(f.decoys).toHaveLength(3)
    expect(f.decoys).not.toContain('glow')
    expect(new Set(f.decoys).size).toBe(3)
    // The line before it in the song is the context.
    expect(f.context).toBe('I kept on walking with my pockets full of stone')
  })
  it('never blanks words the song title would give away', () => {
    const f = pickFinish(FAKE_LYRICS, 'Glow')!
    expect(f.answer).not.toBe('glow')
  })
  it('blanks two words when the last one is tiny', () => {
    const song = [
      'Tell me where the river wants to go',
      'Tell me where the river wants to go',
      'Carry all the lanterns to the valley floor',
      'Seven little sparrows sitting on the wire',
      'Nobody told me the water runs so cold',
    ].join('\n')
    const f = pickFinish(song, 'Untitled')!
    expect(f.shown).toBe('Tell me where the river wants')
    expect(f.answer).toBe('to go')
    expect(f.decoys.every((d) => d.split(' ').length === 2)).toBe(true)
  })
  it('is null without enough material', () => {
    expect(pickFinish('La la la\nOh oh oh\n', 'x')).toBeNull()
    expect(pickFinish('Just one single line of words here\n', 'x')).toBeNull()
  })
  it('is deterministic', () => {
    expect(pickFinish(FAKE_LYRICS, 'A')).toEqual(pickFinish(FAKE_LYRICS, 'A'))
  })
})

describe('isLyricAnswer', () => {
  it('accepts the words, a longer tail, and one typo in a long answer', () => {
    expect(isLyricAnswer('Glow!', 'glow')).toBe(true)
    expect(isLyricAnswer('mountains glow', 'glow')).toBe(true)
    expect(isLyricAnswer('mountians', 'mountains')).toBe(false)
    expect(isLyricAnswer('mountaims', 'mountains')).toBe(true)
    expect(isLyricAnswer('glov', 'glow')).toBe(false)
    expect(isLyricAnswer('', 'glow')).toBe(false)
    expect(isLyricAnswer('afterglow', 'glow')).toBe(false)
  })
})

describe('pickFinish decoys', () => {
  it('never offers an ending the typed-answer slack would accept', () => {
    const song = [
      'We kept on dancing through the night',
      'We kept on dancing through the night',
      'Somebody turned on every single light',
      'Seven little sparrows sitting on the wire',
      'Nobody told me the water runs so cold',
      'Carry all the lanterns to the valley floor',
    ].join('\n')
    const f = pickFinish(song, 'Untitled')!
    expect(f.answer).toBe('night')
    expect(f.decoys).not.toContain('light')
    expect(f.decoys).toHaveLength(3)
  })
  it('never blanks any word of the title', () => {
    expect(pickFinish(FAKE_LYRICS, 'Glow Fever')!.answer).not.toBe('glow')
  })
})
