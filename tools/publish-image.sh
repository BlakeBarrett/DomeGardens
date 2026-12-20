#!/usr/bin/env sh
# Build and publish the Dome Gardens image.
#
#   usage: ./tools/publish-image.sh [registry-prefix]
#
# Default registry is DockerHub (docker.io/blakebarrett); pass a Quay
# prefix (quay.io/blakebarrett) to mirror the same tags there. Log in
# first (`docker login [registry-host]`). Pushes three tags per run:
# the package.json version, the git sha, and latest.
set -eu

REGISTRY="${1:-docker.io/blakebarrett}"
NAME=dome-gardens
VERSION="$(node -p "require('./package.json').version")"
SHA="$(git rev-parse --short HEAD)"

docker build \
  -t "$REGISTRY/$NAME:$VERSION" \
  -t "$REGISTRY/$NAME:$SHA" \
  -t "$REGISTRY/$NAME:latest" \
  -f Dockerfile .

for tag in "$VERSION" "$SHA" latest; do
  docker push "$REGISTRY/$NAME:$tag"
  echo "pushed $REGISTRY/$NAME:$tag"
done

echo
echo "Run it with:"
echo "  docker run -d -p 8080:8080 -v ${NAME}-world:/app/data $REGISTRY/$NAME:latest"