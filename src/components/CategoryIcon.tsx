import {
  Armchair,
  Baby,
  BedDouble,
  Bike,
  BookOpen,
  Briefcase,
  Building2,
  Bus,
  Camera,
  CarFront,
  Caravan,
  Cog,
  CookingPot,
  Cpu,
  Disc,
  DoorOpen,
  Drill,
  Dumbbell,
  Factory,
  Flower2,
  Footprints,
  Gem,
  Hammer,
  HardDrive,
  House,
  Lamp,
  LandPlot,
  Laptop,
  MemoryStick,
  Music,
  PawPrint,
  Refrigerator,
  Shapes,
  Shirt,
  Smartphone,
  Sofa,
  SquareParking,
  Store,
  Tablet,
  Tractor,
  Trees,
  Truck,
  Tv,
  UtensilsCrossed,
  WashingMachine,
  Watch,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

import { TONE_CLASS, type CategoryIconName, type CategoryTone } from '#/lib/catalog'
import { cn } from '#/lib/cn'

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
  bike: Bike,
  truck: Truck,
  bus: Bus,
  tractor: Tractor,
  trailer: Caravan,
  cog: Cog,
  tyre: Disc,
  house: House,
  land: LandPlot,
  parking: SquareParking,
  door: DoorOpen,
  bed: BedDouble,
  store: Store,
  tablet: Tablet,
  cpu: Cpu,
  'hard-drive': HardDrive,
  memory: MemoryStick,
  tv: Tv,
  'washing-machine': WashingMachine,
  refrigerator: Refrigerator,
  armchair: Armchair,
  lamp: Lamp,
  trees: Trees,
  flower: Flower2,
  footprints: Footprints,
  gem: Gem,
  hammer: Hammer,
  drill: Drill,
  utensils: UtensilsCrossed,
  baby: Baby,
  book: BookOpen,
  music: Music,
}

export function CategoryIcon({ name, className }: { name: CategoryIconName; className?: string }) {
  const Icon = ICONS[name]
  return <Icon aria-hidden="true" strokeWidth={1.75} className={className} />
}

/** Compact tone-tinted tile for category icons in lists, triggers and chips. */
export function CategoryIconTile({
  icon,
  tone,
  className,
}: {
  icon: CategoryIconName
  tone: CategoryTone
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'border-ink/10 grid size-8 shrink-0 place-items-center rounded-xl border',
        TONE_CLASS[tone].soft,
        className,
      )}
    >
      <CategoryIcon name={icon} className="text-ink/80 size-4" />
    </span>
  )
}
