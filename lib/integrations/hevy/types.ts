export type HevyResourceType =
  | "workout"
  | "exercise_template"
  | "routine"
  | "routine_folder"
  | "body_measurement";

export type HevySyncPhase =
  | "workouts"
  | "workout_events"
  | "exercise_templates"
  | "routine_folders"
  | "routines"
  | "body_measurements"
  | "complete";

export type HevyCredentials =
  | { kind: "api_key"; apiKey: string }
  | {
      kind: "oauth";
      accessToken: string;
      refreshToken: string;
      expiresAt: number;
    };

export interface HevyPage<T> {
  items: T[];
  page: number;
  pageCount: number;
}

export interface HevyUserInfo {
  id: string | null;
  username: string | null;
  profilePicture: string | null;
}

export interface HevySet {
  index?: number;
  type?: string;
  weight_kg?: number | null;
  reps?: number | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  custom_metric?: number | null;
  rpe?: number | null;
}

export interface HevyWorkoutExercise {
  index?: number;
  title: string;
  exercise_template_id?: string;
  notes?: string | null;
  pinned_notes?: Array<{ title?: string; text?: string; content?: string }>;
  rest_seconds?: number | null;
  sets: HevySet[];
}

export interface HevyWorkout {
  id: string;
  title: string;
  routine_id?: string | null;
  description?: string | null;
  start_time: string;
  end_time: string;
  updated_at?: string;
  created_at?: string;
  exercises: HevyWorkoutExercise[];
}

export interface HevyExerciseTemplate {
  id: string;
  title: string;
  type?: string;
  primary_muscle_group?: string;
  secondary_muscle_groups?: string[];
  equipment?: string;
  is_custom?: boolean;
}

export interface HevyRoutineExercise {
  index?: number;
  title: string;
  exercise_template_id?: string;
  rest_seconds?: number | null;
  notes?: string | null;
  sets: Array<{
    index?: number;
    type?: string;
    weight_kg?: number | null;
    reps?: number | null;
    rep_range?: { start?: number | null; end?: number | null } | null;
    distance_meters?: number | null;
    duration_seconds?: number | null;
    custom_metric?: number | null;
  }>;
}

export interface HevyRoutine {
  id: string;
  title: string;
  folder_id?: number | null;
  created_at?: string;
  updated_at?: string;
  exercises: HevyRoutineExercise[];
}

export interface HevyRoutineFolder {
  id: number | string;
  index?: number;
  title: string;
  created_at?: string;
  updated_at?: string;
}

export interface HevyBodyMeasurement {
  date: string;
  [key: string]: number | string | null | undefined;
}

export interface HevyUpdatedWorkoutEvent {
  type: "updated";
  workout: HevyWorkout;
}

export interface HevyDeletedWorkoutEvent {
  type: "deleted";
  id: string;
  deleted_at?: string;
}

export type HevyWorkoutEvent = HevyUpdatedWorkoutEvent | HevyDeletedWorkoutEvent;

export interface HevyTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
  user_id?: string;
  username?: string;
  profile_pic?: string | null;
}
