import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const release = "WLC-NETLIFY-2.3";
console.log(release + " | Netlify Functions + Netlify Database | publish dist");
process.chdir(fileURLToPath(new URL(".", import.meta.url)));

// Only public assets belong in dist. Pages and private routes use the club function.
for (const file of [
  "netlify/functions/club.mjs", "netlify/functions/reminders.mjs",
  "public/static/club.js", "public/static/style.css", "public/static/leaves.mp4",
  "public/_headers", "private/first-login.json", "private/roster.json", "private/gatherings.json"
]) {
  if (!statSync(file, { throwIfNoEntry: false })?.isFile())
    throw new Error("Missing " + file + ". Use the complete WLC project at the build root.");
}
const pages = JSON.parse(readFileSync("lib/pages.json", "utf8"));
if (!pages["/"]?.includes("crest.png")) throw new Error("WLC homepage missing.");
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
cpSync("public/static", "dist/static", { recursive: true });
cpSync("public/_headers", "dist/_headers");
writeFileSync("dist/wlc-version.txt", release + "\n");
console.log(release + " | Public assets ready. Server functions are bundled by Netlify.");
