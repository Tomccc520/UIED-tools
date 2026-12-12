/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */

/** 生成三项任务的全部完成顺序，数组下标始终代表发起顺序。 */
function* completionOrders() {
  for (const first of [0, 1, 2]) for (const second of [0, 1, 2]) {
    if (first !== second) yield [first, second, 3 - first - second]
  }
}

export const threeTaskOrders = Array.from(completionOrders())

/** 组合六种完成顺序和八种成败结果，给测试保留可复现的顺序与掩码。 */
export const threeTaskSchedules = threeTaskOrders.flatMap(order =>
  Array.from({ length: 8 }, (_, mask) => ({
    order,
    mask,
    failed: [0, 1, 2].map(index => Boolean(mask & (1 << index)))
  }))
)
