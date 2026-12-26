// Compares every source.yaml with its source and moves the pin to the newest
// commit that changes the server itself. Then bumps the app's version and
// writes the changelog. Changes nothing when nothing is new.
//
//   node scripts/check-upstreams.mjs [summary.md]
//
// Prints updated=true|false and version=... (also to $GITHUB_OUTPUT).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MCP_IDS } from "../local_mcp/core/registry.mjs";
import { parseSource } from "../local_mcp/core/util.mjs";

const APP = fileURLToPath(new URL("../local_mcp/", import.meta.url));
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
const ok = (dir, ...args) => { try { git(dir, ...args); return true; } catch { return false; } };
// Commit messages are other people's text: no links, HTML or mentions here.
const clean = (text) => text.replace(/[<>[\]`@#|\\]/g, "").slice(0, 150);
const output = (line) => { console.log(line); if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`); };

const updates = [];
const problems = [];
for (const id of MCP_IDS) {
  const file = path.join(APP, "mcps", id, "source.yaml");
  const text = fs.readFileSync(file, "utf8");
  const source = parseSource(text);
  if (source.included === "false") continue; // runs elsewhere, nothing pinned here
  const paths = source.paths.split(" ");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `source-${id}-`));
  try {
    execFileSync("git", ["clone", "-q", "--single-branch", "--branch", source.branch, source.repo, dir], { stdio: ["ignore", "ignore", "pipe"] });
    if (!ok(dir, "merge-base", "--is-ancestor", source.commit, "HEAD")) {
      throw new Error(`the pinned commit ${source.commit.slice(0, 7)} is no longer in the history of ${source.branch}; look at it by hand`);
    }
    const latest = git(dir, "log", "-1", "--format=%H", "--", ...paths);
    if (ok(dir, "merge-base", "--is-ancestor", latest, source.commit) || ok(dir, "diff", "--quiet", source.commit, latest, "--", ...paths)) {
      console.log(`${id}: up to date`);
      continue;
    }
    const show = (name) => { try { return git(dir, "show", `${latest}:${name}`); } catch { return ""; } };
    const version = (show("package.json") && JSON.parse(show("package.json")).version)
      || /^version = "(.*)"$/m.exec(show("pyproject.toml"))?.[1] || source.version;
    if (!/^[\w.+-]{1,40}$/.test(version)) throw new Error("unexpected version number");
    // The licence and notices in this repo follow the source.
    const changedLicenses = [];
    for (const name of source.license_files.split(" ")) {
      const copy = path.join(APP, "mcps", id, "upstream", name);
      const now = show(name);
      const had = fs.existsSync(copy) ? fs.readFileSync(copy, "utf8").trim() : "";
      if (!now) { changedLicenses.push(`${name} ${had ? "is gone" : "is still missing"}`); continue; }
      if (now !== had) {
        changedLicenses.push(name);
        fs.mkdirSync(path.dirname(copy), { recursive: true });
        fs.writeFileSync(copy, `${now}\n`);
      }
    }
    fs.writeFileSync(file, text.replace(/^commit: .*$/m, `commit: ${latest}`).replace(/^version: .*$/m, `version: ${version}`));
    updates.push({
      id, source, latest, version, changedLicenses,
      log: git(dir, "log", "--no-merges", "--format=%s", `${source.commit}..${latest}`, "--", ...paths).split("\n").filter(Boolean).slice(0, 20).map(clean),
    });
    console.log(`${id}: ${source.commit.slice(0, 7)} → ${latest.slice(0, 7)}`);
  } catch (err) {
    problems.push(`${id}: ${clean(String(err.message).split("\n")[0])}`);
    console.error(`${id}: ${err.message}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

let version = "";
if (updates.length) {
  const config = path.join(APP, "config.yaml");
  const text = fs.readFileSync(config, "utf8");
  const [major, minor, patch] = /^version: "(\d+)\.(\d+)\.(\d+)"$/m.exec(text).slice(1).map(Number);
  version = `${major}.${minor}.${patch + 1}`;
  fs.writeFileSync(config, text.replace(/^version: .*$/m, `version: "${version}"`));
  const entry = updates.map((u) => [
    `- **${u.source.name}** ${u.version}, commit \`${u.latest.slice(0, 7)}\` ([changes](${u.source.repo}/compare/${u.source.commit.slice(0, 12)}...${u.latest.slice(0, 12)})):`,
    ...u.log.map((line) => `  - ${line}`),
  ].join("\n")).join("\n");
  const changelog = path.join(APP, "CHANGELOG.md");
  fs.writeFileSync(changelog, fs.readFileSync(changelog, "utf8").replace(/^# Changelog\n\n/, `# Changelog\n\n## ${version}\n\n${entry}\n\n`));
}
if (process.argv[2]) {
  const lines = updates.flatMap((u) => [
    `### ${u.source.name} (${u.id})`,
    `\`${u.source.commit.slice(0, 7)}\` → \`${u.latest.slice(0, 7)}\`: ${u.source.repo}/compare/${u.source.commit.slice(0, 12)}...${u.latest.slice(0, 12)}`,
    ...(u.changedLicenses.length ? [`**Licence files changed, check them:** ${u.changedLicenses.join(", ")}`] : []),
    ...u.log.map((line) => `- ${line}`), "",
  ]);
  if (problems.length) lines.push("### Not checked", ...problems.map((p) => `- ${p}`), "");
  fs.writeFileSync(process.argv[2], lines.join("\n"));
}
output(`updated=${updates.length > 0}`);
output(`version=${version}`);
output(`problems=${problems.length > 0}`);
