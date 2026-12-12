#!/usr/bin/env bash
# @copyright Tomda (https://www.tomda.top)
# @copyright UIED技术团队 (https://fsuied.com)
# @author UIED技术团队
# @createDate 2026-12-12

# 函数说明：仅认可工作目录为本仓或子目录的正整数 PID，路径缺失时不能按命令行猜测所属项目。
pid_belongs_to_workspace() {
  local pid="$1" cwd
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] || return 1
  cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 || true)"
  [[ "$cwd" == "$ROOT_DIR" || "$cwd" == "$ROOT_DIR/"* ]]
}

# 函数说明：确认 PID 同时属于当前项目并真实监听指定端口，拒绝空端口与不明进程。
workspace_listener() {
  local pid="$1" port="$2"
  [[ "$port" =~ ^[1-9][0-9]*$ ]] && pid_belongs_to_workspace "$pid" &&
    lsof -nP -a -p "$pid" -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
}
