"""用 Z3 反证 UIED-Tools 的数学模型。仅验证所列模型，源码对应关系由属性测试交叉校验。

运行方式见 docs/performance-and-invariants-3.0.7.md。求解器可放在隔离目录，不参与项目构建。
@copyright Tomda (https://www.tomda.top)
@copyright UIED技术团队 (https://fsuied.com)
@author UIED技术团队
@createDate 2026-12-12
"""
import re
from pathlib import Path

from z3 import And, Bool, Bools, If, Implies, Ints, Not, Or, Reals, Solver, String, Sum, sat, unsat


def prove(name, domain, conclusion):
    """先验证前提有解，再寻找违反结论的输入，反例和超时均以失败退出。"""
    solver = Solver()
    solver.set(timeout=10000)
    solver.add(*domain)
    if solver.check() != sat:
        raise RuntimeError(name + " 前提无解或未判定")
    solver.add(Not(conclusion))
    result = solver.check()
    if result == sat:
        raise AssertionError(name + " 反例 " + str(solver.model()))
    if result != unsat:
        raise RuntimeError(name + " 未判定 " + solver.reason_unknown())
    print("UNSAT", name)


def lookup():
    """证明双索引在任意长度目录上等价于精确优先、同优先级取首项的逐条扫描。"""
    # 前 i 项的首个键和路径命中分别为 key、path，-1 表示无，best 是逐条扫描的候选。
    i, key, path, best, priority = Ints("i key path best priority")
    hit_key, hit_path = Bools("hit_key hit_path")

    def invariant(n, k, p, selected, rank):
        """两份实现对首项位置及优先级必须一致，且命中位置属于已扫描前缀。"""
        return And(k >= -1, p >= -1, k < n, p < n,
                   selected == If(k >= 0, k, p), rank == If(k >= 0, 2, If(p >= 0, 1, 0)))

    prove("目录空前缀", [], invariant(0, -1, -1, -1, 0))
    # 顺序扫描仅遇到严格更好的匹配才替换，索引分别记录首次命中，两者不互相调用。
    rank = If(hit_key, 2, If(hit_path, 1, 0))
    prove("目录归纳步", [i >= 0, invariant(i, key, path, best, priority)],
          invariant(i + 1, If(And(key < 0, hit_key), i, key),
                    If(And(path < 0, hit_path), i, path),
                    If(rank > priority, i, best), If(rank > priority, rank, priority)))


def pdf():
    """证明能容纳文字时，页码矩形的每一点在四种页面旋转下都在可见框内，且逆变换还原原坐标。"""
    w, h, ox, oy, a, d, tw, m, dx, dy = Reals("w h ox oy ascent descent text margin dx dy")
    side, align = Ints("side align")
    for angle in (0, 90, 180, 270):
        width, height = (h, w) if angle in (90, 270) else (w, h)
        fw, fh = width - tw, height - a - d
        domain = [w > 0, h > 0, a >= 0, d >= 0, tw >= 0, m >= 0, fw >= 0, fh >= 0,
                  dx >= 0, dx <= tw, dy >= -d, dy <= a,
                  side >= 0, side <= 1, align >= 0, align <= 2]
        mx, my = If(m < fw, m, fw), If(m < fh, m, fh)
        x = If(align == 0, mx, If(align == 1, fw / 2, fw - mx))
        y = d + If(side == 1, fh - my, my)
        # 对应 getPdfPageNumberPlacement 的锚点，加上旋转后的字形偏移。
        px, py = {
            0: (ox + x + dx, oy + y + dy),
            90: (ox + w - y - dy, oy + x + dx),
            180: (ox + w - x - dx, oy + h - y - dy),
            270: (ox + y + dy, oy + h - x - dx)
        }[angle]
        u, v = px - ox, py - oy
        vx, vy = {0: (u, v), 90: (v, w - u), 180: (w - u, h - v), 270: (h - v, u)}[angle]
        prove("PDF 页码与逆变换 " + str(angle), domain,
              And(0 <= u, u <= w, 0 <= v, v <= h, vx == x + dx, vy == y + dy))


def nine_patch():
    """以整数像素建模九宫格切片；非负数四舍五入写成精确的上下界。"""
    n, m, left, end, q = Ints("source target left end q")
    right, center = n - end - 1, end - left + 1
    fixed = left + right
    domain = [n >= 1, m >= 1, left >= 0, left <= end, end < n]
    prove("九宫格源轴与固定端", domain + [m >= fixed],
          And(right >= 0, center >= 1, left + center + right == n, m - fixed >= 0,
              left + (m - fixed) + right == m))
    # q = floor(left*m/fixed+1/2)，固定端超过目标长度时 fixed 严格大于零。
    shrink = [m < fixed, 2 * q * fixed <= 2 * left * m + fixed,
              2 * left * m + fixed < 2 * (q + 1) * fixed]
    prove("九宫格缩小且两端不越界", domain + shrink,
          And(q >= 0, m - q >= 0, q + If(m - q > 0, m - q, 0) == m))


def media():
    """证明 GIF 长帧拆分的守恒与终止，以及 WAV 交错样本的首尾和相邻位置。"""
    delay, emitted, total = Ints("delay emitted total")
    step = If(delay > 655350, 655350, delay)
    rest = delay - step
    prove("GIF 余量严格下降且时长守恒",
          [delay > 0, delay % 10 == 0, emitted >= 0, total == emitted + delay],
          And(step >= 10, step <= 655350, step % 10 == 0, rest >= 0, rest < delay,
              rest % 10 == 0, emitted + step + rest == total))
    frames, channels, f, ch = Ints("frames channels frame channel")
    length = 44 + 2 * frames * channels
    offset = 44 + 2 * (f * channels + ch)
    next_offset = If(ch + 1 < channels, 44 + 2 * (f * channels + ch + 1), 44 + 2 * (f + 1) * channels)
    prove("WAV 写入范围与相邻样本", [frames > 0, channels > 0, f >= 0, f < frames,
          ch >= 0, ch < channels, length - 8 <= 4294967295],
          And(offset >= 44, offset + 2 <= length, next_offset == offset + 2,
              Implies(And(f == 0, ch == 0), offset == 44),
              Implies(And(f == frames - 1, ch == channels - 1), next_offset == length)))


def ordered_frames():
    """验证按队首出队的成功帧恰好出现一次，首帧及输出顺序不受完成时序影响。"""
    n, head, saved, first, last, i, occurrences = Ints("n head saved first last i occurrences")
    ok, ok_i = Bools("ok ok_i")

    def state(k, count, start, end, seen):
        """i 是任意固定输入位置，seen 记录该位置的成功帧在已提交序列中的次数。"""
        return And(k >= 0, k <= n, count >= 0, count <= k,
                   If(count == 0, And(start == -1, end == -1),
                      And(start >= 0, start <= end, end < k)),
                   seen == If(And(i < k, ok_i), 1, 0),
                   Implies(seen == 1, And(count > 0, start <= i, i <= end)))

    valid = [n > 0, i >= 0, i < n]
    prove("图片队列空前缀", valid, state(0, 0, -1, -1, 0))
    # 回调只能标记解码状态，按原选择顺序取已完成队首。当前元素和待证位置相同时结果必须一致。
    domain = valid + [state(head, saved, first, last, occurrences), head < n,
                      Implies(head == i, ok == ok_i)]
    next_first = If(And(ok, saved == 0), head, first)
    next_last = If(ok, head, last)
    next_seen = occurrences + If(And(ok, head == i), 1, 0)
    prove("按序出队及单次发布", domain,
          And(state(head + 1, saved + If(ok, 1, 0), next_first, next_last, next_seen),
              Implies(ok, next_last > last), Implies(saved > 0, next_first == first),
              n - head > n - head - 1))
    prove("队列排空时成功帧无遗漏", valid + [state(n, saved, first, last, occurrences)],
          occurrences == If(ok_i, 1, 0))


def join_layout():
    """用主轴与横轴对称表示横向及纵向拼图，证明非负间距下相邻图不重叠且边界对齐。"""
    before, length, after, gap, cross, side = Ints("before length after gap cross side")
    # before 和 after 分别包含其覆盖范围内的间距。以二倍坐标精确表达半像素居中。
    total = before + length + after
    left2, right2 = cross - side, cross + side
    prove("拼接画布居中且范围完整", [before >= 0, length > 0, after >= 0, side > 0, cross >= side],
          And(before + length <= total, left2 >= 0, right2 <= 2 * cross, left2 + right2 == 2 * cross,
              right2 - left2 == 2 * side, Implies(after == 0, before + length == total)))
    following, tail = Ints("following tail")
    offset = before + length + gap
    prove("拼接相邻图片和尾端", [before >= 0, length > 0, gap >= 0, following > 0,
          tail >= 0, after == gap + following + tail],
          And(offset >= before + length, offset > before, offset + following + tail == total))


def ranking():
    """对可表示为 int64 的非负计数验证别名归并前后总分守恒，给出不会溢出的前提。"""
    a = Ints("v1 b1 s1 d1")
    b = Ints("v2 b2 s2 d2")

    def score(values):
        """按访问、开始、成功及下载的实际权重求和。"""
        return sum(weight * count for weight, count in zip((1, 5, 8, 10), values))

    merged = [x + y for x, y in zip(a, b)]
    bound = 2 ** 63 - 1
    prove("榜单计数和分值归并", [v >= 0 for v in a + b] + [score(a) + score(b) <= bound],
          And(score(merged) == score(a) + score(b), score(merged) <= bound,
              *[And(value >= 0, value <= bound) for value in merged]))


def billing():
    """在单个预扣编号模型上证明有序到达、迟到回执和重复结束均不会重复结算。"""
    # 这里只讨论产生结算请求的次数，网络重试和服务端账本单独验证。
    reserved, ended, notify, finish = Bools("reserved ended notify finish")
    sent, = Ints("sent")
    def ledger(received, terminal, requests):
        """仅当回执与终态均到达时累计一次结算。"""
        return And(requests == If(And(received, terminal), 1, 0), requests >= 0, requests <= 1)

    prove("新计费任务", [], ledger(False, False, 0))
    r, e = Or(reserved, notify), Or(ended, finish)
    # finish 只接纳第一次终态，授权 promise 只提供一次回执。两个事件可同一步到达。
    ready_on_close = And(finish, Not(ended), r)
    ready_on_receipt = And(notify, Not(reserved), ended)
    count = sent + If(ready_on_close, 1, 0) + If(ready_on_receipt, 1, 0)
    prove("每个预扣至多一次终态结算", [ledger(reserved, ended, sent)], ledger(r, e, count))


def filenames():
    """固定规范化文件名族。编号从 2 起，已占用的键不释放，验证跳过旧编号不会漏掉空位。"""
    cursor, i, size = Ints("cursor candidate size")
    used_i, used_cursor, other = Bools("used_i used_cursor other")

    def prefix(position, used):
        """对任意编号 i，游标前合法候选必须均已被占用。"""
        return Implies(And(i >= 2, i < position), used)

    prove("重名分配的初始前缀", [], prefix(2, used_i))
    state = [cursor >= 2, prefix(cursor, used_i), Implies(i == cursor, used_i == used_cursor)]
    # 无论碰撞后继续还是写入一个新文件，当前位置此后均被占用。其他文件只可能增加占用。
    after = Or(used_i, i == cursor, other)
    prove("重名分配的前缀归纳步", state, prefix(cursor + 1, after))
    prove("重名分配不跳过空位", state + [Not(used_cursor), i >= 2, Not(used_i)], i >= cursor)
    # 当编号键互异时，发生碰撞意味着 2..cursor 至少占用了 cursor-1 个键。
    # 碰撞只移动游标，不增加表大小。有限表中以未排除键数为下降量。
    remaining = size - (cursor - 2)
    after_collision = size - ((cursor + 1) - 2)
    prove("碰撞扫描的下降量", [cursor >= 2, used_cursor, size >= cursor - 1],
          And(remaining > 0, after_collision >= 0, after_collision < remaining))


def latest_request():
    """旧回执不得发布数据或提前结束新请求。假定编号单调且不溢出，每个请求只结束一次。"""
    last, current, shown, result = Ints("last current shown result")
    busy, failed, ok = Bools("busy failed ok")

    def state(serial, published, loading, error):
        """成功时显示最新编号，等待和失败时允许保留较早的有效结果。"""
        return And(published >= 0, published <= serial, Not(And(loading, error)),
                   Implies(And(Not(loading), Not(error)), published == serial))

    prove("请求空状态", [], state(0, 0, False, False))
    valid = [last >= 0, state(last, shown, busy, failed)]
    prove("发起新请求", valid, state(last + 1, shown, True, False))
    active = current == last
    display = If(And(active, ok), current, shown)
    loading = If(active, False, busy)
    error = If(active, Not(ok), failed)
    prove("乱序响应的发布与忙碌状态", valid + [current > 0, current <= last,
          Implies(active, busy), result == display],
          And(state(last, result, loading, error),
              Implies(Not(active), And(result == shown, loading == busy, error == failed)),
              Implies(Not(ok), result == shown)))


def tool_gate():
    """比较逐步短路判断与声明式放行条件，检查免费、失败、停用及只验登录时的扣分约束。"""
    valid, enabled, login, signed, free, paid, consume, receipt = Bools(
        "valid enabled login signed free paid consume receipt")
    requires_login = Or(Not(free), paid)
    # 先检查配置与停用状态，关闭登录后不执行积分流程。
    allow = If(Not(valid), False, If(Not(enabled), False,
               If(Not(login), True, If(Not(requires_login), True,
                  If(Not(signed), False, If(Not(consume), True, receipt))))))
    charge_request = And(valid, enabled, login, signed, requires_login, consume)
    gate = And(login, requires_login)
    prove("工具放行与结算条件", [], And(
        allow == And(valid, enabled, Or(Not(gate), signed), Or(Not(charge_request), receipt)),
        Implies(Or(Not(valid), Not(enabled)), And(Not(allow), Not(charge_request))),
        Implies(Or(Not(login), Not(consume), Not(signed)), Not(charge_request))))


def guarded_click():
    """在捕获回调串行、票据互异且不能重复派发同一事件的前提下，检查请求合并与回执隔离。"""
    # 等待回执期间，一批符合全局校验条件的用户点击只有首次可以开启请求。
    count, requests = Ints("guard_click_count guard_requests")
    busy, accepted, current, enabled, attached, same_action = Bools(
        "guard_busy guard_accepted guard_current guard_enabled guard_attached guard_same_action")
    next_requests = If(busy, requests, requests + 1)
    prove("连续点击归纳步", [count >= 0, requests == If(count == 0, 0, 1), busy == (count > 0)],
          And(next_requests == 1, Implies(busy, next_requests == requests)))
    # 0 表示没有待办，正整数是不可复用的标识。路由切换会清空或换上新的标识。
    pending, ticket = Ints("guard_pending guard_ticket")
    can_replay = And(pending == ticket, accepted, current, enabled, attached, same_action)
    remaining = If(ticket == pending, 0, pending)
    prove("迟到的授权不能执行或解锁新任务", [pending >= 0, ticket > 0], And(
        Implies(pending != ticket, And(Not(can_replay), remaining == pending)),
        Implies(Or(Not(accepted), Not(current), Not(enabled), Not(attached), Not(same_action)), Not(can_replay)),
        Implies(can_replay, And(remaining == 0, remaining != ticket))))


def provider_mapping():
    """从仓内 Go 映射表读取模型编号，检查任意已去空格的模型键和任意渠道的转换边界。"""
    source = (Path(__file__).resolve().parents[1] /
              "backend/likeadmin-go/server/admin/service/setting/ai_model.go").read_text(encoding="utf-8")
    default = re.search(r'defaultSiliconFlowModel\s*=\s*"([^"\\]+)"', source)
    block = re.search(r'var deprecatedSiliconFlowModels = map\[string\]string\{(.*?)\n\}', source, re.S)
    if not default or not block:
        raise ValueError("未能读取模型迁移表")
    mapping = {}
    for line in block[1].strip().splitlines():
        entry = re.fullmatch(r'"([^"\\]+)":\s*(?:defaultSiliconFlowModel|"([^"\\]+)"),', line.strip())
        if not entry or entry[1] in mapping:
            raise ValueError("模型表格式变化或键重复，请同步形式化模型")
        mapping[entry[1]] = entry[2] or default[1]
    if not mapping:
        raise ValueError("模型表为空")
    target = Bool("siliconflow_channel")
    key = String("trimmed_model_id")

    def convert(value):
        """模拟目标渠道的精确映射，未命中时原样返回。"""
        result = value
        for old, new in mapping.items():
            result = If(value == old, new, result)
        return If(target, result, value)

    updated = convert(key)
    matches = Or(*(key == old for old in mapping))
    prove("模型映射仅修改目标渠道旧编号", [], (updated != key) == And(target, matches))
    prove("模型编号一次迁移到稳定值", [], convert(updated) == updated)


def sidebar_counts():
    """将五个配置键的行数建模为无上界自然数。不同键按数据库实际分组，允许同名重复行。"""
    counts = Ints("recommend bottom categories blocks ai_tools")
    bad, = Ints("damaged_sidebar_rows")
    distinct = Sum(*(If(n > 0, 1, 0) for n in counts))
    domain = [n >= 0 for n in counts] + [bad >= 0, bad <= Sum(counts)]
    expected = Or(bad > 0, *(n == 0 for n in counts))
    prove("重复行不掩盖缺项或乱码", domain, Or(distinct < len(counts), bad > 0) == expected)


def provider_selection():
    """在同一份有序配置上，证明展示与请求选择都符合优先级且同级保持首项。"""
    n, enabled, ready, default, winner, rank = Ints("n enabled ready default winner rank")
    active, complete, preferred = Bools("active complete preferred")

    def invariant(length, first_enabled, first_ready, first_default, index, priority):
        """依次记录首个启用、就绪、就绪默认项，以 -1 表示不存在。"""
        proxy = If(first_default >= 0, first_default, first_ready)
        public = If(proxy >= 0, proxy, first_enabled)
        return And(first_enabled >= -1, first_enabled < length, first_ready >= -1, first_ready < length,
                   first_default >= -1, first_default < length,
                   Implies(first_ready >= 0, And(first_enabled >= 0, first_enabled <= first_ready)),
                   Implies(first_default >= 0, And(first_ready >= 0, first_ready <= first_default)),
                   priority == If(first_default >= 0, 3, If(first_ready >= 0, 2, If(first_enabled >= 0, 1, 0))),
                   public == index, proxy == If(priority >= 2, index, -1))

    prove("渠道空表不展示也不发请求", [], invariant(0, -1, -1, -1, -1, 0))
    candidate = If(Not(active), 0, If(Not(complete), 1, If(preferred, 3, 2)))
    is_ready = And(active, complete)
    prove("就绪渠道选择与展示一致的归纳步", [n >= 0, invariant(n, enabled, ready, default, winner, rank)],
          invariant(n + 1, If(And(enabled < 0, active), n, enabled),
                    If(And(ready < 0, is_ready), n, ready),
                    If(And(default < 0, is_ready, preferred), n, default),
                    If(candidate > rank, n, winner), If(candidate > rank, candidate, rank)))


if __name__ == "__main__":
    lookup()
    pdf()
    nine_patch()
    media()
    ordered_frames()
    join_layout()
    ranking()
    billing()
    filenames()
    latest_request()
    tool_gate()
    guarded_click()
    provider_mapping()
    sidebar_counts()
    provider_selection()
