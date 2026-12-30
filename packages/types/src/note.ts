import type { EntityId, Timestamped } from "./common";
import type { NoteType } from "./enums";

export interface Note extends Timestamped {
  id: EntityId;
  userId: EntityId;
  title: string;
  content: string;
  type: NoteType;
  projectId: EntityId | null;
  taskId: EntityId | null;
  eventId: EntityId | null;
  tagIds: EntityId[];
}

export interface CreateNoteInput {
  /** Chosen by the client, so that a note sent twice (the window closed before the answer came) stays one note. */
  id?: EntityId;
  title: string;
  content: string;
  type?: NoteType;
  projectId?: EntityId;
  taskId?: EntityId;
  eventId?: EntityId;
  tagIds?: EntityId[];
}

export interface UpdateNoteInput {
  title?: string;
  content?: string;
  type?: NoteType;
  projectId?: EntityId | null;
  taskId?: EntityId | null;
  eventId?: EntityId | null;
  tagIds?: EntityId[];
}

export interface NoteFilterParams {
  type?: NoteType[];
  projectId?: EntityId;
  taskId?: EntityId;
  eventId?: EntityId;
  tagIds?: EntityId[];
  search?: string;
}
