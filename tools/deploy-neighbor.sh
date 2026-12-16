#!/usr/bin/env bash
# Build, push, and deploy the cloud LLM-neighbor service.
#
# Requires: gcloud authenticated, docker, and your LLM API key:
#   LLM_API_KEY=sk-... ./tools/deploy-neighbor.sh
#
# The neighbor is outbound-only (it dials the game + the LLM), so the
# service is deployed WITHOUT public ingress. min-instances=1 keeps it
# alive around the clock (idle cost is essentially memory, ~$1-3/mo).
set -euo pipefail

PROJECT="${PROJECT:-lore-5b6b8}"
REGION="${REGION:-us-west1}"
SERVICE=dome-gardens-neighbor
REPO=dome-gardens
REGISTRY="${REGION}-docker.pkg.dev/${PROJECT}/${REPO}"
TAG="${TAG:-$(git rev-parse --short HEAD)}"
GAME_URL="${GAME_URL:-https://dome-gardens-746892433042.us-west1.run.app}"
# Blake's Alibaba workspace endpoint (Dome Gardens "Neighbor" workspace,
# us-east-1). Override LLM_URL/LLM_MODEL to point elsewhere.
LLM_URL="${LLM_URL:-https://ws-k7dpinypkvsd37t4.us-east-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions}"
LLM_MODEL="${LLM_MODEL:-qwen-flash}" # lowest-cost flash tier; qwen-plus/qwen4-max for more brain
NICKNAME="${NICKNAME:-Willow}"

: "${LLM_API_KEY:?set LLM_API_KEY to your Alibaba/DashScope API token}"

gcloud config set project "$PROJECT" >/dev/null

# One-time: Artifact Registry repo + docker auth (idempotent).
gcloud artifacts repositories describe "$REPO" --location="$REGION" >/dev/null 2>&1 || \
  gcloud artifacts repositories create "$REPO" --repository-format=docker --location="$REGION" >/dev/null
gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet >/dev/null

echo "==> building ${REGISTRY}/neighbor:${TAG}"
docker build -f Dockerfile.neighbor -t "${REGISTRY}/neighbor:${TAG}" .
echo "==> pushing"
docker push "${REGISTRY}/neighbor:${TAG}" >/dev/null

echo "==> deploying ${SERVICE}"
# NOTE: the key lands in the service env config (visible to project
# maintainers). Secret Manager is the proper long-term home.
gcloud run deploy "$SERVICE" \
  --image "${REGISTRY}/neighbor:${TAG}" \
  --region "$REGION" \
  --no-allow-unauthenticated \
  --min-instances 1 --max-instances 1 \
  --memory 256Mi --cpu 1 \
  --set-env-vars "GAME_URL=${GAME_URL},LLM_URL=${LLM_URL},LLM_MODEL=${LLM_MODEL},NICKNAME=${NICKNAME},LOOP_MS=15000,LLM_API_KEY=${LLM_API_KEY}"

echo "==> deployed. Watch it join:"
echo "    gcloud run services logs read ${SERVICE} --region ${REGION} --limit 20"