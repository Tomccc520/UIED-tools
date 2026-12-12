/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-04-05
 */

/**
 * 函数说明：将 JSON 文本转为 MySQL 可安全写入的十六进制 UTF-8 字符串。
 */
const toMysqlUtf8Hex = (input) => Buffer.from(String(input), 'utf8').toString('hex')

/**
 * 函数说明：生成单个配置项的 upsert SQL，默认只补缺失/空值/乱码，force 模式可直接覆盖。
 */
export const buildConfigUpsertSql = (configName, jsonValue, force = false, repairGarbled = false, configType = 'website') => {
  const hexValue = toMysqlUtf8Hex(jsonValue)
  const conditions = [
    "TRIM(IFNULL(`value`, '')) = ''",
    "TRIM(`value`) = '[]'"
  ]

  if (repairGarbled) {
    // 按 UTF-8 字节检测，通用排序规则可能把表情与替代字符视作相同字符。
    conditions.push('LOCATE(0x3F3F3F, `value`)', 'LOCATE(0xEFBFBD, `value`)')
  }

  const updateCondition = force ? '1=1' : conditions.join(' OR ')

  return [
    `UPDATE la_system_config`,
    `SET \`value\` = CONVERT(0x${hexValue} USING utf8mb4), \`update_time\` = @now_ts`,
    `WHERE \`type\` = '${configType}' AND \`name\` = '${configName}' AND (${updateCondition});`,
    `INSERT INTO la_system_config (\`type\`, \`name\`, \`value\`, \`create_time\`, \`update_time\`)`,
    `SELECT '${configType}', '${configName}', CONVERT(0x${hexValue} USING utf8mb4), @now_ts, @now_ts FROM DUAL`,
    `WHERE NOT EXISTS (`,
    `  SELECT 1 FROM la_system_config WHERE \`type\` = '${configType}' AND \`name\` = '${configName}'`,
    `);`
  ].join('\n')
}
