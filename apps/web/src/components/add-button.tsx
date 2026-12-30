import { Button } from "@my-day/ui";
import { Plus } from "lucide-react";

/** The main thing to do on a page: a button with its name, or on phones a round "+" at the end of the title line. */
export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button aria-label={label} onClick={onClick} className="max-md:w-11 max-md:bg-transparent max-md:px-0 max-md:text-fg max-md:hover:bg-hover">
      <Plus className="h-6 w-6 md:h-4 md:w-4" aria-hidden />
      <span className="max-md:hidden">{label}</span>
    </Button>
  );
}
