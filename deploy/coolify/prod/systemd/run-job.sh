#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
  giro) service=web; project=${POS_PROD_APP_PROJECT:?} ;;
  month-close) service=db; project=${POS_PROD_DATA_PROJECT:?} ;;
  financial-weekly|financial-monthly|financial-retry) service=web; project=${POS_PROD_APP_PROJECT:?} ;;
  *) printf '%s\n' 'Job produksi tidak dikenal.' >&2; exit 2 ;;
esac

: "${POS_PROD_INGRESS_STATE:?}"
: "${POS_PROD_NETWORK:?}"
: "${STATE_DIRECTORY:?}"
[[ -f "$POS_PROD_INGRESS_STATE/open" ]] || exit 0

job=$1
lock=$job
if [[ "$job" == financial-* ]]; then
  lock=financial
fi
exec 9>"$STATE_DIRECTORY/$lock.lock"
if [[ "$job" == financial-retry ]]; then
  flock -n 9 || exit 0
else
  flock -w 120 9
fi
[[ -f "$POS_PROD_INGRESS_STATE/open" ]] || exit 0

export TZ=Asia/Jakarta
if [[ "$job" == giro || "$job" == month-close ]]; then
  read -r slot wall_clock < <(date '+%F %H%M')
  if [[ "$wall_clock" < 0005 ]]; then
    slot=$(date -d yesterday +%F)
  fi
  stamp="$STATE_DIRECTORY/$job.last-success"
  if [[ -f "$stamp" && $(<"$stamp") == "$slot" ]]; then
    exit 0
  fi
fi

container=$(docker ps --filter "network=$POS_PROD_NETWORK" \
  --filter "label=com.docker.compose.project=$project" \
  --filter "label=com.docker.compose.service=$service" --format '{{.ID}}')
if [[ ! "$container" =~ ^[a-f0-9]{12,64}$ ]]; then
  printf '%s\n' "Diperlukan satu container produksi aktif untuk $service." >&2
  exit 1
fi

if [[ "$service" == web ]]; then
  docker exec -w /opt/pos/runtime "$container" \
    node --env-file=/run/pos-runtime.env scripts/deploy/check-coolify-db.cjs
fi

node_job() {
  docker exec -w /opt/pos/runtime/packages/db \
    -e TSX_TSCONFIG_PATH=/opt/pos/runtime/apps/web/tsconfig.json \
    "$container" node --env-file=/run/pos-runtime.env --import tsx "/opt/pos/runtime/apps/web/features/$1" "${@:2}"
}

case "$job" in
  giro)
    node_job keuangan/run-giro-due.ts
    ;;
  month-close)
    : "${POS_PROD_DATABASE_SYSTEM_ID:?}"
    cutoff=${POS_PROD_INVENTORY_FIRST_CUTOFF:-}
    if [[ ! "$cutoff" =~ ^[0-9]{4}-[0-9]{2}-01$ ]]; then
      printf '%s\n' 'Tanggal cutoff pertama harus berformat YYYY-MM-01.' >&2
      exit 2
    fi
    db_id=$(docker exec "$container" psql -XqAt -w -v ON_ERROR_STOP=1 \
      -U supabase_admin -d postgres -c 'select system_identifier from pg_control_system()')
    if [[ "$db_id" != "$POS_PROD_DATABASE_SYSTEM_ID" ]]; then
      printf '%s\n' 'Identitas database untuk penutupan stok tidak cocok.' >&2
      exit 1
    fi
    result=$(docker exec -i "$container" psql -XqAt -w -v ON_ERROR_STOP=1 \
      -v "first_cutoff=$cutoff" -U supabase_admin -d postgres < "$(dirname "$0")/watch.sql")
    IFS='|' read -r status cutoff_wib <<< "$result"
    case "$status" in
      pending) printf 'Penutupan pertama dijadwalkan pada %s WIB.\n' "$cutoff_wib" ;;
      ok) printf 'Penutupan inventaris %s WIB terverifikasi.\n' "$cutoff_wib" ;;
      *) printf '%s\n' 'Penutupan inventaris memerlukan pemeriksaan.' >&2; exit 1 ;;
    esac
    ;;
  financial-*)
    case "$job" in
      financial-weekly) args=() ;;
      financial-monthly) args=(monthly) ;;
      financial-retry) args=(monthly-retry) ;;
    esac
    set +e
    summary=$(node_job financial-analysis/run-weekly.ts "${args[@]}" 2>/dev/null |
      awk '/^saved=[0-9]+ skipped=[0-9]+ failed=[0-9]+$/ {summary=$0} END {print summary}')
    status=$?
    set -e
    if [[ ! "$summary" =~ ^saved=[0-9]+\ skipped=[0-9]+\ failed=([0-9]+)$ ]]; then
      printf '%s\n' 'saved=0 skipped=0 failed=1'
      exit 1
    fi
    printf '%s\n' "$summary"
    [[ "$status" -eq 0 && ${BASH_REMATCH[1]} -eq 0 ]]
    ;;
esac

if [[ -n "${stamp:-}" ]]; then
  printf '%s\n' "$slot" > "$stamp.tmp"
  mv -f -- "$stamp.tmp" "$stamp"
fi
