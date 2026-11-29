#!/usr/bin/env bash
# Adds ?v=<version> to the page's references to its own code and data, in the copy of
# the site being deployed (not in the repository). Browsers, phones especially, keep
# cached copies of each file; a new address per release makes them load the new code
# instead of mixing old and new files. Fails if a reference is missing, so renaming a
# file cannot silently turn this off.
#
# Usage: .github/stamp-version.sh <site folder> <version>
set -euo pipefail
site="$1"
version="$2"

stamp() { # file, exact text, text with the version added
    if ! grep -qF -- "$2" "$site/$1"; then
        echo "::error::stamp-version: '$2' not found in $1" >&2
        exit 1
    fi
    # Literal (not regex) replace: escape the characters sed treats specially.
    local find replace
    find=$(printf '%s' "$2" | sed 's/[][\.*^$|/]/\\&/g')
    replace=$(printf '%s' "$3" | sed 's/[&|/\\]/\\&/g')
    sed -i "s/$find/$replace/g" "$site/$1"
}

stamp index.html 'href="css/Style.css"' "href=\"css/Style.css?v=$version\""
stamp index.html 'src="js/App.js"' "src=\"js/App.js?v=$version\""
# The game data's preload must ask for the same address as App.js's fetch, or it loads twice.
stamp index.html 'href="json/metadata.json"' "href=\"json/metadata.json?v=$version\""
# The module preloads (index.html <link rel="modulepreload">) must ask for the same addresses as the imports, or each module loads twice.
sed -i -E "s#rel=\"modulepreload\" href=\"js/([A-Za-z0-9_-]+)\.js\"#rel=\"modulepreload\" href=\"js/\1.js?v=$version\"#g" "$site/index.html"
if ! grep -qF "href=\"js/Store.js?v=$version\"" "$site/index.html"; then
    echo "::error::stamp-version: module preloads were not stamped" >&2
    exit 1
fi
# Every module's imports of its sibling modules (`from "./Name.js"`) get the same address,
# so a module is one instance however many others import it.
for file in "$site"/js/*.js; do
    case "$(basename "$file")" in Engine.js|Calculator.js) continue ;; esac
    sed -i -E "s#from \"\./([A-Za-z0-9_-]+)\.js\"#from \"./\1.js?v=$version\"#g" "$file"
    sed -i -E "s#import\(\"\./([A-Za-z0-9_-]+)\.js\"\)#import(\"./\1.js?v=$version\")#g" "$file" # (a module loaded on demand: the Tour)
done
for lazy in Tour Feedback; do
    if ! grep -qF "import(\"./$lazy.js?v=$version\")" "$site/js/App.js"; then
        echo "::error::stamp-version: the $lazy module's on-demand import was not stamped" >&2
        exit 1
    fi
done
if ! grep -qF "from \"./Store.js?v=$version\"" "$site/js/App.js"; then
    echo "::error::stamp-version: module imports were not stamped" >&2
    exit 1
fi
stamp js/Calc.js '"js/Calculator.js"' "\"js/Calculator.js?v=$version\""
stamp js/App.js '"json/metadata.json"' "\"json/metadata.json?v=$version\""
stamp js/Calculator.js 'importScripts("Engine.js")' "importScripts(\"Engine.js?v=$version\")"
stamp js/App.js 'const MODS_VERSION = ""' "const MODS_VERSION = \"?v=$version\""
stamp js/Text.js 'const TEXT_VERSION = ""' "const TEXT_VERSION = \"?v=$version\""
# The offline copy: its file list gets the same addresses, and each release a new cache.
stamp ServiceWorker.js 'const VERSION = "dev"' "const VERSION = \"$version\""
echo "Stamped site files with version $version"
