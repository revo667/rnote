import { useEffect, useState, type InputHTMLAttributes } from 'react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string | null
  onCommit: (date: string | null) => void
}

/** Typing the year 2027 passes through 0002, 0020 and 0202. Those stay in the field and never reach the stage. */
export function DateInput({ value, onCommit, ...input }: Props) {
  const [draft, setDraft] = useState(value ?? '')
  useEffect(() => setDraft(value ?? ''), [value])
  return (
    <input
      {...input}
      type="date"
      value={draft}
      onChange={(e) => {
        const date = e.target.value
        setDraft(date)
        if (!date || date >= '1900') onCommit(date || null)
      }}
      onBlur={() => setDraft(value ?? '')}
    />
  )
}
