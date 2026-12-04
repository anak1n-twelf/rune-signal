#!/bin/sh
# Dependency-free check for the Signal plugin (nothing but node): validate the manifest, parse every JavaScript
# module, verify that each module has its Luau mirror, and compare the locale keys. It never launches Rune and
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

# 2. Every JavaScript module parses, and each one has its Luau mirror.
for file in "$plugin_dir"/*.js; do
	[ -f "$file" ] || fail "no .js modules under $plugin_dir"
	node --check "$file" || fail "node --check failed: $file"
done

for file in "$plugin_dir"/*.js; do
	base=$(basename "$file" .js)
	# utf8.js is JavaScript-only: the Luau tree cuts strings with string.sub inside prefs.luau.
	if [ "$base" = "utf8" ]; then continue; fi
	[ -f "$plugin_dir/$base.luau" ] || fail "missing $base.luau (mirror of $base.js)"
done

# 3. The locales carry the same keys.
EN="$plugin_dir/locales/en.json" ES="$plugin_dir/locales/es.json" node -e '
const fs = require("fs");
function keys(file) {
  const walk = (value, prefix) =>
    Object.entries(value).flatMap(([key, child]) =>
      child && typeof child === "object" && !Array.isArray(child) ? walk(child, prefix + key + ".") : [prefix + key],
    );
  return walk(JSON.parse(fs.readFileSync(file, "utf8")), "").sort();
}
const en = keys(process.env.EN);
const es = keys(process.env.ES);
const missing = en.filter((key) => !es.includes(key));
const extra = es.filter((key) => !en.includes(key));
if (missing.length || extra.length) {
  for (const key of missing) console.error("en.json only: " + key);
  for (const key of extra) console.error("es.json only: " + key);
  process.exit(1);
}
console.log("dev/check.sh: locales match (" + en.length + " keys)");
' || fail "en.json and es.json do not have the same keys"

echo "dev/check.sh: OK ($plugin_dir)"
