import type { WorkspaceIdentityProps } from '../../design/types'
import { colorOf, iconOf } from '../../domain/looks'
import { Icon } from '../Brand/Icon'

export function WorkspaceIdentity({
  name,
  spaceId,
  collapsed,
  subtitle,
  active,
  pattern = 'orbit',
  look = {},
  inTree,
  actions,
  onSelect,
  className = '',
}: WorkspaceIdentityProps) {
  const icon = iconOf(look)
  return (
    <div
      className={`rn-space-banner ${active ? 'is-active' : ''} rn-space-banner--${pattern} ${className}`.trim()}
      data-visual-slot="workspace-identity"
      data-space={spaceId}
      data-color={colorOf(look) ?? undefined}
      data-collapsed={collapsed || undefined}
      data-active={active || undefined}
    >
      <button
        type="button"
        className="rn-space-banner__main"
        onClick={onSelect}
        aria-label={name}
        aria-pressed={active}
        data-tree-focus={inTree || undefined}
      >
        <span className={`rn-space-banner__orb ${icon ? 'has-icon' : ''}`.trim()} aria-hidden="true">
          {icon && <Icon name={icon} size={15} />}
        </span>
        <span className="rn-space-banner__text">
          <span className="rn-space-banner__name">{name}</span>
          {subtitle && <span className="rn-space-banner__sub">{subtitle}</span>}
        </span>
      </button>
      {actions && <div className="rn-space-banner__actions">{actions}</div>}
    </div>
  )
}
