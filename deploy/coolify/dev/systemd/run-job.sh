#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
  giro) job=giro; service=web ;;
  month-close) job=month-close; service=db ;;
  *) printf '%s\n' 'Job dev tidak dikenal.' >&2; exit 2 ;;
esac
if [[ "${POS_DEV_NETWORK:-}" != pos-coolify-dev ]]; then
  printf '%s\n' 'Jaringan dev tidak sesuai.' >&2
  exit 2
fi
: "${POS_DEV_GATEWAY_STATE_DIR:?Directory status gateway dev wajib diisi}"
: "${STATE_DIRECTORY:?Directory status job dev wajib tersedia}"
[[ -f "$POS_DEV_GATEWAY_STATE_DIR/open" ]] || exit 0

exec 9>"$STATE_DIRECTORY/$job.lock"
flock -n 9 || exit 0
export TZ=Asia/Jakarta
read -r slot wall_clock < <(date '+%F %H%M')
if [[ "$wall_clock" < 0005 ]]; then
  slot=$(date -d yesterday +%F)
fi
stamp="$STATE_DIRECTORY/$job.last-success"
if [[ -f "$stamp" && $(<"$stamp") == "$slot" ]]; then
  exit 0
fi

containers=$(docker ps --filter "network=$POS_DEV_NETWORK" \
  --filter "label=com.docker.compose.service=$service" --format '{{.ID}}')
if [[ ! "$containers" =~ ^[a-f0-9]{12,64}$ ]]; then
  printf '%s\n' "Harus ada satu container dev aktif untuk $service." >&2
  exit 1
fi

case "$job" in
  giro)
    docker exec -w /opt/pos/runtime/packages/db \
      -e TSX_TSCONFIG_PATH=/opt/pos/runtime/apps/web/tsconfig.json "$containers" \
      node --import tsx /opt/pos/runtime/apps/web/features/keuangan/run-giro-due.ts
    ;;
  month-close)
    cutoff="${POS_DEV_INVENTORY_FIRST_CUTOFF:-}"
    if [[ ! "$cutoff" =~ ^[0-9]{4}-[0-9]{2}-01$ ]]; then
      printf '%s\n' 'Tanggal cutoff pertama harus berformat YYYY-MM-01.' >&2
      exit 2
    fi
    result=$(docker exec -i "$containers" psql -XqAt -v ON_ERROR_STOP=1 \
      -v "first_cutoff=$cutoff" -U postgres -d postgres < "$(dirname "$0")/watch.sql")
    IFS='|' read -r status cutoff_wib <<< "$result"
    case "$status" in
      pending) printf 'Penutupan pertama dijadwalkan pada %s WIB.\n' "$cutoff_wib" ;;
      ok) printf 'Penutupan inventaris %s WIB terverifikasi.\n' "$cutoff_wib" ;;
      *)
        printf 'Penutupan inventaris %s WIB memerlukan pemeriksaan (%s).\n' "$cutoff_wib" "$status" >&2
        exit 1
        ;;
    esac
    ;;
esac

printf '%s\n' "$slot" > "$stamp.tmp"
mv -f -- "$stamp.tmp" "$stamp"
