#!/usr/bin/env bash
# Build the checked-out commit and deploy it with the existing production Compose files.
set -euo pipefail

source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
revision=$(git -C "$source_dir" rev-parse --verify HEAD)
image="bns-local:$revision"

cd -- "${1:-/opt/bns}"
pin=production-image.env
exec 9>>updates/lock
if ! flock -n 9; then
  echo 'Another production update is running. Try again when it finishes.' >&2
  exit 1
fi

compose_env=$pin
if [[ ! -e "$pin" ]]; then
  compose_env=/dev/null
fi

compose() {
  local ref=$1
  shift
  APP_IMAGE="$ref" docker compose --env-file "$compose_env" "$@"
}

configured_image=$(compose "$image" config --images app)
if [[ "$configured_image" != "$image" ]]; then
  echo 'The production Compose app must use APP_IMAGE for its image.' >&2
  exit 1
fi

if [[ -e "$pin" ]]; then
  previous=$(cat "$pin")
  if [[ "$previous" != APP_IMAGE=* ]]; then
    echo 'Expected APP_IMAGE in production-image.env.' >&2
    exit 1
  fi
  previous=${previous#APP_IMAGE=}
  docker image inspect "$previous" >/dev/null
else
  container=$(compose "$image" ps --status running -q app)
  if [[ -z "$container" || "$container" == *$'\n'* ]]; then
    echo 'Without production-image.env, expected one running app in the production Compose project.' >&2
    exit 1
  fi
  previous_id=$(docker inspect --type container --format '{{.Image}}' "$container")
  previous="bns-local:rollback-${previous_id#sha256:}"
  docker image tag "$previous_id" "$previous"
fi

activate() {
  compose "$1" up -d --no-deps --no-build \
    --pull never --wait --wait-timeout 180 app
}

if [[ "$previous" == "$image" ]]; then
  activate "$image"
  printf 'Running %s\n' "$image"
  exit 0
fi

git -C "$source_dir" archive --format=tar "$revision" |
  docker build --tag "$image" --label "org.opencontainers.image.revision=$revision" -

next_pin=$(mktemp "$pin.XXXXXX")
restore=0
finish() {
  local result=$?
  if (( restore )) && [[ -e "$next_pin" ]]; then
    printf 'Deployment interrupted or failed. Restoring %s\n' "$previous" >&2
    if ! activate "$previous"; then
      echo 'Automatic rollback failed. Check the Compose app logs.' >&2
    fi
  fi
  rm -f -- "$next_pin"
  return "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

printf 'APP_IMAGE=%s\n' "$image" > "$next_pin"
restore=1
activate "$image"
mv -f -- "$next_pin" "$pin"
restore=0
printf 'Installed %s\n' "$image"
