import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const assets = new Set([
  "demo/index.html", "demo/app.js", "demo/styles.css", "fixtures/workouts.js",
  "lib/analytics/metrics.js", "lib/workouts/workout.js", "lib/exercises/catalog.js",
]);
const types = { html: "text/html", css: "text/css", js: "text/javascript" };
const port = Number(process.env.PORT ?? 3000);

createServer(async (req, res) => {
  const pathname = (req.url ?? "/").split("?")[0];
  const file = pathname === "/" ? "demo/index.html" : pathname.slice(1);
  if (!assets.has(file)) {
    res.writeHead(404).end("Not found");
    return;
  }

  try {
    const body = await readFile(new URL("../" + file, import.meta.url));
    res.writeHead(200, {
      "Content-Type": types[file.split(".").at(-1)] + "; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    }).end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(500).end("Unable to load demo");
  }
}).listen(port, "127.0.0.1", () => console.log("RepLab demo · http://localhost:" + port));
