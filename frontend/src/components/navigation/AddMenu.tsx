import type { ReactNode } from 'react'
import { useVisuals } from '../layout/AppShell'
import { Menu, MenuItem } from '../primitives/Menu'

export interface AddMenuProps {
  label: string
  triggerClassName: string
  trigger: ReactNode
  /** For the place where ⌘N puts a note too */
  shortcut?: string[]
  onNote: () => void
  onFolder: () => void
}

/** A plus that asks what to add */
export function AddMenu({ label, triggerClassName, trigger, shortcut, onNote, onFolder }: AddMenuProps) {
  const { Icon } = useVisuals()
  return (
    <Menu label={label} triggerClassName={triggerClassName} align="end" width={shortcut ? 200 : 150} trigger={trigger}>
      {(close) => (
        <>
          <MenuItem
            icon={<Icon name="notes" size={13} />}
            title="New note"
            shortcut={shortcut}
            onSelect={() => {
              close()
              onNote()
            }}
          />
          <MenuItem
            icon={<Icon name="folder" size={13} />}
            title="New folder"
            onSelect={() => {
              close()
              onFolder()
            }}
          />
        </>
      )}
    </Menu>
  )
}
