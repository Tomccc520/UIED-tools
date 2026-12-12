/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */

/** 归一化显式工具键，返回小写键或历史别名的正式键。 */
export function normalizeToolKey(value: unknown): string
/** 从入口地址取得保留业务参数的匹配键。 */
export function toolEntryKey(value: unknown): string
/** 从入口地址取得不含查询参数和锚点的路径。 */
export function toolEntryPath(value: unknown): string
/** 根据入口地址生成兼容旧配置的默认工具键。 */
export function deriveToolKey(value: unknown): string
