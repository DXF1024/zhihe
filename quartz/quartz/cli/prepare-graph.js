// Adapt the pinned graph plugin for the self-hosted, CSP-protected reader.
// Keep the upstream package immutable after download except for this reproducible
// local build step. An upstream update requires explicit review of the hooks.
import { readFile, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"

const graphFile = new URL("../../node_modules/@quartz-community/graph/dist/components/index.js", import.meta.url)

export async function prepareGraph() {
  const text = await readFile(graphFile, "utf8")
  const digest = createHash("sha256").update(text).digest("hex")
  if (digest === "2b0e3b7d2f8da886813e7789c2f0d58b152b8358b562f8684a7c222d5fc35e84") return
  if (digest !== "7f2ef25a038bf81280d9af5742ead4ac0805a48c743da37cec82d6c08f2ba5f5") {
    throw new Error("Unrecognized Quartz graph plugin. Install the dependencies from quartz/package-lock.json.")
  }
  const patched = text
    .replace("https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js", "/kb/static/vendor/d3.min.js")
    .replace("https://cdn.jsdelivr.net/npm/pixi.js@8/dist/pixi.js", "/kb/static/vendor/pixi.min.js")
    .replace("Du.alpha=0,Du.scale.set", "Du.alpha=0.92,Du.scale.set")
    .replace("function Fu(){M()?H():N()}", "function Fu(){M()?H():N()}window.__quartzToggleGraph=Fu;window.__quartzRefreshGraph=q;")
  await writeFile(graphFile, patched)
}
