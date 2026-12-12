/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */

/** 建立一次支付跳转。点击时同步占位，随后只复用该窗口或回退当前页，接口返回前可取消。 */
export function preparePaymentNavigation(reserve = true, host: Window = window) {
  let popup: Window | null = null
  let finished = false

  /** 只回收仍显示占位内容的标签，不关闭已跳转的支付页或用户自行打开的其他页面。 */
  function closeBlank() {
    try {
      if (popup && !popup.closed && popup.location.href === 'about:blank') popup.close()
    } catch {
      // 跨域页面不再由当前页面管理。
    }
    popup = null
  }

  if (reserve) {
    try {
      // 直接传 noopener 会让部分浏览器成功开窗却返回 null。空白页在写入任何内容前先切断反向引用。
      popup = host.open('about:blank', '_blank')
      if (popup) {
        popup.opener = null
        if (popup.opener !== null) throw new Error('无法隔离占位窗口')
        const doc = popup.document
        doc.title = '支付处理中'
        doc.body.textContent = '正在获取支付链接，请稍候…'
      }
    } catch {
      closeBlank()
    }
  }

  /** 连接可用时导航一次。返回目标窗口类型，便于界面只显示与实际结果相符的提示。 */
  function navigate(raw: string): 'popup' | 'current' | null {
    if (finished) return null
    finished = true
    let target: URL
    try {
      if (!raw.trim()) throw new Error('空链接')
      target = new URL(raw.trim(), host.location.href)
      if (!['http:', 'https:', 'weixin:', 'wxp:', 'alipay:', 'alipays:'].includes(target.protocol)) {
        throw new Error('不支持的支付地址')
      }
    } catch {
      closeBlank()
      return null
    }
    try {
      if (popup && !popup.closed && popup.location.href === 'about:blank') {
        // 由占位窗口内的链接发起导航，确保两个浏览器都采用该链接的来源策略。
        const link = popup.document.createElement('a')
        link.href = target.href
        link.rel = 'noopener noreferrer'
        link.referrerPolicy = 'no-referrer'
        link.target = '_self'
        link.click()
        return 'popup'
      }
    } catch {
      // 占位页已不可写，清理后只尝试一次当前页导航。
    }
    closeBlank()
    host.location.assign(target.href)
    return 'current'
  }

  /** 订单失败、已完成或没有付款链接时释放占位页，多次清理不会再次导航。 */
  function dispose() {
    if (finished) return
    finished = true
    closeBlank()
  }

  return { navigate, dispose }
}
