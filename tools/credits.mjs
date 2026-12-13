// Builds the list of software shipped with the app and the third-party license texts.
//
//   node tools/credits.mjs
//
// Writes src/data/credits.json (shown under "Über diese App") and public/third-party-licenses.txt
// (the full license and copyright notices). Sources: package-lock.json (runtime npm packages,
// without dev tools) and `cargo metadata` (normal and build dependencies of the desktop app, all
// target platforms). License files come from node_modules and the local Cargo registry; a package
// without a license file gets the SPDX expression only and is listed in `missingText`.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense)([-._].*)?$/i;

function licenseTexts(dir) {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f))
    .sort()
    .map((f) => ({ file: f, text: readFileSync(join(dir, f), "utf8").trim() }))
    .filter((t) => t.text);
}

function npmPackages() {
  const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));
  const out = [];
  for (const [path, p] of Object.entries(lock.packages)) {
    if (!path || p.dev || p.link) continue;
    const name = path.replace(/^.*node_modules\//, "");
    if (name === "@types/geojson") continue; // type declarations only, nothing in the bundle
    const dir = join(ROOT, path);
    let url = null;
    try {
      const pj = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      const repo = typeof pj.repository === "string" ? pj.repository : pj.repository?.url;
      url = pj.homepage || repo || null;
    } catch {
      /* package.json not readable: url stays null */
    }
    if (url)
      url = url
        .replace(/^git\+/, "")
        .replace(/^git:\/\//, "https://")
        .replace(/\.git$/, "")
        .replace(/^github:/, "https://github.com/");
    if (url && !/^https?:\/\//.test(url)) url = `https://github.com/${url}`;
    out.push({
      name,
      version: p.version,
      license: p.license ?? "ungeprüft",
      url: url ?? `https://www.npmjs.com/package/${name}`,
      texts: licenseTexts(dir),
    });
  }
  return out;
}

function cargoPackages() {
  const meta = JSON.parse(
    execFileSync("cargo", ["metadata", "--offline", "--format-version", "1"], {
      cwd: ROOT,
      maxBuffer: 256 * 1024 * 1024,
    }).toString(),
  );
  const byId = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const members = new Set(meta.workspace_members);
  const seen = new Set();
  const stack = [...members];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const d of nodes.get(id).deps)
      if (d.dep_kinds.some((k) => k.kind === null || k.kind === "build")) stack.push(d.pkg);
  }
  const out = [];
  for (const id of seen) {
    if (members.has(id)) continue;
    const p = byId.get(id);
    out.push({
      name: p.name,
      version: p.version,
      license: p.license ?? (p.license_file ? `siehe ${p.license_file}` : "ungeprüft"),
      url: p.repository || p.homepage || `https://crates.io/crates/${p.name}`,
      texts: licenseTexts(dirname(p.manifest_path)),
    });
  }
  return out;
}

const sortByName = (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version);
const npm = npmPackages().sort(sortByName);
const cargo = cargoPackages().sort(sortByName);

const strip = ({ texts, ...rest }) => ({ ...rest, hasText: texts.length > 0 });
const missingText = [...npm, ...cargo]
  .filter((p) => !p.texts.length)
  .map((p) => `${p.name} ${p.version}`);
mkdirSync(join(ROOT, "src/data"), { recursive: true });
writeFileSync(
  join(ROOT, "src/data/credits.json"),
  JSON.stringify({ npm: npm.map(strip), cargo: cargo.map(strip), missingText }, null, 1) + "\n",
);

// full texts, identical texts printed once with all packages that use them
const groups = new Map();
for (const p of [...npm, ...cargo]) {
  const body = p.texts.length
    ? p.texts.map((t) => `--- ${t.file} ---\n${t.text}`).join("\n\n")
    : `(Kein Lizenztext im Paket enthalten. Lizenz laut Paketangaben: ${p.license}; der Wortlaut steht am Ende unter
„Wortlaut der Standardlizenzen“. Bei mehreren Lizenzen zur Wahl („OR“) wird MIT bzw. Apache-2.0 verwendet. Quelle:
${p.url})`;
  const g = groups.get(body) ?? [];
  g.push(`${p.name} ${p.version} (${p.license})`);
  groups.set(body, g);
}
const head = `Wanderrouten Schweiz – Lizenzen der mitgelieferten Software
==========================================================

Diese App enthält Software Dritter. Die folgenden Pakete stehen unter ihren eigenen Lizenzen; deren
Copyright- und Lizenzhinweise sind hier vollständig wiedergegeben. Pakete unter der Mozilla Public License
2.0 (MPL-2.0) werden unverändert verwendet; ihr Quellcode ist unter der angegebenen Adresse erhältlich.

Erzeugt mit: node tools/credits.mjs
`;
const parts = [...groups.entries()].map(
  ([body, names]) =>
    `\n\n==========================================================\n${names.join("\n")}\n==========================================================\n\n${body}`,
);
// standard texts (SPDX license list) for packages that ship no license file of their own
const spdxDir = join(ROOT, "tools/spdx");
const spdx = readdirSync(spdxDir)
  .filter((f) => f.endsWith(".txt"))
  .sort()
  .map(
    (f) =>
      `\n\n--- ${f.replace(/\.txt$/, "")} ---\n\n${readFileSync(join(spdxDir, f), "utf8").trim()}`,
  );
const tail = `\n\n==========================================================\nWortlaut der Standardlizenzen (SPDX License List)\n==========================================================${spdx.join("")}`;
writeFileSync(join(ROOT, "public/third-party-licenses.txt"), head + parts.join("") + tail + "\n");
console.log(
  `npm ${npm.length}, cargo ${cargo.length}, Texte ${groups.size}, ohne Lizenztext ${missingText.length}`,
);
