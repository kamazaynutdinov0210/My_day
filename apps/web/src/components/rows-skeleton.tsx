import { Skeleton } from "@my-day/ui";

/** Stands in for a short list while it loads. */
export function RowsSkeleton() {
  return (
    <div className="mt-3 space-y-3.5" aria-busy="true">
      <Skeleton className="h-6" />
      <Skeleton className="h-6" />
      <Skeleton className="h-6 w-2/3" />
    </div>
  );
}
