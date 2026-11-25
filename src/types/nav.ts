import type { ComponentType, SVGProps } from 'react'

export type IconComponent = ComponentType<SVGProps<SVGSVGElement>>

export interface NavItem {
  label: string
  to: string
  icon: IconComponent
  end?: boolean
}

export interface NavGroup {
  label?: string
  items: NavItem[]
}

export interface Crumb {
  label: string
  to?: string
}
