import "./build-d3-index.mjs";
import { build } from "esbuild";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";

await mkdir("public", { recursive: true });
await build({
  entryPoints: ["src/frame.js"],
  bundle: true,
  minify: true,
  target: "es2021",
  outfile: "public/atlas-runtime.js",
  format: "iife",
  legalComments: "eof",
});

// Package the captured run artifacts for read-only viewing on a static host.
const folder = "../examples/runs";
const files = await readdir(folder).catch((e) => {
  if (e.code === "ENOENT") return [];
  throw e;
});
const examples = [];
await mkdir("public/examples", { recursive: true });
for (const file of files.filter((f) => f.endsWith(".json"))) {
  const run = JSON.parse(await readFile(folder + "/" + file, "utf8"));
  if (run.status !== "succeeded") continue;
  const { thread_id, run_id, title, question, created_at } = run;
  const collection = run.collection || (run.dataset_version?.startsWith("Nanjing University") ? "nju" : "vis");
  examples.push({ collection, thread_id, run_id, title, question, created_at });
  await copyFile(folder + "/" + file, "public/examples/" + run_id + ".json");
}
examples.sort((a, b) => a.created_at.localeCompare(b.created_at));
await writeFile(
  "public/examples/index.json",
  JSON.stringify(examples, null, 2),
);
