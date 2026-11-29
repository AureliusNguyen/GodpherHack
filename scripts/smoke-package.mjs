import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const directory = mkdtempSync(join(tmpdir(), "godpherhack-package-"));

try {
  const [packed] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", directory], {
    encoding: "utf8",
    env: { ...process.env, npm_config_cache: join(directory, "cache") },
  }));
  const files = packed.files.map((file) => file.path);
  assert(files.includes("dist/cli.js"));
  assert(files.includes("prompts/system.md"));
  assert(files.includes("prompts/tools/ghidra.md"));
  assert(files.every((file) => /^(dist|prompts|licenses)\//.test(file) || /^(package\.json|THIRD_PARTY_NOTICES\.md|readme(?:\.[^/]+)?|licen[cs]e(?:\.[^/]+)?)$/i.test(file)));

  execFileSync("tar", ["-xzf", join(directory, packed.filename), "-C", directory]);
  const packageDirectory = join(directory, "package");
  symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(packageDirectory, "node_modules"), "dir");
  const output = execFileSync(process.execPath, [join(packageDirectory, "dist/cli.js"), "--help"], { cwd: directory, encoding: "utf8" });
  assert.match(output, /CLI Agent for CTF solving/);
  assert(existsSync(resolve(packageDirectory, "prompts/system.md")));
  process.stdout.write("Packaged CLI and prompt assets verified\n");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
