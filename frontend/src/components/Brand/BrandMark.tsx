import type { BrandMarkProps } from '../../design/types'
import mark from '../../assets/brand/rnote.svg'
export function BrandMark({ size = 24, className }: BrandMarkProps) {
  return <img src={mark} width={size} height={size} alt="" className={className} />
}
