package defaults

import (
	"encoding/json"
	"html"
	"regexp"
	"strings"
	"sync"
)

var toolsChangelogHTMLTagRegex = regexp.MustCompile(`(?s)<[^>]*>`)

type toolsChangelogFeatureItem struct {
	extra  map[string]json.RawMessage
	Title  string   `json:"title"`
	Points []string `json:"points"`
}

type toolsChangelogTimelineItem struct {
	extra     map[string]json.RawMessage
	ID        string                      `json:"id"`
	Version   string                      `json:"version"`
	Date      string                      `json:"date"`
	BadgeText string                      `json:"badgeText"`
	BadgeType string                      `json:"badgeType"`
	Title     string                      `json:"title"`
	Features  []toolsChangelogFeatureItem `json:"features"`
}

// decodeChangelogFields 解析已有业务字段，同时原样保留未知 JSON 值供后台再次编辑。
func decodeChangelogFields(data []byte, known interface{}, keys ...string) (map[string]json.RawMessage, error) {
	if err := json.Unmarshal(data, known); err != nil {
		return nil, err
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return nil, err
	}
	for key := range fields {
		for _, name := range keys {
			if strings.EqualFold(key, name) {
				delete(fields, key)
				break
			}
		}
	}
	if len(fields) == 0 {
		return nil, nil
	}
	return fields, nil
}

// encodeChangelogFields 输出规范化后的业务字段及原始扩展字段，保留扩展值的类型与数值精度。
func encodeChangelogFields(known interface{}, extra map[string]json.RawMessage) ([]byte, error) {
	data, err := json.Marshal(known)
	if err != nil || len(extra) == 0 {
		return data, err
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return nil, err
	}
	return json.Marshal(mergeChangelogFields(fields, extra))
}

// mergeChangelogFields 为合并的条目补齐缺失字段，同一键沿用首条记录。
func mergeChangelogFields(first, later map[string]json.RawMessage) map[string]json.RawMessage {
	if first == nil {
		return later
	}
	for key, value := range later {
		if _, exists := first[key]; !exists {
			first[key] = value
		}
	}
	return first
}

// UnmarshalJSON 读取版本已知字段及运营自定义字段。
func (item *toolsChangelogTimelineItem) UnmarshalJSON(data []byte) error {
	type fields toolsChangelogTimelineItem
	var err error
	item.extra, err = decodeChangelogFields(data, (*fields)(item), "id", "version", "date", "badgeText", "badgeType", "title", "features")
	return err
}

// MarshalJSON 将已归一化的版本与运营扩展字段一起写回。
func (item toolsChangelogTimelineItem) MarshalJSON() ([]byte, error) {
	type fields toolsChangelogTimelineItem
	return encodeChangelogFields(fields(item), item.extra)
}

// UnmarshalJSON 读取功能块和分组级扩展字段。
func (item *toolsChangelogFeatureItem) UnmarshalJSON(data []byte) error {
	type fields toolsChangelogFeatureItem
	var err error
	item.extra, err = decodeChangelogFields(data, (*fields)(item), "title", "points")
	return err
}

// MarshalJSON 将规范化后的分组与其扩展字段一起写回。
func (item toolsChangelogFeatureItem) MarshalJSON() ([]byte, error) {
	type fields toolsChangelogFeatureItem
	return encodeChangelogFields(fields(item), item.extra)
}

/**
 * 函数说明：生成更新记录文本去重键，忽略 HTML 标签、实体、空白差异与大小写。
 */
func normalizeToolsChangelogTextKey(input string) string {
	plainText := toolsChangelogHTMLTagRegex.ReplaceAllString(input, " ")
	plainText = html.UnescapeString(plainText)
	return strings.ToLower(strings.Join(strings.Fields(plainText), " "))
}

/**
 * 函数说明：清洗历史功能标题中误混入的 HTML 结构，仅保留首个标签之前的可读标题。
 */
func normalizeToolsChangelogFeatureTitle(input string) string {
	rawTitle := strings.TrimSpace(input)
	if location := toolsChangelogHTMLTagRegex.FindStringIndex(rawTitle); len(location) == 2 {
		rawTitle = rawTitle[:location[0]]
	}
	return strings.TrimSpace(html.UnescapeString(rawTitle))
}

/**
 * 函数说明：清洗并合并功能块，同名功能块合并且同一版本内重复描述只保留一次。
 */
func normalizeToolsChangelogFeatures(features []toolsChangelogFeatureItem) []toolsChangelogFeatureItem {
	normalized := make([]toolsChangelogFeatureItem, 0, len(features))
	featureIndex := make(map[string]int)
	pointKeySet := make(map[string]struct{})

	for _, feature := range features {
		feature.Title = normalizeToolsChangelogFeatureTitle(feature.Title)
		featureKey := normalizeToolsChangelogTextKey(feature.Title)
		if featureKey == "" {
			continue
		}

		index, exists := featureIndex[featureKey]
		if !exists {
			index = len(normalized)
			featureIndex[featureKey] = index
			normalized = append(normalized, toolsChangelogFeatureItem{
				Title:  feature.Title,
				extra:  feature.extra,
				Points: make([]string, 0, len(feature.Points)),
			})
		} else {
			normalized[index].extra = mergeChangelogFields(normalized[index].extra, feature.extra)
		}

		for _, point := range feature.Points {
			point = strings.TrimSpace(point)
			pointKey := normalizeToolsChangelogTextKey(point)
			if pointKey == "" {
				continue
			}
			if _, duplicated := pointKeySet[pointKey]; duplicated {
				continue
			}
			pointKeySet[pointKey] = struct{}{}
			normalized[index].Points = append(normalized[index].Points, point)
		}
	}

	result := make([]toolsChangelogFeatureItem, 0, len(normalized))
	for _, feature := range normalized {
		if len(feature.Points) > 0 {
			result = append(result, feature)
		}
	}
	return result
}

/**
 * 函数说明：清洗更新时间线并按版本合并重复条目，保留首次出现的版本元信息。
 */
func normalizeToolsChangelogTimeline(items []toolsChangelogTimelineItem) []toolsChangelogTimelineItem {
	normalized := make([]toolsChangelogTimelineItem, 0, len(items))
	versionIndex := make(map[string]int)

	for _, item := range items {
		item.ID = strings.TrimSpace(item.ID)
		item.Version = strings.TrimSpace(item.Version)
		item.Date = strings.TrimSpace(item.Date)
		item.BadgeText = strings.TrimSpace(item.BadgeText)
		item.BadgeType = strings.TrimSpace(item.BadgeType)
		item.Title = strings.TrimSpace(item.Title)
		item.Features = normalizeToolsChangelogFeatures(item.Features)
		if item.Version == "" || item.Date == "" || item.Title == "" || len(item.Features) == 0 {
			continue
		}
		if item.BadgeType == "" {
			item.BadgeType = "info"
		}

		versionKey := normalizeToolsChangelogTextKey(item.Version)
		index, exists := versionIndex[versionKey]
		if !exists {
			versionIndex[versionKey] = len(normalized)
			normalized = append(normalized, item)
			continue
		}
		normalized[index].extra = mergeChangelogFields(normalized[index].extra, item.extra)
		normalized[index].Features = normalizeToolsChangelogFeatures(append(
			normalized[index].Features,
			item.Features...,
		))
	}

	return normalized
}

// 默认记录只读。已保存的运营配置最多缓存一份输入与输出，按完整内容匹配，配置变更立即生效。
var defaultTimeline struct {
	sync.Once
	items   []toolsChangelogTimelineItem
	encoded string
}

var lastTimeline struct {
	sync.RWMutex
	input, output string
}

// loadDefaultTimeline 只解析一次嵌入的时间线，后续补齐旧版本时复用只读条目。
func loadDefaultTimeline() {
	var items []toolsChangelogTimelineItem
	if json.Unmarshal([]byte(toolsChangelogTimelineJSON), &items) == nil {
		defaultTimeline.items = normalizeToolsChangelogTimeline(items)
	}
	defaultTimeline.encoded = encodeTimeline(defaultTimeline.items)
}

// encodeTimeline 将有效记录编码为数组，避免空结果或编码失败时给前台返回 null。
func encodeTimeline(items []toolsChangelogTimelineItem) string {
	if len(items) == 0 {
		return "[]"
	}
	encoded, err := json.Marshal(items)
	if err != nil {
		return "[]"
	}
	return string(encoded)
}

// NormalizeToolsChangelogTimelineJSON 返回去重、补齐版本的更新记录。只共享不可变字符串，不共享请求可写的映射。
func NormalizeToolsChangelogTimelineJSON(raw string) string {
	defaultTimeline.Do(loadDefaultTimeline)
	input := strings.TrimSpace(raw)
	if input == "" || input == toolsChangelogTimelineJSON {
		return defaultTimeline.encoded
	}
	lastTimeline.RLock()
	cached, hit := lastTimeline.output, lastTimeline.input == input
	lastTimeline.RUnlock()
	if hit {
		return cached
	}
	var items []toolsChangelogTimelineItem
	if json.Unmarshal([]byte(input), &items) != nil {
		return defaultTimeline.encoded
	}
	normalized := normalizeToolsChangelogTimeline(items)
	if len(normalized) == 0 {
		return defaultTimeline.encoded
	}
	// 已保存的旧站点配置补齐缺失发布版本，保留运营已经编辑的同版本内容。
	releaseVersions := []string{"3.0.3", "3.0.4", "3.0.5", "3.0.6", "3.0.7"}
	for releaseIndex, version := range releaseVersions {
		if hasChangelogVersion(normalized, version) {
			continue
		}
		for _, item := range defaultTimeline.items {
			if item.Version != version {
				continue
			}
			insertAt := 0
			for index, existing := range normalized {
				for _, newer := range releaseVersions[releaseIndex+1:] {
					if strings.EqualFold(existing.Version, newer) {
						insertAt = index + 1
						break
					}
				}
			}
			normalized = append(normalized, toolsChangelogTimelineItem{})
			copy(normalized[insertAt+1:], normalized[insertAt:])
			normalized[insertAt] = item
			break
		}
	}
	result := encodeTimeline(normalized)
	// 超大配置仍正常转换，不长期保留其内存。复制键避免切片持有无关的原始空白。
	if len(input)+len(result) <= 2<<20 {
		lastTimeline.Lock()
		lastTimeline.input, lastTimeline.output = strings.Clone(input), result
		lastTimeline.Unlock()
	}
	return result
}

// PublicToolsChangelogTimelineJSON 为每个公共响应复制一份已校验的 JSON 数组，省去再次解码和重编码，保留扩展数值。
func PublicToolsChangelogTimelineJSON(raw string) json.RawMessage {
	return json.RawMessage(NormalizeToolsChangelogTimelineJSON(raw))
}

/**
 * 判断更新时间线中是否已经包含指定版本。
 * @param items 已清洗的更新时间线
 * @param version 目标版本号
 * @returns 是否存在目标版本
 */
func hasChangelogVersion(items []toolsChangelogTimelineItem, version string) bool {
	versionKey := normalizeToolsChangelogTextKey(version)
	for _, item := range items {
		if normalizeToolsChangelogTextKey(item.Version) == versionKey {
			return true
		}
	}
	return false
}

/**
 * 函数说明：将更新时间线原文转成公共配置数组，避免旧记录重复及扩展数值丢失精度。
 */
func NormalizeToolsChangelogTimelineItems(raw string) []map[string]interface{} {
	decoder := json.NewDecoder(strings.NewReader(NormalizeToolsChangelogTimelineJSON(raw)))
	decoder.UseNumber()
	result := make([]map[string]interface{}, 0)
	if err := decoder.Decode(&result); err != nil {
		return []map[string]interface{}{}
	}
	return result
}
