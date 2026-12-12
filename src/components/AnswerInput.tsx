import { useMemo, useRef, useState } from 'react'
import { searchNames } from '../lib/search'
import { matchKey } from '../lib/text'
import { typedEgg } from '../lib/eggs'

interface Props {
  /** The autocomplete list, or null for a free-text answer (lyrics). */
  names: readonly string[] | null
  /** Entries already guessed wrong — left out of the suggestions. */
  exclude: string[]
  placeholder: string
  /** Accessible name of the box ("Album", "Artist", …). */
  label: string
  /** The answer is a year: digits only, and four of them make a guess. */
  year?: boolean
  disabled?: boolean
  onGuess: (entered: string) => void
}

/**
 * The typed answer. With a list: autocomplete, where picking a suggestion
 * only FILLS the box and the guess is sent by the Guess button (or Enter on a
 * filled box), so a stray tap in the list can't cost a hint stage. Without a
 * list: whatever was typed is the guess.
 */
export function AnswerInput(props: Props) {
  const { names, exclude, placeholder, label, year, disabled, onGuess } = props
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const matches = useMemo(() => {
    if (!names || picked) return []
    const out = new Set(exclude.map(matchKey))
    return searchNames(
      names.filter((n) => !out.has(matchKey(n))),
      text,
    )
  }, [names, exclude, text, picked])

  const pick = (name: string) => {
    setPicked(name)
    setText(name)
    inputRef.current?.focus()
  }
  const ready = names
    ? picked !== null
    : year
      ? /^\d{4}$/.test(text)
      : text.trim() !== ''
  const submit = () => {
    if (!ready) return
    onGuess(names ? picked! : text.trim())
    setPicked(null)
    setText('')
    setActive(0)
  }

  return (
    <div className="answer-input">
      <div className="answer-input-row">
        <input
          ref={inputRef}
          type="text"
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={label}
          // A combobox only when there is a list to choose from.
          {...(names
            ? {
                role: 'combobox',
                'aria-expanded': matches.length > 0,
                'aria-controls': 'answer-options',
                'aria-autocomplete': 'list' as const,
                'aria-activedescendant': matches[active]
                  ? `answer-option-${active}`
                  : undefined,
              }
            : {})}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          {...(year ? { inputMode: 'numeric' as const, maxLength: 4 } : {})}
          onChange={(e) => {
            setText(year ? e.target.value.replace(/\D/g, '') : e.target.value)
            setPicked(null)
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.max(0, Math.min(a + 1, matches.length - 1)))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(a - 1, 0))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              if (ready) submit()
              else if (matches[active]) pick(matches[active])
            }
          }}
        />
        <button
          type="button"
          className="primary"
          disabled={disabled || !ready}
          onClick={submit}
        >
          Guess
        </button>
      </div>
      {matches.length > 0 && (
        <ul id="answer-options" role="listbox" className="answer-options">
          {matches.map((name, i) => (
            <li
              key={name}
              id={`answer-option-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              // mousedown, not click: fires before the input loses focus.
              onMouseDown={(e) => {
                e.preventDefault()
                pick(name)
              }}
            >
              {name}
            </li>
          ))}
        </ul>
      )}
      {names && text.trim() !== '' && !picked && matches.length === 0 && (
        <div className="answer-none">
          {typedEgg(text) ?? `Nothing matches “${text.trim()}”.`}
        </div>
      )}
    </div>
  )
}
