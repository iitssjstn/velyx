#!/usr/bin/env bash
# Pulls a container image from the first registry that hands it out, and prints which one that was
# (the rest goes to stderr). Registries refuse the runners now and then: Docker Hub on 16 dec
# ("authentication required") and Amazon ECR on 23 dec ("Data limit exceeded"), and each time the
# release was left without its .deb's. All sources are tried in turn, three rounds long.
# Usage: pull-image.sh <platform> <image> [<same image elsewhere>...]
set -euo pipefail
platform=$1
shift
read -ra pauses <<< "${PULL_PAUSES-15 45}"
for round in 0 1 2; do
  for image in "$@"; do
    if timeout 300 docker pull --quiet --platform "$platform" "$image" >&2; then
      echo "$image"
      exit 0
    fi
    echo "::warning::Could not pull $image ($platform); trying the next source." >&2
  done
  if [ "$round" -lt 2 ]; then sleep "${pauses[$round]:-0}"; fi
done
echo "::error::No registry handed out $1 ($platform)." >&2
exit 1
