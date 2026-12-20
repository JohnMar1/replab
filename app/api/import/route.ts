import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isSameOrigin, noStoreJson } from "@/lib/http";
import { selectImportAdapter } from "@/lib/imports/registry";
import { commitImport, previewImport } from "@/lib/imports/service";
import { MAX_IMPORT_BYTES } from "@/lib/imports/types";

export const dynamic = "force-dynamic";

interface ImportRequestBody {
  filename?: unknown;
  content?: unknown;
  adapter?: unknown;
  mode?: unknown;
}

function bodyError(error: string, issues?: { path: string; message: string }[]) {
  return noStoreJson(issues ? { ok: false, error, issues } : { ok: false, error }, 400);
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return noStoreJson({ ok: false, error: "Cross-site import requests are not allowed." }, 403);
  }
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ ok: false, error: "Sign in to continue." }, 401);

  let raw: ImportRequestBody;
  try {
    raw = (await request.json()) as ImportRequestBody;
  } catch {
    return bodyError("Send a JSON request with filename, content and mode.");
  }
  if (!raw || typeof raw !== "object") {
    return bodyError("Send a JSON request with filename, content and mode.");
  }

  const filename = typeof raw.filename === "string" ? raw.filename.trim() : "";
  const content = typeof raw.content === "string" ? raw.content : "";
  const mode = raw.mode === "preview" || raw.mode === "commit" ? raw.mode : null;
  const requested = typeof raw.adapter === "string" ? raw.adapter : null;

  if (!mode) return bodyError('Choose mode "preview" or "commit".');
  if (!filename) return bodyError("Choose an import file.");
  if (filename.length > 200) return bodyError("The filename is too long (200 characters maximum).");
  if (!content.trim()) return bodyError("The selected file is empty.");
  const byteLength = Buffer.byteLength(content, "utf8");
  if (byteLength > MAX_IMPORT_BYTES) {
    return bodyError(
      `The file is ${(byteLength / (1024 * 1024)).toFixed(1)} MB; imports are limited to ${MAX_IMPORT_BYTES / (1024 * 1024)} MB.`,
    );
  }

  const adapter = selectImportAdapter({ filename, content, requested });
  if (!adapter) {
    return bodyError("Unsupported import file. Choose a RepLab JSON export or a generic tracker CSV.");
  }

  const db = getDb();
  const input = { adapter, content, filename };
  const result =
    mode === "preview"
      ? await previewImport(db, user, input)
      : await commitImport(db, user, input);
  if (!result.ok) return bodyError(result.error, result.issues);
  return noStoreJson(result);
}
