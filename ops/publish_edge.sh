#!/bin/bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
revision=$(git rev-parse HEAD)
branch=refs/heads/codex/rustops-edge
[[ $(git ls-remote origin refs/heads/codex/worker-ingress | cut -f1) == "$revision" ]]
[[ $(gh run list -R theholecore/gozar --workflow rustops.yml --commit "$revision" --limit 1 --json conclusion --jq '.[0].conclusion') == success ]]
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_INDEX_FILE="$tmp/index"
git read-tree HEAD:deploy/edge
git show HEAD:deploy/edge/docker-compose.yml | sed "s|ghcr.io/theholecore/gozar:rustops|ghcr.io/theholecore/gozar:$revision|" > "$tmp/docker-compose.yml"
grep -q "image: ghcr.io/theholecore/gozar:$revision" "$tmp/docker-compose.yml"
blob=$(git hash-object -w "$tmp/docker-compose.yml")
git update-index --add --cacheinfo "100644,$blob,docker-compose.yml"
tree=$(git write-tree)
parent=()
if [[ -n $(git ls-remote origin "$branch") ]]; then
    git fetch origin "$branch"
    previous=$(git rev-parse FETCH_HEAD)
    [[ $(git rev-parse "$previous^{tree}") != "$tree" ]] || exit 0
    parent=(-p "$previous")
fi
release=$(git commit-tree "$tree" "${parent[@]}" -m "Pin RustOps edge to Gozar $revision")
git push origin "$release:$branch"
