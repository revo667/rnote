import type { VisualComponents } from './types'
import { BrandMark } from '../components/Brand/BrandMark'
import { Wordmark } from '../components/Brand/Wordmark'
import { Icon } from '../components/Brand/Icon'
import { WorkspaceIdentity } from '../components/WorkspaceIdentity/WorkspaceIdentity'
import { Artwork } from '../components/Artwork/Artwork'
import { AgentIndicator } from '../components/Artwork/AgentIndicator'

export const visuals = {
  BrandMark,
  Wordmark,
  Icon,
  WorkspaceIdentity,
  Artwork,
  AgentIndicator,
} satisfies VisualComponents
