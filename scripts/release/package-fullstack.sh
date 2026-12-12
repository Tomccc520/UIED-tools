#!/usr/bin/env bash

set -euo pipefail

# @copyright Tomda (https://www.tomda.top)
# @copyright UIED技术团队 (https://fsuied.com)
# @author UIED技术团队
# @createDate 2026-08-22

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
VERSION="${RELEASE_VERSION:-$(node -p "require('${ROOT_DIR}/package.json').version")}"
OUTPUT_DIR="${ROOT_DIR}/output"
RELEASE_NAME="uiedtool-${VERSION}"
DEPLOY_DOC="${ROOT_DIR}/docs/uiedtool-${VERSION}-baota-deploy.md"
SOURCE_COMMIT="$(git -C "${ROOT_DIR}" rev-parse HEAD)"
SOURCE_REVISION="$(git -C "${ROOT_DIR}" rev-parse --short HEAD)"
PRODUCTION_DIR="${OUTPUT_DIR}/production/${RELEASE_NAME}"
STAGING_DIR="${OUTPUT_DIR}/.release-staging"
RELEASE_DIR="${STAGING_DIR}/${RELEASE_NAME}"
RUNTIME_NAME="${RELEASE_NAME}-runtime"
RUNTIME_DIR="${STAGING_DIR}/${RUNTIME_NAME}"
RUNTIME_ARCHIVE_PATH="${PRODUCTION_DIR}/${RUNTIME_NAME}.tar.gz"
BAOTA_BUNDLE_NAME="${RELEASE_NAME}-baota-deploy-${SOURCE_REVISION}"
BAOTA_BUNDLE_DIR="${STAGING_DIR}/${BAOTA_BUNDLE_NAME}"
BAOTA_BUNDLE_PATH="${PRODUCTION_DIR}/${BAOTA_BUNDLE_NAME}.tar.gz"
BACKEND_DIR="${ROOT_DIR}/backend/likeadmin-go"
SERVER_DIR="${BACKEND_DIR}/server"
# 增量包只携带可重复执行的补丁。旧模型全文替换会跨渠道改值，已由 Go 按渠道和模型 ID 兼容。
RELEASE_PATCH_FILES=(
  "20260823_fix_site_brand.sql"
  "20260825_enable_self_use_mode.sql"
  "20260825_fix_changelog_tools_count.sql"
  "20260825_open_source_changelog.sql"
  "20260826_add_ai_provider_models_permission_compatible.sql"
  "20260826_add_operation_advertising_menu_mysql56.sql"
  "20260826_restore_uied_tools_brand.sql"
  "20260828_add_nine_patch_tool.sql"
  "20260828_merge_hot_tools_into_advertising.sql"
)

# 函数说明：确认发布所需的前端和管理端产物已经完成生产构建。
require_build_artifacts() {
  local required_paths=(
    "${ROOT_DIR}/dist/index.html"
    "${ROOT_DIR}/dist/_prerender/manifest.json"
    "${ROOT_DIR}/dist/frontend-route-allowlist.conf"
    "${ROOT_DIR}/dist/sitemap.xml"
    "${BACKEND_DIR}/admin/dist/index.html"
    "${BACKEND_DIR}/sql/install.sql"
  )

  for required_path in "${required_paths[@]}"; do
    if [[ ! -f "${required_path}" ]]; then
      printf "缺少发布产物: %s\n" "${required_path}" >&2
      return 1
    fi
  done

  node --input-type=module - "${ROOT_DIR}" "${VERSION}" <<'NODE' || return 1
import fs from 'node:fs'
import path from 'node:path'
const [, , root, version] = process.argv
const dist = path.join(root, 'dist')
const routes = JSON.parse(fs.readFileSync(path.join(root, 'src/config/prerender-routes.json'), 'utf8'))
const manifest = JSON.parse(fs.readFileSync(path.join(dist, '_prerender/manifest.json'), 'utf8'))
const allowlist = fs.readFileSync(path.join(dist, 'frontend-route-allowlist.conf'), 'utf8')
const adminHtml = fs.readFileSync(path.join(root, 'backend/likeadmin-go/admin/dist/index.html'), 'utf8')
const adminVersion = adminHtml.match(/<meta name="uied-release" content="([^"]+)"/)?.[1]
if (version !== manifest.appVersion || version !== adminVersion) {
  throw new Error(`构建版本不一致：目标 ${version}，主站 ${manifest.appVersion}，管理端 ${adminVersion || '未知'}。请重新构建。`)
}
const requiredSnapshots = [...allowlist.matchAll(/try_files (\/_prerender\S+\.html) =404;/g)]
if (manifest.schemaVersion !== 2 || !requiredSnapshots.length ||
    routes.some((route) => !manifest.routes.some((snapshot) => snapshot.path === route.path)) ||
    requiredSnapshots.some(([, file]) => !fs.existsSync(path.join(dist, file)))) {
  throw new Error('前台首次响应文件不完整，请重新构建主站')
}
NODE

  if [[ ! -f "${DEPLOY_DOC}" ]]; then
    printf "缺少当前版本部署文档: %s\n" "${DEPLOY_DOC}" >&2
    return 1
  fi
}

# 函数说明：为 CentOS 7 服务器构建无 CGO 依赖的 Linux amd64 Go API。
build_server_binary() {
  mkdir -p "${RELEASE_DIR}/server"
  (
    cd "${SERVER_DIR}"
    CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
      go build -buildvcs=false -trimpath -ldflags='-s -w' -o "${RELEASE_DIR}/server/uiedtool-api" .
  )
}

# 函数说明：记录根仓提交和实际 API 文件哈希，避免嵌套 Git 仓库产生错误的构建来源标记。
write_release_info() {
  node - "${VERSION}" "${SOURCE_COMMIT}" "${RELEASE_DIR}" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const [version, sourceRevision, releaseDir] = process.argv.slice(2)
const binary = fs.readFileSync(path.join(releaseDir, 'server/uiedtool-api'))
const releaseInfo = {
  version,
  sourceRevision,
  generatedAt: new Date().toISOString(),
  apiSha256: crypto.createHash('sha256').update(binary).digest('hex'),
  apiTarget: 'linux/amd64',
  cgoEnabled: false,
  scope: ['site', 'admin', 'go-api']
}
fs.writeFileSync(path.join(releaseDir, 'RELEASE-INFO.json'), `${JSON.stringify(releaseInfo, null, 2)}\n`)
NODE
}

# 函数说明：组装主站、管理端、服务配置、数据库和部署文档。
assemble_release_files() {
  mkdir -p \
    "${RELEASE_DIR}/web" \
    "${RELEASE_DIR}/admin" \
    "${RELEASE_DIR}/server/static" \
    "${RELEASE_DIR}/nginx" \
    "${RELEASE_DIR}/sql" \
    "${RELEASE_DIR}/docs"

  cp -R "${ROOT_DIR}/dist/." "${RELEASE_DIR}/web/"
  cp -R "${BACKEND_DIR}/admin/dist/." "${RELEASE_DIR}/admin/"
  cp -R "${SERVER_DIR}/static/." "${RELEASE_DIR}/server/static/"
  cp "${ROOT_DIR}/deploy/env/uiedtool-api.env.example" "${RELEASE_DIR}/server/.env.example"
  cp "${ROOT_DIR}/deploy/systemd/uiedtool-api.service" "${RELEASE_DIR}/server/uiedtool-api.service"
  cp "${ROOT_DIR}/deploy/nginx/uiedtool.com.fullstack.locations.conf" "${RELEASE_DIR}/nginx/"
  cp "${BACKEND_DIR}/sql/install.sql" "${RELEASE_DIR}/sql/"
  cp "${DEPLOY_DOC}" "${RELEASE_DIR}/docs/DEPLOY.md"
}

# 函数说明：记录每个发布文件的 SHA-256，便于上传后验证完整性。
write_release_manifest() {
  (
    cd "${RELEASE_DIR}"
    {
      printf "UIED-Tools %s 全栈发布包\n" "${VERSION}"
      printf "源码提交: %s\n" "${SOURCE_COMMIT}"
      printf "生成时间: %s\n" "$(date '+%Y-%m-%d %H:%M:%S %z')"
      printf "发布范围: 主站静态前端、/admin 管理端、Go API；数据库补丁需显式执行 --apply-db-patches\n"
      printf "暂不包含: AI 简历 Next.js 服务、抠图独立代理服务\n\n"
      find . -type f ! -name 'RELEASE-MANIFEST.txt' ! -name '.DS_Store' -print0 \
        | sort -z \
        | xargs -0 shasum -a 256
    } > RELEASE-MANIFEST.txt
  )
}

# 函数说明：清理 macOS 扩展属性和隐藏资源文件，避免 Linux 解压时出现 LIBARCHIVE.xattr 警告。
clean_macos_metadata() {
  local target_dir="$1"

  find "${target_dir}" -type f \( -name '.DS_Store' -o -name '._*' \) -delete
  if command -v xattr >/dev/null 2>&1; then
    xattr -cr "${target_dir}"
  fi
}

# 函数说明：将增量补丁的有序名称和摘要绑定到当前运行包，空清单表示本次没有增量 SQL。
write_database_patch_manifest() {
  (
    cd "${BACKEND_DIR}/sql/patches"
    if (( ${#RELEASE_PATCH_FILES[@]} > 0 )); then
      shasum -a 256 "${RELEASE_PATCH_FILES[@]}"
    fi
  ) > "${RUNTIME_DIR}/DATABASE-PATCHES.sha256"
}

# 函数说明：运行包包含主站、管理端、Go API、路由配置和增量补丁摘要，不携带 SQL 正文。
create_runtime_archive() {
  rm -rf "${RUNTIME_DIR}"
  mkdir -p \
    "${RUNTIME_DIR}/frontend/site" \
    "${RUNTIME_DIR}/frontend/admin" \
    "${RUNTIME_DIR}/backend/static" \
    "${RUNTIME_DIR}/nginx"

  cp -R "${RELEASE_DIR}/web/." "${RUNTIME_DIR}/frontend/site/"
  cp -R "${RELEASE_DIR}/admin/." "${RUNTIME_DIR}/frontend/admin/"
  cp -R "${RELEASE_DIR}/server/static/." "${RUNTIME_DIR}/backend/static/"
  cp "${RELEASE_DIR}/server/uiedtool-api" "${RUNTIME_DIR}/backend/"
  cp "${RELEASE_DIR}/server/.env.example" "${RUNTIME_DIR}/backend/"
  cp "${RELEASE_DIR}/nginx/uiedtool.com.fullstack.locations.conf" "${RUNTIME_DIR}/nginx/"
  cp "${RELEASE_DIR}/RELEASE-INFO.json" "${RUNTIME_DIR}/"
  write_database_patch_manifest

  clean_macos_metadata "${RUNTIME_DIR}"
  rm -f "${RUNTIME_ARCHIVE_PATH}" "${RUNTIME_ARCHIVE_PATH}.sha256"
  COPYFILE_DISABLE=1 tar \
    --format ustar \
    --exclude='.DS_Store' \
    -czf "${RUNTIME_ARCHIVE_PATH}" \
    -C "${STAGING_DIR}" \
    "${RUNTIME_NAME}"
  (
    cd "$(dirname "${RUNTIME_ARCHIVE_PATH}")"
    shasum -a 256 "$(basename "${RUNTIME_ARCHIVE_PATH}")" \
      > "$(basename "${RUNTIME_ARCHIVE_PATH}").sha256"
  )

  printf "精简运行包: %s\n" "${RUNTIME_ARCHIVE_PATH}"
  cat "${RUNTIME_ARCHIVE_PATH}.sha256"
}

# 函数说明：按统一发布清单复制存量数据库增量补丁，避免正式目录与宝塔包出现补丁遗漏。
copy_release_database_patches() {
  local target_dir="$1"
  local patch_name

  # macOS 自带的 Bash 3 在 set -u 下无法展开空数组，无补丁时无需复制。
  if (( ${#RELEASE_PATCH_FILES[@]} == 0 )); then
    return 0
  fi
  for patch_name in "${RELEASE_PATCH_FILES[@]}"; do
    cp "${BACKEND_DIR}/sql/patches/${patch_name}" "${target_dir}/"
  done
}

# 函数说明：将运行包和部署配置收口到同一版本目录，避免本地发布文件分散。
assemble_production_resources() {
  cp "${RELEASE_DIR}/RELEASE-INFO.json" "${PRODUCTION_DIR}/"
  cp "${RELEASE_DIR}/RELEASE-MANIFEST.txt" "${PRODUCTION_DIR}/"
  cp "${BACKEND_DIR}/sql/install.sql" "${PRODUCTION_DIR}/"
  copy_release_database_patches "${PRODUCTION_DIR}"
  cp "${ROOT_DIR}/deploy/env/uiedtool-api.env.example" "${PRODUCTION_DIR}/"
  cp "${ROOT_DIR}/deploy/nginx/uiedtool.com.fullstack.locations.conf" "${PRODUCTION_DIR}/"
  cp "${ROOT_DIR}/deploy/systemd/uiedtool-api.service" "${PRODUCTION_DIR}/"
  cp "${ROOT_DIR}/scripts/release/deploy-update.sh" "${PRODUCTION_DIR}/"
  chmod 755 "${PRODUCTION_DIR}/deploy-update.sh"
  cp "${DEPLOY_DOC}" "${PRODUCTION_DIR}/DEPLOY.md"
  clean_macos_metadata "${PRODUCTION_DIR}"
}

# 函数说明：生成宝塔单文件上传包，解压后可直接执行一键升级脚本。
create_baota_bundle() {
  mkdir -p "${BAOTA_BUNDLE_DIR}"
  cp "${RUNTIME_ARCHIVE_PATH}" "${BAOTA_BUNDLE_DIR}/"
  cp "${RUNTIME_ARCHIVE_PATH}.sha256" "${BAOTA_BUNDLE_DIR}/"
  cp "${PRODUCTION_DIR}/RELEASE-INFO.json" "${BAOTA_BUNDLE_DIR}/"
  copy_release_database_patches "${BAOTA_BUNDLE_DIR}"
  cp "${PRODUCTION_DIR}/deploy-update.sh" "${BAOTA_BUNDLE_DIR}/"
  chmod 755 "${BAOTA_BUNDLE_DIR}/deploy-update.sh"
  clean_macos_metadata "${BAOTA_BUNDLE_DIR}"

  COPYFILE_DISABLE=1 tar \
    --format ustar \
    --exclude='.DS_Store' \
    -czf "${BAOTA_BUNDLE_PATH}" \
    -C "${STAGING_DIR}" \
    "${BAOTA_BUNDLE_NAME}"

  (
    cd "${PRODUCTION_DIR}"
    shasum -a 256 "$(basename "${BAOTA_BUNDLE_PATH}")" \
      > "$(basename "${BAOTA_BUNDLE_PATH}").sha256"
  )

  printf "宝塔一键部署包: %s\n" "${BAOTA_BUNDLE_PATH}"
}

# 函数说明：清理旧版脚本散落在 output 根目录的同版本发布文件，保留测试截图等其他输出。
cleanup_legacy_release_outputs() {
  rm -rf "${OUTPUT_DIR}/${RELEASE_NAME}" "${OUTPUT_DIR}/${RUNTIME_NAME}"
  rm -f \
    "${OUTPUT_DIR}/${RELEASE_NAME}-fullstack.tar.gz" \
    "${OUTPUT_DIR}/${RELEASE_NAME}-fullstack.tar.gz.sha256" \
    "${OUTPUT_DIR}/${RUNTIME_NAME}.tar.gz" \
    "${OUTPUT_DIR}/${RUNTIME_NAME}.tar.gz.sha256"
}

# 函数说明：执行完整发布包组装流程。
main() {
  require_build_artifacts
  rm -rf "${PRODUCTION_DIR}" "${STAGING_DIR}"
  mkdir -p "${PRODUCTION_DIR}"
  build_server_binary
  assemble_release_files
  write_release_info
  write_release_manifest
  create_runtime_archive
  assemble_production_resources
  create_baota_bundle
  cleanup_legacy_release_outputs
  rm -rf "${STAGING_DIR}"
  printf "本地正式发布目录: %s\n" "${PRODUCTION_DIR}"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
