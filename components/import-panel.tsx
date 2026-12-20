"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  CircleAlert,
  FileUp,
  Info,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type {
  ImportCommitResult,
  ImportIssue,
  ImportPreview,
} from "@/lib/imports/types";
import { MAX_IMPORT_BYTES } from "@/lib/imports/types";
import { formatDate } from "@/lib/utils";

type Mode = "preview" | "commit";
type AdapterChoice = "auto" | "replab-json" | "generic-csv";

type ImportResponse =
  | { ok: true; mode: "preview"; preview: ImportPreview }
  | { ok: true; mode: "commit"; result: ImportCommitResult }
  | { ok: false; error: string; issues?: ImportIssue[] };

function formatBytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function PreviewDetails({ preview }: { preview: ImportPreview }) {
  const { counts } = preview;
  return (
    <div className="mt-4 grid gap-3" aria-live="polite">
      <div className="rounded-xl border border-line bg-bg p-3.5">
        <p className="text-sm font-bold">Import preview</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          {preview.adapter.label} / {preview.fileName}. Nothing has been saved yet.
        </p>
        <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-surface px-3 py-2.5">
            <dt className="font-semibold uppercase tracking-wide text-muted">Routines</dt>
            <dd className="mt-1 leading-relaxed">
              {counts.routines.create} new / {counts.routines.duplicate} duplicate /{" "}
              {counts.routines.skipped} skipped
            </dd>
          </div>
          <div className="rounded-lg border border-line bg-surface px-3 py-2.5">
            <dt className="font-semibold uppercase tracking-wide text-muted">Workouts</dt>
            <dd className="mt-1 leading-relaxed">
              {counts.workouts.create} new / {counts.workouts.duplicate} duplicate /{" "}
              {counts.workouts.skipped} skipped
            </dd>
          </div>
          <div className="rounded-lg border border-line bg-surface px-3 py-2.5">
            <dt className="font-semibold uppercase tracking-wide text-muted">Check-ins</dt>
            <dd className="mt-1 leading-relaxed">
              {counts.checkIns.create} new / {counts.checkIns.duplicate} duplicate /{" "}
              {counts.checkIns.skipped} skipped
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Exercises: {plural(counts.exercises.resolved, "existing exercise")} matched
          {counts.exercises.resolved === 1 ? "" : "es"}.
          {counts.exercises.toCreate.length > 0
            ? ` New custom exercises: ${counts.exercises.toCreate.join(", ")}.`
            : " No new custom exercises needed."}
        </p>
      </div>

      {counts.routines.create + counts.workouts.create + counts.checkIns.create === 0 ? (
        <p className="rounded-lg border border-line bg-bg px-3.5 py-3 text-sm text-muted">
          Nothing new to import. Every supported record is either already present or skipped.
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {preview.routines.length > 0 ? (
            <section className="rounded-xl border border-line bg-bg p-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Routines</h3>
              <ul className="mt-2 grid gap-1.5 text-xs leading-relaxed">
                {preview.routines.map((routine, index) => (
                  <li key={`${routine.title}-${index}`} className="break-words">
                    <span className="font-semibold">{routine.title}</span>{" "}
                    <span className="text-muted">
                      / {plural(routine.exerciseCount, "exercise")} / {plural(routine.setCount, "target set")} /{" "}
                      {routine.action === "create" ? "will import" : routine.action}
                    </span>
                    {routine.note ? (
                      <span className="block text-warn">{routine.note}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {preview.workouts.length > 0 ? (
            <section className="rounded-xl border border-line bg-bg p-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Workouts</h3>
              <ul className="mt-2 grid gap-1.5 text-xs leading-relaxed">
                {preview.workouts.map((workout, index) => (
                  <li key={`${workout.startAt}-${workout.title}-${index}`} className="break-words">
                    <span className="font-semibold">{workout.title}</span>{" "}
                    <span className="text-muted">
                      / {formatDate(workout.startAt, workout.timezone)} /{" "}
                      {plural(workout.exerciseCount, "exercise")} / {plural(workout.setCount, "set")} /{" "}
                      {workout.action === "create" ? "will import" : "duplicate"}
                      {workout.hasCheckIn ? " / check-in" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}

      {preview.previewTruncated ? (
        <p className="text-xs text-muted">Lists are truncated to the first 20 records.</p>
      ) : null}

      {preview.consentNotice ? (
        <p className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-3 text-xs leading-relaxed text-warn">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{preview.consentNotice}</span>
        </p>
      ) : null}

      {preview.unsupported.length > 0 ? (
        <div className="rounded-lg border border-line bg-bg px-3.5 py-3 text-xs leading-relaxed">
          <p className="font-semibold">Not imported</p>
          <ul className="mt-1.5 grid gap-1.5 text-muted">
            {preview.unsupported.map((section) => (
              <li key={section.section}>
                <span className="font-medium text-ink">
                  {section.label} ({section.count}):
                </span>{" "}
                {section.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {preview.warnings.length > 0 ? (
        <div className="rounded-lg border border-line bg-bg px-3.5 py-3 text-xs leading-relaxed text-muted">
          <p className="font-semibold text-ink">Import notes</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            {preview.warnings.map((warning, index) => (
              <li key={`${warning}-${index}`} className="break-words">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function ResultDetails({ result }: { result: ImportCommitResult }) {
  const { counts } = result;
  const createdParts = [
    counts.routinesCreated > 0 ? plural(counts.routinesCreated, "routine") : null,
    counts.workoutsCreated > 0 ? plural(counts.workoutsCreated, "workout") : null,
    counts.checkInsCreated > 0 ? plural(counts.checkInsCreated, "check-in") : null,
  ].filter((part): part is string => part !== null);
  const skippedDuplicates =
    counts.routinesSkippedDuplicates + counts.workoutsSkippedDuplicates + counts.checkInsSkippedDuplicates;
  const skipped = counts.routinesSkipped + counts.workoutsSkipped + counts.checkInsSkipped;

  return (
    <div
      role="status"
      className="mt-4 rounded-xl border border-accent/35 bg-accent-soft px-3.5 py-3 text-sm"
    >
      <p className="flex items-center gap-2 font-bold text-accent">
        <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
        Import complete
      </p>
      <p className="mt-1 leading-relaxed">
        {createdParts.length > 0
          ? `Created ${createdParts.join(", ")}.`
          : "No new records were created."}{" "}
        {skippedDuplicates > 0
          ? `${plural(skippedDuplicates, "duplicate")} skipped.`
          : ""}{" "}
        {skipped > 0 ? `${skipped} unsupported record${skipped === 1 ? "" : "s"} skipped.` : ""}
      </p>
      {counts.exercisesCreated.length > 0 ? (
        <p className="mt-1 text-xs leading-relaxed">
          New custom exercises: {counts.exercisesCreated.join(", ")}.
        </p>
      ) : null}
      {result.consentRecorded ? (
        <p className="mt-1 text-xs leading-relaxed">
          Optional-context consent was recorded for this account because check-ins were imported.
        </p>
      ) : null}
      {result.unsupported.length > 0 ? (
        <ul className="mt-2 grid gap-1 text-xs leading-relaxed text-muted">
          {result.unsupported.map((section) => (
            <li key={section.section}>
              {section.label} ({section.count}) not imported. {section.message}
            </li>
          ))}
        </ul>
      ) : null}
      {result.warnings.length > 0 ? (
        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted">
          {result.warnings.map((warning, index) => (
            <li key={`${warning}-${index}`} className="break-words">
              {warning}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ImportPanel() {
  const router = useRouter();
  const inputId = useId();
  const adapterId = useId();
  const [filename, setFilename] = useState("");
  const [content, setContent] = useState("");
  const [adapter, setAdapter] = useState<AdapterChoice>("auto");
  const [busy, setBusy] = useState<Mode | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportCommitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<ImportIssue[]>([]);

  function clearOutput() {
    setPreview(null);
    setResult(null);
    setError(null);
    setIssues([]);
  }

  async function handleFile(file: File | null) {
    clearOutput();
    if (!file) {
      setFilename("");
      setContent("");
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      setFilename("");
      setContent("");
      setError(
        `The selected file is ${formatBytes(file.size)}; imports are limited to ${formatBytes(MAX_IMPORT_BYTES)}.`,
      );
      return;
    }
    setFilename(file.name);
    try {
      setContent(await file.text());
    } catch {
      setFilename("");
      setContent("");
      setError("The selected file could not be read. Try choosing it again.");
    }
  }

  async function submit(mode: Mode) {
    if (!filename || !content || busy) return;
    clearOutput();
    setBusy(mode);
    try {
      const response = await fetch("/api/import", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename, content, adapter, mode }),
      });
      let data: ImportResponse;
      try {
        data = (await response.json()) as ImportResponse;
      } catch {
        throw new Error("The server returned an unreadable response.");
      }
      if (!response.ok || !data.ok) {
        setError(!data.ok ? data.error : "The import request failed.");
        if (!data.ok && data.issues) setIssues(data.issues);
        return;
      }
      if (data.mode === "preview") {
        setPreview(data.preview);
      } else {
        setResult(data.result);
        router.refresh();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The import request failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="import-heading" className="surface-card p-5 md:p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-accent">
          <FileUp aria-hidden="true" className="size-4" />
        </span>
        <div>
          <h2 id="import-heading" className="text-lg font-bold tracking-tight">
            Import data
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            Bring in a RepLab JSON backup or a generic tracker CSV. Imports are previewed before
            anything is saved, only affect this account, skip duplicate records and never include
            passwords or sessions.
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <div className="grid gap-1.5">
          <label htmlFor={inputId} className="field-label">
            Import file
          </label>
          <input
            id={inputId}
            type="file"
            accept=".json,.csv,application/json,text/csv"
            onChange={(event) => void handleFile(event.target.files?.[0] ?? null)}
            disabled={busy !== null}
            className="block min-h-11 w-full min-w-0 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-ink"
          />
          <p className="text-xs leading-relaxed text-muted">
            JSON schema version 1 exports from Settings, or CSV rows with at least date and exercise
            columns. Limit {formatBytes(MAX_IMPORT_BYTES)}.
          </p>
        </div>
        <label htmlFor={adapterId} className="field-label md:w-56">
          File format
          <select
            id={adapterId}
            value={adapter}
            onChange={(event) => {
              setAdapter(event.target.value as AdapterChoice);
              clearOutput();
            }}
            disabled={busy !== null}
            className="field-input"
          >
            <option value="auto">Detect automatically</option>
            <option value="replab-json">RepLab JSON backup</option>
            <option value="generic-csv">Generic tracker CSV</option>
          </select>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!filename || !content || busy !== null}
          onClick={() => void submit("preview")}
        >
          {busy === "preview" ? (
            <Spinner label="Previewing import" />
          ) : (
            <>
              <FileUp aria-hidden="true" className="size-4" />
              Preview import
            </>
          )}
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={!preview?.canCommit || busy !== null}
          onClick={() => void submit("commit")}
        >
          {busy === "commit" ? (
            <Spinner label="Importing" />
          ) : (
            <>
              <Upload aria-hidden="true" className="size-4" />
              Import records
            </>
          )}
        </Button>
        {filename ? (
          <span className="self-center break-all text-xs text-muted" aria-live="polite">
            {filename} selected
          </span>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-danger"
        >
          <p className="flex items-start gap-2">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </p>
          {issues.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-6 text-xs leading-relaxed">
              {issues.slice(0, 12).map((issue, index) => (
                <li key={`${issue.path}-${index}`} className="break-words">
                  {issue.path ? `${issue.path}: ` : ""}
                  {issue.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {preview ? <PreviewDetails preview={preview} /> : null}
      {result ? <ResultDetails result={result} /> : null}
    </section>
  );
}
