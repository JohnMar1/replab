import { getOptionalUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { noStoreJson } from "@/lib/http";
import {
  CSV_DATASETS,
  buildCsv,
  buildJson,
  exportFilename,
  type CsvDataset,
} from "@/lib/privacy/export";
import { loadExportBundle } from "@/lib/privacy/service";

export const dynamic = "force-dynamic";

const CSV_CONTENT_TYPE = "text/csv; charset=utf-8";

function fileResponse(content: string, contentType: string, filename: string) {
  return new Response(content, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(request: Request) {
  const user = await getOptionalUser();
  if (!user) return noStoreJson({ error: "Sign in to continue." }, 401);

  const url = new URL(request.url);
  const format = url.searchParams.get("format") ?? "json";
  if (format !== "json" && format !== "csv") {
    return noStoreJson({ error: "Choose format=json or format=csv." }, 400);
  }

  const bundle = await loadExportBundle(getDb(), user.id);
  if (!bundle) return noStoreJson({ error: "Account not found." }, 404);

  if (format === "json") {
    return fileResponse(
      buildJson(bundle),
      "application/json; charset=utf-8",
      exportFilename("json", null, bundle.exportedAt),
    );
  }

  const dataset = url.searchParams.get("dataset") ?? "workouts";
  if (!CSV_DATASETS.includes(dataset as CsvDataset)) {
    return noStoreJson(
      { error: `Choose dataset=${CSV_DATASETS.join(", ")}.` },
      400,
    );
  }

  return fileResponse(
    buildCsv(bundle, dataset as CsvDataset),
    CSV_CONTENT_TYPE,
    exportFilename("csv", dataset as CsvDataset, bundle.exportedAt),
  );
}
