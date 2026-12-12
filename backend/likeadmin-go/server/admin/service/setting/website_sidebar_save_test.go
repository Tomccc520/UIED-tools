package setting

import (
	"encoding/json"
	"likeadmin/admin/schemas/req"
	defaults "likeadmin/admin/service/defaults"
	"reflect"
	"strings"
	"testing"
)

// stringPointer 函数说明：生成字符串指针，便于构造部分字段保存请求。
func stringPointer(value string) *string {
	return &value
}

// TestBuildWebsiteConfigUpdatesSidebar 函数说明：验证侧栏请求仍只保存已提交字段，并保持原有规范化规则。
func TestBuildWebsiteConfigUpdatesSidebar(t *testing.T) {
	updates := buildWebsiteConfigUpdates(req.SettingWebsiteReq{
		ToolsSidebarBrandText:      stringPointer("  UIED-Tools  "),
		ToolsSidebarRecommendTitle: stringPointer("  推荐工具  "),
		ToolsSidebarMenuBlocks:     stringPointer("not-json"),
	})
	values := make(map[string]string, len(updates))
	for _, update := range updates {
		values[update.name] = update.value
	}
	if len(values) != 3 {
		t.Fatalf("expected 3 updates, got %d", len(values))
	}
	if values[toolsSidebarBrandTextConfigName] != "UIED-Tools" {
		t.Fatalf("unexpected brand text: %q", values[toolsSidebarBrandTextConfigName])
	}
	if values[toolsSidebarRecommendTitleConfigName] != "推荐工具" {
		t.Fatalf("unexpected recommend title: %q", values[toolsSidebarRecommendTitleConfigName])
	}
	if values[toolsSidebarMenuBlocksConfigName] != toolsSidebarMenuBlocksDefaultJSON {
		t.Fatalf("unexpected menu blocks: %q", values[toolsSidebarMenuBlocksConfigName])
	}
}

// TestBuildWebsiteConfigUpdatesMixedRequest 函数说明：混合页面字段也必须只生成本次提供的键，禁止回写其它配置。
func TestBuildWebsiteConfigUpdatesMixedRequest(t *testing.T) {
	updates := buildWebsiteConfigUpdates(req.SettingWebsiteReq{
		ToolsSidebarBrandText: stringPointer("UIED-Tools"),
		ToolsFooterIntro:      stringPointer("footer"),
	})
	if len(updates) != 2 || updates[0].name != toolsSidebarBrandTextConfigName || updates[1].name != toolsFooterIntroConfigName {
		t.Fatalf("mixed request generated unrelated updates: %+v", updates)
	}
}

// TestBuildWebsiteConfigUpdatesEmptyRequest 函数说明：空请求必须无更新且不依赖数据库，防止默认值意外覆盖已配置内容。
func TestBuildWebsiteConfigUpdatesEmptyRequest(t *testing.T) {
	updates := buildWebsiteConfigUpdates(req.SettingWebsiteReq{})
	if len(updates) != 0 {
		t.Fatalf("empty request generated updates: %+v", updates)
	}
	if err := (settingWebsiteService{}).Save(req.SettingWebsiteReq{}); err != nil {
		t.Fatalf("empty save should not access database: %v", err)
	}
}

// TestBuildWebsiteConfigUpdatesCoversRequestFields 函数说明：每个公开请求字段必须有唯一白名单映射，新增字段若忘记接入保存会在测试中暴露。
func TestBuildWebsiteConfigUpdatesCoversRequestFields(t *testing.T) {
	requestType := reflect.TypeOf(req.SettingWebsiteReq{})
	for index := 0; index < requestType.NumField(); index++ {
		field := requestType.Field(index)
		t.Run(field.Name, func(t *testing.T) {
			request := req.SettingWebsiteReq{}
			reflect.ValueOf(&request).Elem().Field(index).Set(reflect.ValueOf(stringPointer("[]")))
			updates := buildWebsiteConfigUpdates(request)
			if len(updates) != 1 || updates[0].name != field.Tag.Get("json") {
				t.Fatalf("expected only %s, got %+v", field.Tag.Get("json"), updates)
			}
		})
	}
}

// TestBuildWebsiteConfigUpdatesExplicitClear 函数说明：显式空字符串应清除允许留空的字段，不能当作未传或回填默认值。
func TestBuildWebsiteConfigUpdatesExplicitClear(t *testing.T) {
	updates := buildWebsiteConfigUpdates(req.SettingWebsiteReq{
		ToolsSeoDefaultTitle: stringPointer(""),
		ToolsHeaderLinks:     stringPointer("[]"),
	})
	if len(updates) != 2 || updates[0].name != toolsHeaderLinksConfigName || updates[0].value != "[]" || updates[1].value != "" {
		t.Fatalf("explicit empty values were not retained: %+v", updates)
	}
}

// TestBuildWebsiteConfigUpdatesLearningPatch 函数说明：每日学习的单键修改必须规范化自身，不写入该模块其它字段的默认值。
func TestBuildWebsiteConfigUpdatesLearningPatch(t *testing.T) {
	tests := []struct {
		name string
		req  req.SettingWebsiteReq
		key  string
		want string
	}{
		{"limit", req.SettingWebsiteReq{ToolsHomepageLearningLimit: stringPointer("999")}, defaults.ToolsHomepageLearningLimitConfigName, "50"},
		{"disabled", req.SettingWebsiteReq{ToolsHomepageLearningEnabled: stringPointer("false")}, defaults.ToolsHomepageLearningEnabledConfigName, "0"},
		{"ids", req.SettingWebsiteReq{ToolsHomepageLearningCategoryIDs: stringPointer(" 1,2,1,bad ")}, defaults.ToolsHomepageLearningCategoryIDsConfigName, "1,2"},
		{"slug", req.SettingWebsiteReq{ToolsHomepageLearningCategorySlug: stringPointer(" ai ")}, defaults.ToolsHomepageLearningCategorySlugConfigName, "ai"},
		{"title", req.SettingWebsiteReq{ToolsHomepageLearningTitle: stringPointer("  ")}, defaults.ToolsHomepageLearningTitleConfigName, defaults.HomepageLearningDefaultTitle},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			updates := buildWebsiteConfigUpdates(test.req)
			if len(updates) != 1 || updates[0].name != test.key || updates[0].value != test.want {
				t.Fatalf("unexpected learning patch: %+v", updates)
			}
		})
	}
}

// TestSaveWebsiteRejectsRSSBeforeWrite 函数说明：不受信任的 RSS 地址必须在事务前被拒绝，不进行任何数据库访问。
func TestSaveWebsiteRejectsRSSBeforeWrite(t *testing.T) {
	if err := (settingWebsiteService{}).Save(req.SettingWebsiteReq{
		ToolsHomepageLearningRssURL: stringPointer("http://127.0.0.1/private"),
	}); err == nil {
		t.Fatal("invalid RSS URL was accepted")
	}
}

// TestWebsiteFieldPairs 穷举不同配置字段的任意两两组合，检查写入集、未知字段隔离和每一处注入失败的回滚。
func TestWebsiteFieldPairs(t *testing.T) {
	db, store := newWebsitePatchTestDB(t, nil)
	service := settingWebsiteService{db: db}
	schema := reflect.TypeOf(req.SettingWebsiteReq{})
	// 通过外部 JSON 契约产生字段名，避免用实现生成自己的预期值。
	for i := 0; i < schema.NumField(); i++ {
		first := schema.Field(i).Tag.Get("json")
		for j := i + 1; j < schema.NumField(); j++ {
			second := schema.Field(j).Tag.Get("json")
			patch := req.SettingWebsiteReq{}
			for _, idx := range []int{i, j} {
				value := "[]"
				if schema.Field(idx).Name == "ToolsHomepageLearningRssURL" {
					value = ""
				}
				reflect.ValueOf(&patch).Elem().Field(idx).Set(reflect.ValueOf(&value))
			}
			store.values = map[string]string{"other": "未提交"}
			count := store.commits
			if err := service.Save(patch); err != nil {
				t.Fatalf("%s + %s 保存失败: %v", first, second, err)
			}
			_, a := store.values[first]
			_, b := store.values[second]
			if !a || !b || len(store.values) != 3 || store.values["other"] != "未提交" || store.commits != count+1 || store.queries != 0 {
				t.Fatalf("%s + %s 出现额外读取、遗漏或跨字段写入", first, second)
			}
			// 相邻组合的第二个字段失败时，首个字段不得提前发布。
			if j == i+1 {
				store.values = map[string]string{first: "原值"}
				store.failKey = second
				if err := service.Save(patch); err == nil || store.values[first] != "原值" || len(store.values) != 1 || store.commits != count+1 {
					t.Fatalf("%s 写入失败后泄露了 %s 的部分结果", second, first)
				}
				store.failKey = ""
			}
		}
	}
}

// TestWebsiteListExtensions 验证每个可编辑列表的未知字段、超大整数和嵌套值能往返，畸形列表不能连带保存其他字段。
func TestWebsiteListExtensions(t *testing.T) {
	fields := strings.Fields(`toolsFooterSupportLinks toolsFooterRecordLinks toolsHotTools toolsBannerSlides
		toolsHeaderLinks toolsSearchQuickTools toolsSidebarRecommend toolsSidebarCategoryMenus toolsSidebarMenuBlocks
		toolsCategoryTree toolsSidebarBottomLinks toolsAiToolboxSidebarMenus toolsChangelogHeaderLinks toolsChangelogMetaLinks
		toolsChangelogTimeline toolsAiChatHeaderLinks toolsAiCommonHeaderLinks toolsFooterQuickSections
		toolsFooterFriendSections toolsOfficialMediaLinks toolsSeoPages`)
	db, store := newWebsitePatchTestDB(t, nil)
	service := settingWebsiteService{db: db}
	for _, name := range fields {
		for _, extra := range []string{"9007199254740993", `{"keep":[null,0,false,"中文"]}`, "true"} {
			valid := `[{"version":"3.0.7","title":"正文","date":"今天","features":[{"title":"说明","points":["内容"]}],"extra":` + extra + "}]"
			body, err := json.Marshal(map[string]string{name: valid})
			var patch req.SettingWebsiteReq
			if err != nil || json.Unmarshal(body, &patch) != nil {
				t.Fatal("列表请求构造失败", name)
			}
			store.values = map[string]string{}
			if err := service.Save(patch); err != nil {
				t.Fatal(name, err)
			}
			var records []map[string]json.RawMessage
			if err := json.Unmarshal([]byte(store.values[name]), &records); err != nil {
				t.Fatal(name, err)
			}
			// 更新记录会补齐缺少的内置版本，用户提交的版本仍必须且只能出现一次。
			matched := 0
			for _, record := range records {
				if string(record["version"]) == `"3.0.7"` && string(record["extra"]) == extra {
					matched++
				}
			}
			if matched != 1 || (name != toolsChangelogTimelineConfigName && len(records) != 1) {
				t.Fatalf("%s 未保留扩展值 %s", name, extra)
			}
		}
		for _, invalid := range []string{"null", "{}", "[1]", "[null]", "[{},[1]]", "[{"} {
			before := store.begins
			body, err := json.Marshal(map[string]string{"name": "不得写入", name: invalid})
			var patch req.SettingWebsiteReq
			if err != nil || json.Unmarshal(body, &patch) != nil {
				t.Fatal("非法请求样本构造失败", name)
			}
			if err := service.Save(patch); err == nil || store.begins != before {
				t.Fatalf("%s 非法列表 %s 未在事务前拒绝", name, invalid)
			}
		}
	}
}
