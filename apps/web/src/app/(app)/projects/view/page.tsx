"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ProjectDetail } from "@/features/projects/project-detail";

// The id is a query parameter, not a path segment, so the page still works in a static export.
function ProjectView() {
  const id = useSearchParams().get("id") ?? "";
  return <ProjectDetail key={id} id={id} />;
}

export default function ProjectViewPage() {
  return (
    <Suspense>
      <ProjectView />
    </Suspense>
  );
}
