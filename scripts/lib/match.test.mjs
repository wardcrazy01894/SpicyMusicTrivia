/**
 * Is this chart entry that store result, that seed row? The table is the
 * spellings that had to be matched by hand on 2026-12-04 — real names, since
 * the spelling is the whole point; nothing else of the songs is here.
 */
import { describe, expect, it } from 'vitest'
import { actKey, sameAct, sameTitle, titleKey } from './match.mjs'

describe('sameAct', () => {
  it.each([
    // spelled another way
    ['P!nk', 'Pink'],
    ['Pink', 'P!nk'],
    ['JAY-Z', 'Jay-Z'],
    ['Jay-Z', 'JAŸ-Z'],
    ['Jay Z', 'JAY-Z'],
    ['Lady A', 'Lady Antebellum'],
    ['Lady Antebellum', 'Lady A'],
    ['HUNTR/X', 'Huntrix'],
    ['Ricky Nelson', 'Rick Nelson'],
    ['Rick Nelson', 'Ricky Nelson'],
    // dotted names
    ['T.I.', 'TI'],
    ['T.I.', 'T. I.'],
    ['R.E.M.', 'REM'],
    ['R.E.M.', 'R. E. M.'],
    ['B.o.B', 'B.o.B.'],
    ['M.I.A.', 'MIA'],
    // a leading "The" is optional
    ['The Quiet Harbors', 'Quiet Harbors'],
    ['Quiet Harbors', 'The Quiet Harbors'],
    // every kind of joint credit leads with its first act
    ['Mara Vell featuring DJ Oatmeal', 'Mara Vell'],
    ['Mara Vell feat. DJ Oatmeal', 'Mara Vell'],
    ['Mara Vell & Odo Brandt', 'Mara Vell'],
    ['Mara Vell and Odo Brandt', 'Mara Vell'],
    ['Mara Vell with Odo Brandt', 'Mara Vell'],
    ['Mara Vell with Odo Brandt', 'Mara Vell & Odo Brandt'],
    ['Mara Vell with Odo Brandt', 'Mara Vell & The Tin Orchard'],
    ['JAY-Z & Kanye West', 'JAŸ-Z'],
    ['P!nk featuring Nate Ruess', 'Pink'],
    // a duet credited to one act in the store — either of them
    ['Mara Vell & Odo Brandt', 'Odo Brandt'],
    ['Mara Vell with Odo Brandt', 'Odo Brandt'],
    // the act with others joined on
    ['Mara Vell', 'Mara Vell & The Tin Orchard'],
    ['Pink', 'P!nk & Nate Ruess'],
    ['Khalid & Normani', 'Khalid'],
  ])('%s is %s', (credit, store) => {
    expect(sameAct(credit, store)).toBe(true)
  })

  it.each([
    // one common first name is not one act
    ['Johnny Rivers', 'Johnny Reid'],
    ['Johnny Rivers', 'Johnny'],
    ['Rick Nelson', 'Rick James'],
    ['Lady A', 'Lady Gaga'],
    // a word inside another name
    ['Yes', "Yesterday's Men"],
    ['Pink', 'Pinkerton'],
    // the first act of one credit is not a namesake's surname
    ['Simon & Garfunkel', 'Paul Simon'],
    ['Hall & Oates', 'Tom T. Hall'],
    // a longer name that begins or ends with the act's is another act
    ['Tin Orchard', 'The Tin Orchard Band'],
    ['Pink', 'Pink Floyd'],
    ['Prince', 'Prince Royce'],
    ['Drake', 'Nick Drake'],
    ['Future', 'Chronic Future'],
    ['Yes', 'Yes Yes Yes'],
    ['Chicago', 'Chicago Symphony Orchestra'],
    ['Ray Charles', 'The Ray Charles Singers'],
    ['Mara Vell', 'The Mara Vell Experience'],
    // one word of a band's name is not the band
    ['Earth, Wind & Fire', 'Fire'],
    ['Mumford & Sons', 'Sons'],
    ['Brooks & Dunn', 'Dunn'],
    ['Katrina and the Waves', 'Waves'],
    ['Crosby, Stills & Nash', 'Nash'],
    // a guest's own record is not the lead's
    ['Mara Vell featuring DJ Oatmeal', 'DJ Oatmeal & Friends'],
    ['T.I.', 'Tia'],
    ['', 'Mara Vell'],
    ['Mara Vell', ''],
  ])('%s is not %s', (credit, store) => {
    expect(sameAct(credit, store)).toBe(false)
  })

  it('never takes a song title for an act: the act Truth Hurts is not Lizzo', () => {
    // "Truth Hurts" is an act (2002) and a Lizzo song (2019): the act is
    // compared with the store's ARTIST, never with a track name.
    expect(sameAct('Truth Hurts featuring Rakim', 'Lizzo')).toBe(false)
    expect(sameAct('Lizzo', 'Truth Hurts')).toBe(false)
    expect(sameAct('Truth Hurts featuring Rakim', 'Truth Hurts')).toBe(true)
  })
})

describe('actKey', () => {
  it.each([
    ['P!nk', 'pink'],
    ['The Quiet Harbors', 'quiet harbors'],
    ['JAŸ-Z', 'jay z'],
    ['R. E. M.', 'rem'],
    ['Mara Vell featuring DJ Oatmeal', 'mara vell'],
    // A joint credit stays whole: it is one row's act.
    ['Tin Orchard & The Mara Vells', 'tin orchard and mara vells'],
    ['!!!', '!!!'],
  ])('%s → %s', (name, key) => {
    expect(actKey(name)).toBe(key)
  })
})

describe('sameTitle', () => {
  it.each([
    // parentheticals are optional on either side
    ["(I Can't Help) Falling in Love With You", "Can't Help Falling in Love"],
    ["Can't Help Falling in Love", "(I Can't Help) Falling in Love With You"],
    ['Paper Lanterns (Light the Way)', 'Paper Lanterns'],
    ['Paper Lanterns', 'Paper Lanterns (Light the Way)'],
    ['(Light the Way) Paper Lanterns', 'Light the Way Paper Lanterns'],
    // edition noise, as ever
    ['Paper Lanterns', 'Paper Lanterns (Remastered 2011)'],
    ['Paper Lanterns', 'Paper Lanterns (feat. DJ Oatmeal)'],
    // parts
    ['Paper Lanterns Part II', 'Paper Lanterns, Pt. 2'],
    ['Paper Lanterns (Part II)', 'Paper Lanterns Pt. II'],
    ['Paper Lanterns, Pt. 2', 'Paper Lanterns (Part Two)'],
    // censored words
    ['F**k You', 'Fuck You'],
    ['Fuck You', 'F*** You'],
    ['Ni**as in Paris', 'Niggas in Paris'],
    ['Ni**as in Paris', 'N****s in Paris'],
    // spacing
    ['Everytime', 'Every Time'],
    ['Polkadot Lanterns', 'Polka Dot Lanterns'],
    ['The Loco-Motion', 'The Locomotion'],
    // numerals
    ['1, 2 Step', 'One, Two Step'],
    ['Seven Lanterns', '7 Lanterns'],
    // a double side matches either side, or a medley of the two
    ['Left Shoe/Right Shoe', 'Left Shoe'],
    ['Left Shoe / Right Shoe', 'Right Shoe'],
    ['Right Shoe', 'Left Shoe / Right Shoe'],
    ['Left Shoe/Right Shoe', 'Medley: Left Shoe / Right Shoe'],
    ['Left Shoe', 'Medley: Left Shoe / Right Shoe'],
    // punctuation and case, as ever
    ["Don't Stop", 'DONT STOP'],
    ['÷', '÷'],
  ])('%s is %s', (a, b) => {
    expect(sameTitle(a, b)).toBe(true)
  })

  it.each([
    ['Paper Lanterns', 'Glass Rivers'],
    ['Paper Lanterns', 'Paper'],
    ['Paper Lanterns Part II', 'Paper Lanterns Part III'],
    ['Paper Lanterns', 'Paper Lanterns Part II'],
    ['F**k You', 'Fork You Too'],
    ['F**k You', 'Thank You'],
    ['Seven Lanterns', '8 Lanterns'],
    ['Left Shoe/Right Shoe', 'Wrong Shoe'],
    // a short run of words inside a longer parenthesised title is not it
    ['(I Am the One Who Is) Falling in Love With You', 'In Love'],
    ['(I Am) Falling', 'I Am'],
    // without a parenthetical nothing is optional
    ['Falling in Love With You Again Tonight', 'Falling in Love With You'],
    ['', 'Paper Lanterns'],
    ['÷', '×'],
    // a run that lies wholly inside the parenthetical is another song
    ['Let It Be (Let It Be Me Now)', 'Let It Be Me'],
    ['Hold On (Hold On To Me Now Please)', 'Hold On To Me Now'],
  ])('%s is not %s', (a, b) => {
    expect(sameTitle(a, b)).toBe(false)
  })
})

describe('titleKey', () => {
  it.each([
    ['Paper Lanterns, Pt. II', 'paper lanterns part 2'],
    ['One, Two Step', '1 2 step'],
    ["Don't Stop", 'dont stop'],
    ['F**k You', 'f**k you'],
    ['÷', '÷'],
  ])('%s → %s', (title, key) => {
    expect(titleKey(title)).toBe(key)
  })
})
