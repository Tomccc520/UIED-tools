package defaults

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"sync"
	"testing"
)

// TestTimelineSubsets 遍历五个发行版本的所有已存子集、重复次数和顺序，验证补齐、幂等、首值及扩展字段。
func TestTimelineSubsets(t *testing.T) {
	for mask := 1; mask < 32; mask++ {
		for _, reverse := range []bool{false, true} {
			var rows []string
			for i := 0; i < 5; i++ {
				v := i
				if reverse {
					v = 4 - i
				}
				if mask&(1<<v) == 0 {
					continue
				}
				first := fmt.Sprintf(`{"version":"3.0.%d","title":"自定义","date":"今天","counter":9007199254740993,"features":[{"title":"说明","points":["文本","<b>文本</b>"],"value":1e400}]}`, v+3)
				rows = append(rows, first, strings.Replace(first, "自定义", "不覆盖", 1))
			}
			raw := "[" + strings.Join(rows, ",") + "]"
			out := NormalizeToolsChangelogTimelineJSON(raw)
			if out != NormalizeToolsChangelogTimelineJSON(out) {
				t.Fatalf("重复执行改变输出: mask=%d, reverse=%t", mask, reverse)
			}
			public := NormalizeToolsChangelogTimelineItems(raw)
			seen := map[string]bool{}
			if len(public) != 5 {
				t.Fatalf("版本数量错误: mask=%d", mask)
			}
			for _, row := range public {
				version := row["version"].(string)
				if seen[version] {
					t.Fatal("重复版本", version)
				}
				seen[version] = true
				if strings.Contains(raw, `"version":"`+version+`"`) {
					feature := row["features"].([]interface{})[0].(map[string]interface{})
					if row["title"] != "自定义" || row["counter"] != json.Number("9007199254740993") || feature["value"] != json.Number("1e400") || len(feature["points"].([]interface{})) != 1 {
						t.Fatalf("自定义版本丢失字段或合并错误: %v", row)
					}
				}
			}
			for v := 3; v <= 7; v++ {
				if !seen[fmt.Sprintf("3.0.%d", v)] {
					t.Fatalf("缺少版本: 3.0.%d", v)
				}
			}
		}
	}
}

// TestTimelineIsolation 并发交错切换不同配置，修改公共响应不能污染下一次请求或另一站点。
func TestTimelineIsolation(t *testing.T) {
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			title := fmt.Sprintf("独立记录%d", i)
			input := fmt.Sprintf(`[{"version":"custom","title":%q,"date":"今天","features":[{"title":"说明","points":["原文"]}]}]`, title)
			for j := 0; j < 5; j++ {
				rows := NormalizeToolsChangelogTimelineItems(input)
				row := rows[len(rows)-1]
				if row["title"] != title {
					t.Errorf("错误的配置: %v", row)
					return
				}
				row["title"] = "修改副本"
			}
		}(i)
	}
	wg.Wait()
}

// BenchmarkTimeline 分别计量更新记录的后台字符串和公共接口序列化，模拟数据库返回内容相同但内存不同的值。
func BenchmarkTimeline(b *testing.B) {
	values := []string{strings.Clone(toolsChangelogTimelineJSON), strings.Clone(toolsChangelogTimelineJSON)}
	b.Run("Normalize", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			if len(NormalizeToolsChangelogTimelineJSON(values[i%2])) < 10 {
				b.Fatal("记录为空")
			}
		}
	})
	b.Run("PublicJSON", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			if data, err := json.Marshal(PublicToolsChangelogTimelineJSON(values[i%2])); err != nil || len(data) < 10 {
				b.Fatal("公共配置无效")
			}
		}
	})
}

// TestTimelineWireContract 验证直接嵌入和原公共数组在数值、正文与字段上相同，每个响应可独立修改。
func TestTimelineWireContract(t *testing.T) {
	for _, raw := range []string{"", "[]", "[", `[{"version":"v","date":"今天","title":"<a>","ext":{"id":9007199254740993,"big":1e400},"features":[{"title":"项","points":["&"]}]}]`} {
		want := NormalizeToolsChangelogTimelineItems(raw)
		fragment := PublicToolsChangelogTimelineJSON(raw)
		data, err := json.Marshal(map[string]interface{}{"history": fragment})
		if err != nil {
			t.Fatal(err)
		}
		decoder := json.NewDecoder(strings.NewReader(string(data)))
		decoder.UseNumber()
		var got map[string][]map[string]interface{}
		if err := decoder.Decode(&got); err != nil || !reflect.DeepEqual(want, got["history"]) {
			t.Fatalf("公共接口输出不等价: %v", err)
		}
		fragment[0] = '!'
		if PublicToolsChangelogTimelineJSON(raw)[0] != '[' {
			t.Fatal("修改副本影响了公共配置")
		}
	}
}
