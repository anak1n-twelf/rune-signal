#!/bin/sh
# Dependency-free check for the Signal plugin (nothing but node): validate the manifest, parse every JavaScript
# module and compare the locale keys. It never launches Rune and
# reads nothing outside the plugin folder.
#
#   sh dev/check.sh               # check the local signal/ folder
#   sh dev/check.sh path/to/signal
set -eu

script_dir=$(CDPATH= cd "$(dirname "$0")" && pwd)
repo_dir=$(dirname "$script_dir")
plugin_dir=${1:-"$repo_dir/signal"}

if [ ! -f "$plugin_dir/plugin.toml" ]; then
	echo "dev/check.sh: no plugin.toml under $plugin_dir" >&2
	exit 1
fi

fail() {
	echo "dev/check.sh: $*" >&2
	exit 1
}

command -v node >/dev/null 2>&1 || fail "node is required"

manifest=$plugin_dir/plugin.toml

# 1. Manifest: id, semantic version, contract.
id=$(sed -n 's/^[[:space:]]*id[[:space:]]*=[[:space:]]*"\([^"]*\)".*$/\1/p' "$manifest" | head -n 1)
[ "$id" = "signal" ] || fail "plugin.toml id must be \"signal\" (found \"${id:-none}\")"

version=$(sed -n 's/^[[:space:]]*version[[:space:]]*=[[:space:]]*"\([^"]*\)".*$/\1/p' "$manifest" | head -n 1)
[ -n "$version" ] || fail "plugin.toml has no version"
printf '%s\n' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$' ||
	fail "plugin.toml version is not semver: $version"

contract=$(sed -n 's/^[[:space:]]*contract[[:space:]]*=[[:space:]]*"\([^"]*\)".*$/\1/p' "$manifest" | head -n 1)
printf '%s\n' "$contract" | grep -Eq '^[0-9]+\.[0-9]+' ||
	fail "plugin.toml contract is missing or invalid: ${contract:-none}"

# 2. Every JavaScript module parses.
for file in "$plugin_dir"/*.js; do
	[ -f "$file" ] || fail "no .js modules under $plugin_dir"
	node --check "$file" || fail "node --check failed: $file"
done

# 3. The locales carry the same keys.
EN="$plugin_dir/locales/en.json" ES="$plugin_dir/locales/es.json" ZH="$plugin_dir/locales/zh.json" node -e '
const fs = require("fs");
function keys(file) {
  const walk = (value, prefix) =>
    Object.entries(value).flatMap(([key, child]) =>
      child && typeof child === "object" && !Array.isArray(child) ? walk(child, prefix + key + ".") : [prefix + key],
    );
  return walk(JSON.parse(fs.readFileSync(file, "utf8")), "").sort();
}
const en = keys(process.env.EN);
let ok = true;
for (const [name, file] of [["es.json", process.env.ES], ["zh.json", process.env.ZH]]) {
  const other = keys(file);
  const missing = en.filter((key) => !other.includes(key));
  const extra = other.filter((key) => !en.includes(key));
  if (missing.length || extra.length) {
    ok = false;
    for (const key of missing) console.error(name + " missing: " + key);
    for (const key of extra) console.error(name + " only: " + key);
  }
}
if (!ok) process.exit(1);
console.log("dev/check.sh: locales match (" + en.length + " keys)");
' || fail "en.json, es.json and zh.json do not have the same keys"

# 4. Root package for `opencode plugin add`: name, version, export target and shipped files.
node - "$repo_dir" <<'NODE'
const fs = require("fs"), path = require("path");
const root = process.argv[2];
const fail = (msg) => { console.error("dev/check.sh: " + msg); process.exit(1); };
let pkg;
try { pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")); } catch (e) { fail("package.json: " + e.message); }
const pluginDir = path.join(root, "signal");
const toml = fs.readFileSync(path.join(pluginDir, "plugin.toml"), "utf8");
const manifestVersion = (/^version = "([^"]+)"/m.exec(toml) || [])[1];
if (!manifestVersion) fail("signal/plugin.toml has no version");
if (pkg.name !== "rune-signal") fail("package.json name must be rune-signal (found " + pkg.name + ")");
if (pkg.version !== manifestVersion) fail("package.json version " + pkg.version + " differs from plugin.toml " + manifestVersion);
const exp = pkg.exports || {};
const target = exp["./gui-experimental"];
if (typeof target !== "string" || !target) fail("package.json exports[\"./gui-experimental\"] is missing");
if (!fs.existsSync(path.resolve(root, target))) fail("package.json exports[\"./gui-experimental\"] target is missing: " + target);
if (path.basename(target) !== "plugin.toml") fail("package.json exports[\"./gui-experimental\"] must point to plugin.toml");
if (!Array.isArray(pkg.files) || pkg.files.length === 0) fail("package.json has no files list");
const toRegExp = (glob) => {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*") {
      if (glob[i + 1] === "*") { out += ".*"; i++; if (glob[i + 1] === "/") i++; }
      else out += "[^/]*";
    } else out += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + out + "$");
};
const matchers = pkg.files.map((entry) => {
  const clean = entry.replace(/^\.\//, "").replace(/\/+$/, "");
  return { exact: clean, re: toRegExp(clean) };
});
const isListed = (rel) => matchers.some((m) => {
  if (rel === m.exact || rel.startsWith(m.exact + "/")) return true;
  return m.re.test(rel);
});
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const full = path.join(dir, d.name);
  const rel = path.relative(root, full).split(path.sep).join("/");
  if (d.isDirectory()) {
    if (rel === "signal/tests" || rel.startsWith("signal/tests/") || rel === "signal/.github" || rel.startsWith("signal/.github/")) return [];
    return walk(full);
  }
  return [rel];
});
const shipped = walk(pluginDir);
const missing = shipped.filter((rel) => !isListed(rel));
if (missing.length) fail("package.json files misses: " + missing.join(", "));
const assets = shipped.filter((rel) => /\.(wgsl|png|jpe?g|gif|webp|svg)$/i.test(rel));
console.log("dev/check.sh: package.json OK (" + pkg.name + " " + pkg.version + ", " + shipped.length + " shipped files, " + assets.length + " images/shader files covered)");
NODE

echo "dev/check.sh: OK ($plugin_dir)"
