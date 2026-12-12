#!/usr/bin/env bash

set -euo pipefail

# @copyright Tomda (https://www.tomda.top)
# @copyright UIED技术团队 (https://fsuied.com)
# @author UIED技术团队
# @createDate 2026-08-23

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SITE_ROOT="${UIEDTOOL_SITE_ROOT:-/www/wwwroot/uiedtool.com}"
APP_ROOT="${SITE_ROOT}/app"
PUBLIC_DIR="${SITE_ROOT}/public"
CONTAINER_NAME="${UIEDTOOL_CONTAINER_NAME:-uiedtool-api-v301-live}"
CONTAINER_IMAGE="${UIEDTOOL_CONTAINER_IMAGE:-node:20}"
CONTAINER_ENV="${APP_ROOT}/shared/.env.container"
RUNTIME_ARCHIVE="$(find "${SCRIPT_DIR}" -maxdepth 1 -type f -name 'uiedtool-*-runtime.tar.gz' | sort | head -n 1)"
APPLY_DB_PATCHES="${UIEDTOOL_APPLY_DB_PATCHES:-0}"
NGINX_BIN="${UIEDTOOL_NGINX_BIN:-/www/server/nginx/sbin/nginx}"
NGINX_EXTENSION_FILE="${UIEDTOOL_NGINX_EXTENSION_FILE:-/www/server/panel/vhost/nginx/extension/uiedtool.com/uiedtool-fullstack.conf}"

DB_USER=""
DB_PASSWORD=""
DB_HOST=""
DB_PORT=""
DB_NAME=""

# 函数说明：输出部署阶段信息，便于在宝塔终端快速定位进度。
log_step() {
  printf '\n[%s] %s\n' "$(date '+%H:%M:%S')" "$1"
}

# 函数说明：检查部署依赖与固定目录，避免误操作其他站点。
check_requirements() {
  local required_commands=(tar rsync docker curl mysql sha1sum sha256sum)
  local command_name

  if [[ "${APPLY_DB_PATCHES}" == "1" ]]; then
    required_commands+=(mysqldump)
  fi
  [[ "${APPLY_DB_PATCHES}" == "0" || "${APPLY_DB_PATCHES}" == "1" ]] || {
    printf 'UIEDTOOL_APPLY_DB_PATCHES 只能设置为 0 或 1\n' >&2
    return 1
  }

  [[ -n "${RUNTIME_ARCHIVE}" && -f "${RUNTIME_ARCHIVE}" ]] || {
    printf '未找到 uiedtool 运行包\n' >&2
    return 1
  }
  [[ -f "${RUNTIME_ARCHIVE}.sha256" ]] || {
    printf '缺少运行包校验文件\n' >&2
    return 1
  }
  [[ -f "${APP_ROOT}/shared/.env" ]] || {
    printf '缺少生产环境配置: %s\n' "${APP_ROOT}/shared/.env" >&2
    return 1
  }
  [[ -d "${PUBLIC_DIR}" ]] || {
    printf '缺少站点公开目录: %s\n' "${PUBLIC_DIR}" >&2
    return 1
  }

  for command_name in "${required_commands[@]}"; do
    command -v "${command_name}" >/dev/null 2>&1 || {
      printf '缺少命令: %s\n' "${command_name}" >&2
      return 1
    }
  done

  [[ -x "${NGINX_BIN}" ]] || {
    printf '未找到 Nginx 可执行文件: %s\n' "${NGINX_BIN}" >&2
    return 1
  }
  # 先确认已有配置可用，避免发布中途才发现其他站点的历史配置错误。
  "${NGINX_BIN}" -t
}

# 函数说明：备份当前托管的 Nginx 扩展文件，并记录首次部署时文件不存在的状态。
# 参数：backup_dir 本次版本的备份目录。
backup_nginx_config() {
  local backup_dir="$1"
  if [[ -f "${NGINX_EXTENSION_FILE}" ]]; then
    cp -p "${NGINX_EXTENSION_FILE}" "${backup_dir}/nginx-extension.conf" || return 1
    printf '1\n' > "${backup_dir}/nginx-extension.existed"
  else
    printf '0\n' > "${backup_dir}/nginx-extension.existed"
  fi
}

# 函数说明：恢复升级前的扩展配置；首次安装失败时删除本轮新建文件，不遗留无效 include。
# 参数：backup_dir 本次版本的备份目录。
restore_nginx_config() {
  local backup_dir="$1"
  [[ -f "${backup_dir}/nginx-extension.existed" ]] || return 0
  if [[ "$(cat "${backup_dir}/nginx-extension.existed")" == "1" ]]; then
    cp -p "${backup_dir}/nginx-extension.conf" "${NGINX_EXTENSION_FILE}"
  else
    rm -f "${NGINX_EXTENSION_FILE}"
  fi
}

# 函数说明：安装新版本路由与 SEO 配置，只有通过完整 Nginx 校验后才 reload。
# 参数：release_dir 已切换为 current 的发布目录；失败时由发布流程恢复旧版本及配置。
publish_nginx_config() {
  local release_dir="$1"
  mkdir -p "$(dirname "${NGINX_EXTENSION_FILE}")" || return 1
  cp "${release_dir}/nginx/uiedtool.com.fullstack.locations.conf" "${NGINX_EXTENSION_FILE}" || return 1
  "${NGINX_BIN}" -t || return 1
  "${NGINX_BIN}" -s reload
}

# 函数说明：发布静态文件，逐步返回失败，让调用方能在复制或权限设置中断时恢复备份。
# 参数：release_dir 本次已解压并校验的发布目录。
publish_frontend_files() {
  local release_dir="$1"
  ln -sfn "${release_dir}" "${APP_ROOT}/current" || return 1
  rsync -a --delete \
    --exclude='.well-known/' \
    --exclude='admin/' \
    "${release_dir}/frontend/site/" \
    "${PUBLIC_DIR}/" || return 1
  rsync -a --delete \
    "${release_dir}/frontend/admin/" \
    "${PUBLIC_DIR}/admin/" || return 1
  chown -R www:www "${PUBLIC_DIR}" "${APP_ROOT}/shared/uploads" || return 1
  chown www:www "${APP_ROOT}/shared/.env" || return 1
  chmod 640 "${APP_ROOT}/shared/.env"
}

# 函数说明：解析宝塔升级参数，默认仅发布代码，只有显式参数才执行数据库补丁。
parse_arguments() {
  local argument
  for argument in "$@"; do
    case "${argument}" in
      --apply-db-patches)
        APPLY_DB_PATCHES="1"
        ;;
      --code-only)
        APPLY_DB_PATCHES="0"
        ;;
      -h|--help)
        printf '用法: bash deploy-update.sh [--code-only|--apply-db-patches]\n'
        printf '默认模式: 更新主站、管理端、Go API 和 Nginx 路由配置，不执行数据库补丁。\n'
        printf '数据库模式: 先备份数据库，再按 la_system_upgrade_log 跳过已成功补丁。\n'
        exit 0
        ;;
      *)
        printf '未知参数: %s\n' "${argument}" >&2
        printf '用法: bash deploy-update.sh [--code-only|--apply-db-patches]\n' >&2
        return 1
        ;;
    esac
  done
}

# 函数说明：从现有 DATABASE_URL 解析数据库连接，供备份、补丁和升级日志共用。
load_database_connection() {
  local database_url credentials host_port

  database_url="$(sed -n 's/^DATABASE_URL=//p' "${APP_ROOT}/shared/.env" | head -n 1)"
  database_url="${database_url#\'}"
  database_url="${database_url%\'}"
  database_url="${database_url#\"}"
  database_url="${database_url%\"}"
  [[ -n "${database_url}" ]] || {
    printf '无法从 .env 读取 DATABASE_URL\n' >&2
    return 1
  }

  credentials="${database_url%%@tcp(*}"
  host_port="${database_url#*@tcp(}"
  host_port="${host_port%%)*}"
  DB_USER="${credentials%%:*}"
  DB_PASSWORD="${credentials#*:}"
  DB_HOST="${host_port%%:*}"
  DB_PORT="${host_port##*:}"
  DB_NAME="${database_url#*)/}"
  DB_NAME="${DB_NAME%%\?*}"
  [[ -n "${DB_USER}" && -n "${DB_HOST}" && -n "${DB_PORT}" && -n "${DB_NAME}" ]] || {
    printf 'DATABASE_URL 格式不正确，无法解析数据库连接\n' >&2
    return 1
  }
}

# 函数说明：执行数据库备份，只有显式执行补丁时才会调用，避免普通代码发布增加数据库负担。
backup_database() {
  local backup_file="$1"
  load_database_connection || return 1
  printf '导出数据库备份: %s\n' "${backup_file}"
  MYSQL_PWD="${DB_PASSWORD}" mysqldump \
    --single-transaction \
    --routines \
    --triggers \
    --events \
    --default-character-set=utf8mb4 \
    -u "${DB_USER}" \
    -h "${DB_HOST}" \
    -P "${DB_PORT}" \
    "${DB_NAME}" | gzip > "${backup_file}"
}

# 函数说明：执行单条数据库查询，统一使用当前生产环境连接参数。
database_query() {
  local sql="$1"
  MYSQL_PWD="${DB_PASSWORD}" mysql \
    --default-character-set=utf8mb4 \
    -Nse "${sql}" \
    -u "${DB_USER}" \
    -h "${DB_HOST}" \
    -P "${DB_PORT}" \
    "${DB_NAME}"
}

# 函数说明：创建升级日志表，用于记录补丁文件哈希并跳过已成功执行的补丁。
ensure_upgrade_log_table() {
  database_query "CREATE TABLE IF NOT EXISTS la_system_upgrade_log (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    patch_key VARCHAR(255) NOT NULL,
    patch_type VARCHAR(32) NOT NULL DEFAULT '',
    file_name VARCHAR(255) NOT NULL DEFAULT '',
    file_path VARCHAR(500) NOT NULL DEFAULT '',
    sha1 VARCHAR(64) NOT NULL DEFAULT '',
    status VARCHAR(32) NOT NULL DEFAULT 'success',
    remark VARCHAR(500) NOT NULL DEFAULT '',
    applied_at BIGINT NOT NULL DEFAULT 0,
    create_time BIGINT NOT NULL DEFAULT 0,
    update_time BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_patch_key (patch_key)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;"
}

# 函数说明：转义升级日志 SQL 字符串，避免文件名或备注破坏查询语法。
escape_sql_value() {
  printf "%s" "$1" | sed "s/'/''/g"
}

# 函数说明：记录补丁执行结果，便于后续升级跳过成功补丁并追溯发布时间。
record_patch_status() {
  local patch_key="$1"
  local patch_name="$2"
  local patch_sha1="$3"
  local now_ts
  now_ts="$(date +%s)"
  database_query "INSERT INTO la_system_upgrade_log
    (patch_key, patch_type, file_name, file_path, sha1, status, remark, applied_at, create_time, update_time)
    VALUES ('$(escape_sql_value "${patch_key}")', 'patch', '$(escape_sql_value "${patch_name}")', '$(escape_sql_value "${patch_name}")', '$(escape_sql_value "${patch_sha1}")', 'success', 'baota_deploy', ${now_ts}, ${now_ts}, ${now_ts})
    ON DUPLICATE KEY UPDATE sha1=VALUES(sha1), status='success', remark='baota_deploy', applied_at=VALUES(applied_at), update_time=VALUES(update_time);"
}

# 函数说明：读取升级记录，成功的空结果表示未执行。查询出错时禁止猜测并重放补丁。
get_patch_record() {
  local patch_key="$1"
  database_query "SELECT CONCAT(COALESCE(status,''), '|', COALESCE(sha1,'')) FROM la_system_upgrade_log WHERE patch_key='$(escape_sql_value "${patch_key}")' LIMIT 1;"
}

# 函数说明：先隔离并校验本次运行包列出的全部增量文件，再执行备份和迁移。禁止扫描目录执行安装脚本。
apply_database_patches() {
  local manifest="$1" backup_dir="$2" patch_dir line previous=""
  local patch_file patch_name patch_key patch_sha1 patch_record
  local pattern='^[0-9a-f]{64}  ([0-9]{8}_[a-z0-9_]+\.sql)$'
  local LC_ALL=C
  local patch_names=()
  if [[ ! -f "${manifest}" || -L "${manifest}" || ! -r "${manifest}" ]]; then
    printf '运行包缺少有效的数据库增量清单，未执行数据库变更。\n' >&2
    return 1
  fi
  while IFS= read -r line || [[ -n "${line}" ]]; do
    if [[ ! "${line}" =~ ${pattern} ]]; then
      printf '增量补丁清单格式错误，未执行数据库变更。\n' >&2
      return 1
    fi
    patch_name="${BASH_REMATCH[1]}"
    patch_file="${SCRIPT_DIR}/${patch_name}"
    if [[ ! "${previous}" < "${patch_name}" || "${patch_name}" == "20260825_refresh_siliconflow_models.sql" ||
          ! -f "${patch_file}" || -L "${patch_file}" ]]; then
      printf '增量补丁缺失、不可用或顺序错误: %s\n' "${patch_name}" >&2
      return 1
    fi
    patch_names+=("${patch_name}")
    previous="${patch_name}"
  done < "${manifest}" || return 1
  if (( ${#patch_names[@]} == 0 )); then
    return 0
  fi
  # 备份期间原目录可能被再次解压。只执行已核对过的同一份副本。
  patch_dir="$(mktemp -d "${backup_dir}/patches.XXXXXX")" || return 1
  for patch_name in "${patch_names[@]}"; do
    cp "${SCRIPT_DIR}/${patch_name}" "${patch_dir}/" || return 1
  done
  (cd "${patch_dir}" && sha256sum -c -) < "${manifest}" || return 1
  backup_database "${backup_dir}/database.sql.gz" || return 1
  ensure_upgrade_log_table || return 1
  for patch_name in "${patch_names[@]}"; do
    patch_file="${patch_dir}/${patch_name}"
    patch_key="patch:${patch_name}"
    patch_sha1="$(sha1sum < "${patch_file}" | awk '{print $1}')" || return 1
    patch_record="$(get_patch_record "${patch_key}")" || return 1
    if [[ "${patch_record}" == "success|${patch_sha1}" ]]; then
      printf '跳过已成功补丁: %s\n' "${patch_name}"
      continue
    fi
    if [[ -n "${patch_record}" ]]; then
      printf '补丁内容已变化，重新执行: %s\n' "${patch_name}"
    else
      printf '执行数据库补丁: %s\n' "${patch_name}"
    fi
    MYSQL_PWD="${DB_PASSWORD}" mysql \
      --default-character-set=utf8mb4 \
      -u "${DB_USER}" \
      -h "${DB_HOST}" \
      -P "${DB_PORT}" \
      "${DB_NAME}" < "${patch_file}" || return 1
    record_patch_status "${patch_key}" "${patch_name}" "${patch_sha1}" || return 1
  done
}

# 函数说明：按固定配置重建 UIED-Tools API 容器，不会操作其他 Docker 项目。
start_api_container() {
  local attempt

  cp "${APP_ROOT}/shared/.env" "${CONTAINER_ENV}" || return 1
  sed -i "s#^UPLOAD_DIRECTORY=.*#UPLOAD_DIRECTORY='/app/uploads/'#" "${CONTAINER_ENV}" || return 1
  chown www:www "${CONTAINER_ENV}" || return 1
  chmod 640 "${CONTAINER_ENV}" || return 1

  if docker container inspect "${CONTAINER_NAME}" >/dev/null 2>&1; then
    docker update --restart=no "${CONTAINER_NAME}" >/dev/null || return 1
    docker stop --time 10 "${CONTAINER_NAME}" >/dev/null 2>&1 || true
    docker rm -f "${CONTAINER_NAME}" >/dev/null || return 1
  fi

  for attempt in $(seq 1 10); do
    if ! docker container inspect "${CONTAINER_NAME}" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  if docker container inspect "${CONTAINER_NAME}" >/dev/null 2>&1; then
    printf '容器名称未释放: %s\n' "${CONTAINER_NAME}" >&2
    return 1
  fi

  docker run -d \
    --name "${CONTAINER_NAME}" \
    --restart unless-stopped \
    --network host \
    --pull never \
    --user 1001:1001 \
    --workdir /app/backend \
    -v "${APP_ROOT}/current/backend:/app/backend:ro" \
    -v "${CONTAINER_ENV}:/app/config/uiedtool.env:ro" \
    -v "${APP_ROOT}/shared/uploads:/app/uploads" \
    --entrypoint /app/backend/uiedtool-api \
    "${CONTAINER_IMAGE}" \
    -c /app/config/uiedtool.env >/dev/null
}

# 函数说明：轮询 Go API 健康接口，给容器留出启动时间。
wait_for_health() {
  local attempt
  for attempt in $(seq 1 15); do
    if curl -fsS http://127.0.0.1:8003/health >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

# 函数说明：输出正式环境当前管理端资源和 API 二进制指纹，便于确认新版本确实完成切换。
print_release_fingerprint() {
  local admin_asset api_sha

  admin_asset="$(grep -o 'assets/index\.[a-f0-9]*\.js' "${PUBLIC_DIR}/admin/index.html" | head -n 1 || true)"
  api_sha="$(sha256sum "${APP_ROOT}/current/backend/uiedtool-api" | awk '{print $1}')"
  printf '管理端资源: %s\n' "${admin_asset:-未识别}"
  printf 'API 二进制 SHA256: %s\n' "${api_sha}"
}

# 函数说明：发布失败时恢复上一版本、静态文件、API 和路由配置，避免保留半发布状态。
rollback_release() {
  local previous_release="$1"
  local backup_dir="$2"

  # 没有历史 release 时也恢复原公开文件与配置，并明确提示 API 无法自动切回。
  restore_nginx_config "${backup_dir}" || return 1
  tar -xzf "${backup_dir}/public.tar.gz" -C "${SITE_ROOT}" || return 1
  chown -R www:www "${PUBLIC_DIR}" || return 1
  if [[ -z "${previous_release}" || ! -d "${previous_release}" ]]; then
    printf '没有可切回的历史 release，已恢复原公开文件与 Nginx 配置，请人工核对 API 状态。\n' >&2
    return 1
  fi
  printf '新版本发布失败，正在回滚到: %s\n' "${previous_release}" >&2
  ln -sfn "${previous_release}" "${APP_ROOT}/current" || return 1
  start_api_container || return 1
  "${NGINX_BIN}" -t && "${NGINX_BIN}" -s reload || return 1
  if ! wait_for_health; then
    printf '旧版本 API 尚未恢复健康，请检查容器日志；本次发布未完成。\n' >&2
    return 1
  fi
}

# 函数说明：执行校验、备份、解压、可选数据库补丁、静态发布与 API 切换的完整升级。
main() {
  local archive_name version deploy_id release_dir backup_dir previous_release

  parse_arguments "$@"
  check_requirements

  log_step '校验部署包'
  (
    cd "${SCRIPT_DIR}"
    sha256sum -c "$(basename "${RUNTIME_ARCHIVE}.sha256")"
  )

  archive_name="$(basename "${RUNTIME_ARCHIVE}")"
  version="${archive_name#uiedtool-}"
  version="${version%-runtime.tar.gz}"
  deploy_id="${version}-$(date +%Y%m%d-%H%M%S)"
  release_dir="${APP_ROOT}/releases/${deploy_id}"
  backup_dir="${APP_ROOT}/backups/${deploy_id}"
  previous_release="$(readlink -f "${APP_ROOT}/current" 2>/dev/null || true)"

  log_step '备份当前版本'
  mkdir -p "${release_dir}" "${backup_dir}" "${APP_ROOT}/shared/uploads"
  printf '%s\n' "${previous_release}" > "${backup_dir}/previous-release.txt"
  tar -czf "${backup_dir}/public.tar.gz" -C "${SITE_ROOT}" public
  backup_nginx_config "${backup_dir}"
  docker inspect "${CONTAINER_NAME}" > "${backup_dir}/docker-inspect.json" 2>/dev/null || true

  log_step '解压新版本'
  tar -xzf "${RUNTIME_ARCHIVE}" -C "${release_dir}" --strip-components=1
  test -x "${release_dir}/backend/uiedtool-api"
  test -f "${release_dir}/frontend/site/index.html"
  test -f "${release_dir}/frontend/admin/index.html"
  test -f "${release_dir}/frontend/site/404.html"
  test -f "${release_dir}/frontend/site/frontend-route-allowlist.conf"
  test -f "${release_dir}/nginx/uiedtool.com.fullstack.locations.conf"
  chmod 755 "${release_dir}/backend/uiedtool-api"

  log_step '数据库变更策略'
  if [[ "${APPLY_DB_PATCHES}" == "1" ]]; then
    apply_database_patches "${release_dir}/DATABASE-PATCHES.sha256" "${backup_dir}"
  else
    printf '默认代码发布模式：跳过数据库补丁。\n'
    printf '如需执行数据库迁移，请使用: bash deploy-update.sh --apply-db-patches\n'
  fi

  log_step '发布主站和管理端'
  if ! publish_frontend_files "${release_dir}"; then
    printf '静态文件发布失败，开始恢复上一版本。\n' >&2
    rollback_release "${previous_release}" "${backup_dir}"
    return 1
  fi

  log_step '切换 Go API'
  if ! start_api_container || ! wait_for_health; then
    docker logs --tail 80 "${CONTAINER_NAME}" >&2 || true
    rollback_release "${previous_release}" "${backup_dir}"
    return 1
  fi

  log_step '发布路由与 SEO 配置'
  if ! publish_nginx_config "${release_dir}"; then
    printf 'Nginx 配置发布失败，开始恢复上一版本。\n' >&2
    rollback_release "${previous_release}" "${backup_dir}"
    return 1
  fi

  log_step '部署完成'
  curl -fsS http://127.0.0.1:8003/health
  printf '\n'
  print_release_fingerprint
  printf '\n当前版本: %s\n' "$(readlink -f "${APP_ROOT}/current")"
  printf '备份目录: %s\n' "${backup_dir}"
  printf '验收地址: https://uiedtool.com/  https://uiedtool.com/admin/\n'
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
