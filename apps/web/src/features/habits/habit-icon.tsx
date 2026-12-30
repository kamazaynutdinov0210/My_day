import type { Habit } from "@my-day/types";
import { cn } from "@my-day/ui";
import {
  BookOpen,
  Brain,
  Check,
  Circle,
  Diamond,
  Dumbbell,
  Flower2,
  Footprints,
  GlassWater,
  GraduationCap,
  Heart,
  Moon,
  Mountain,
  PhoneOff,
  Star,
  Sun,
  type LucideIcon,
} from "lucide-react";

/** The icons on offer, by the value that is stored. The first eight are the symbols the app used to offer. */
const ICONS: Record<string, LucideIcon> = {
  star: Star,
  "✓": Check,
  "♥": Heart,
  "☀": Sun,
  "◆": Diamond,
  "●": Circle,
  "▲": Mountain,
  "✿": Flower2,
  moon: Moon,
  book: BookOpen,
  dumbbell: Dumbbell,
  run: Footprints,
  water: GlassWater,
  brain: Brain,
  learn: GraduationCap,
  phone: PhoneOff,
};
export const ICON_CHOICES = Object.keys(ICONS);

/** Anything else is shown as it was typed (one's own symbol); of a longer word only the first letter fits. */
const asText = (icon: string) => (/^\p{L}{2,}$/u.test(icon) ? icon[0]!.toUpperCase() : icon || "•");

/** What the colour is mixed into: more blue than red would turn green or grey in the cream of the cards (see --cool). */
const baseOf = (color: string) => (parseInt(color.slice(5, 7), 16) > parseInt(color.slice(1, 3), 16) ? "--cool" : "--card");

/** The symbol of a habit on a tile in its own colour. */
export function HabitIcon({ habit, className }: { habit: Pick<Habit, "icon" | "color">; className?: string }) {
  const icon = habit.icon.trim();
  return (
    <span
      aria-hidden
      className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-[11px] text-sm", className)}
      style={{ backgroundColor: `color-mix(in srgb, ${habit.color} 24%, rgb(var(${baseOf(habit.color)})))` }}
    >
      <HabitSymbol icon={icon} />
    </span>
  );
}

export function HabitSymbol({ icon }: { icon: string }) {
  const Icon = ICONS[icon.toLowerCase()];
  return Icon ? <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden /> : asText(icon);
}
