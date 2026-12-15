import {
  Briefcase,
  Building2,
  Camera,
  CarFront,
  CookingPot,
  Dumbbell,
  Factory,
  Laptop,
  PawPrint,
  Shapes,
  Shirt,
  Smartphone,
  Sofa,
  Watch,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

import type { CategoryIconName } from '#/lib/catalog'

const ICONS: Record<CategoryIconName, LucideIcon> = {
  car: CarFront,
  building: Building2,
  smartphone: Smartphone,
  laptop: Laptop,
  sofa: Sofa,
  shirt: Shirt,
  camera: Camera,
  dumbbell: Dumbbell,
  briefcase: Briefcase,
  wrench: Wrench,
  factory: Factory,
  watch: Watch,
  paw: PawPrint,
  'cooking-pot': CookingPot,
  shapes: Shapes,
}

export function CategoryIcon({ name, className }: { name: CategoryIconName; className?: string }) {
  const Icon = ICONS[name]
  return <Icon aria-hidden="true" strokeWidth={1.75} className={className} />
}
