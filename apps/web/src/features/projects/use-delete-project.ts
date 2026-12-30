import type { Project } from "@my-day/types";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/api";
import { useUndoableDelete } from "@/lib/undoable-delete";

/** Deletes a project with Undo. Its tasks, notes and events stay, without a project. */
export function useDeleteProject() {
  const { t } = useI18n();
  const undoableDelete = useUndoableDelete();
  return (project: Project) =>
    undoableDelete({
      id: project.id,
      message: t("projects.deleted"),
      failed: t("projects.deleteFailed"),
      remove: () => api.projects.remove(project.id),
      refresh: [["projects"], ["tasks"], ["analytics"]],
    });
}
