package common

import (
	"context"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"reflect"
	"strings"
	"testing"
	"testing/quick"
	"time"

	"likeadmin/admin/schemas/req"
)

// checkRuntimeProperty 采用固定的生成器种子，发生反例时由 quick 报出可重放的实参。
func checkRuntimeProperty(t *testing.T, property interface{}) {
	t.Helper()
	if err := quick.Check(property, &quick.Config{MaxCount: 512, Rand: rand.New(rand.NewSource(307))}); err != nil {
		t.Fatal(err)
	}
}

// TestRankingConservation 别名、带参数路径和重复行在任意排序下都应该合并计数，未知工具不会进入结果。
func TestRankingConservation(t *testing.T) {
	catalog := indexToolRankingCatalog([]toolRankingCatalogItem{
		{ToolKey: "ai-perler", RoutePath: "/tools/ai-perler", ToolURL: "/tools/ai-perler", ToolTitle: "拼豆"},
		{ToolKey: "other", RoutePath: "/tools/other", ToolURL: "/tools/other", ToolTitle: "其他"},
	})
	checkRuntimeProperty(t, func(a, b, c, d uint16, mode uint8) bool {
		rows := []toolRankingListRow{
			{ToolKey: "AI-PERLER-FOCUS", ToolURL: "/tools/other", ViewCount: int64(a), StartCount: int64(b)},
			{ToolURL: "/tools/ai-perler/focus/?from=x#tab", ViewCount: int64(c), DownloadCount: int64(d)},
			{ToolKey: "other", ToolURL: "/tools/other", SuccessCount: int64(b)},
			{ToolKey: "nav", ToolURL: "/tools/nav", ViewCount: 99999999},
		}
		order := []string{"score", "view", "success", "start", "download"}[mode%5]
		got := reconcileToolRankingListRows(rows, catalog)
		if len(got) != 2 {
			return false
		}
		for _, row := range got {
			if row.ToolKey == "ai-perler" && (row.ViewCount != int64(a)+int64(c) || row.StartCount != int64(b) || row.DownloadCount != int64(d)) {
				return false
			}
		}
		before := buildToolRankingSortedList(got, order, 2)
		rows[0], rows[2] = rows[2], rows[0]
		after := buildToolRankingSortedList(reconcileToolRankingListRows(rows, catalog), order, 2)
		return reflect.DeepEqual(before, after) && before[0]["rank"] == 1 && before[1]["rank"] == 2
	})
}

// TestRankingIdentity 验证路径规范化的幂等性、别名一致性和完整查询剥离。
func TestRankingIdentity(t *testing.T) {
	checkRuntimeProperty(t, func(n uint8, query string) bool {
		path := "/tools/ai-perler/focus" + strings.Repeat("/", int(n%8)) + "?arg=" + query + "#preview"
		key := canonicalToolRankingRoutePath(path)
		return key == "/tools/ai-perler" && canonicalToolRankingRoutePath(key) == key
	})
}

// TestTranslationStatus 同时存在两个业务状态时，两者都成功才可返回译文，与 HTTP 成功无关。
func TestTranslationStatus(t *testing.T) {
	for _, a := range []string{"200", `"200"`, "0", "201", "400", "500", `"403"`} {
		for _, b := range []string{"200", `"200"`, "-1", "404", "503", `"429"`} {
			body := fmt.Sprintf(`{"code":%s,"responseStatus":%s,"responseData":{"translatedText":"译文"},"msg":"提示"}`, a, b)
			ok := strings.Trim(a, `"`) == "200" && strings.Trim(b, `"`) == "200"
			if (parseTranslationResult([]byte(body)).Text == "译文") != ok {
				t.Fatal(body)
			}
		}
	}
}

// TestCopywritingFallbackProperty 穷举两路上游的响应组合，首个有效正文必须短路返回，全失败只允许站内文案。
func TestCopywritingFallbackProperty(t *testing.T) {
	type response struct {
		status int
		body   string
		text   string
	}
	cases := []response{
		{200, `{"code":200,"data":[{"hitokoto":"  正文一 "}],"msg":"获取成功"}`, "正文一"},
		{200, `{"code":"1","msg":"正文二"}`, "正文二"},
		{200, `{"code":0,"content":"正文三"}`, "正文三"},
		{200, "\ufeff  正文四\n", "正文四"},
		{200, `{"code":500,"msg":"错误提示","text":"假正文"}`, ""},
		{200, `{"code":200,"msg":"获取成功"}`, ""},
		{200, `{"data":`, ""},
		{200, "<html>错误页</html>", ""},
		{200, strings.Repeat("x", copywritingMaxBodyBytes+1), ""},
		{204, "", ""},
		{503, "服务不可用", ""},
		{0, "", ""},
	}
	for i, a := range cases {
		for j, b := range cases {
			pair, calls := [2]response{a, b}, 0
			client := &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				if calls >= len(pair) || r.URL.String() != copywritingYiyanUpstreams[calls] {
					t.Fatalf("组合 %d/%d 错误请求次序 %d", i, j, calls)
				}
				item := pair[calls]
				calls++
				if item.status == 0 {
					return nil, context.DeadlineExceeded
				}
				return &http.Response{StatusCode: item.status, Body: io.NopCloser(strings.NewReader(item.body))}, nil
			})}
			got, err := (&copywritingService{client: client}).Yiyan(context.Background())
			want, count := a.text, 1
			if want == "" {
				want, count = b.text, 2
			}
			match := got.Source == "upstream" && got.Text == want
			if want == "" {
				match = false
				for _, local := range copywritingYiyanFallbacks {
					match = match || (got.Source == "fallback" && got.Text == local && got.Text != "")
				}
			}
			if err != nil || calls != count || !match {
				t.Fatalf("组合 %d/%d 请求 %d 次，来源 %q，正文字节 %d，错误 %v", i, j, calls, got.Source, len(got.Text), err)
			}
		}
	}
}

// TestVideoDeliveryProperty 速度选项只能影响编码速度，阈值两侧的文件选择与以字节为单位的整型判定相符。
func TestVideoDeliveryProperty(t *testing.T) {
	checkRuntimeProperty(t, func(size uint32, adjust int8, suffix string) bool {
		original := int64(size%524288000) + 1
		output := original*98/100 + int64(adjust)
		keep := output <= 0 || output*100 >= original*98
		if shouldKeepOriginalVideo(original, output) != keep {
			return false
		}
		name := "片头 加号+;" + suffix + ".mov"
		for _, speed := range []string{"fast", "balanced"} {
			args := buildVideoCompressArgs(name, "output.mp4", VideoCompressOptions{Speed: speed})
			inputPreserved := false
			for i, flag := range args {
				if flag == "-i" && i+1 < len(args) && args[i+1] == name {
					inputPreserved = true
				}
			}
			if !inputPreserved || !strings.Contains(strings.Join(args, " "), "-crf 26 ") {
				return false
			}
		}
		return true
	})
}

// BenchmarkRanking 以当前目录规模模拟命中缓存后的埋点与榜单校准，排除数据库和网络耗时。
func BenchmarkRanking(b *testing.B) {
	items := make([]toolRankingCatalogItem, 334)
	rows := make([]toolRankingListRow, len(items))
	for i := range items {
		key := fmt.Sprintf("tool-%d", i)
		items[i] = toolRankingCatalogItem{ToolKey: key, RoutePath: "/tools/" + key, ToolURL: "/tools/" + key}
		rows[i] = toolRankingListRow{ToolKey: key, ViewCount: 1}
	}
	toolRankingCatalogCache.catalog = indexToolRankingCatalog(items)
	toolRankingCatalogCache.expiresAt = time.Now().Unix() + 300
	defer func() { toolRankingCatalogCache.catalog = toolRankingCatalog{}; toolRankingCatalogCache.expiresAt = 0 }()
	srv := &toolRankingService{}
	b.Run("TrackMeta", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			key := items[i%len(items)].ToolKey
			if srv.resolveToolRankingMeta(req.CommonToolRankingTrackReq{ToolKey: key}).ToolKey != key {
				b.Fatal("工具身份错误")
			}
		}
	})
	b.Run("Reconcile", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			if len(reconcileToolRankingListRows(rows, srv.getToolRankingCatalog())) != len(items) {
				b.Fatal("榜单漏项")
			}
		}
	})
}

// TestRankingIndexEquivalence 穷举带重复键、重复路径和空字段的三项目录，对照旧版两轮顺序扫描。
func TestRankingIndexEquivalence(t *testing.T) {
	keys, paths := []string{"", "x", "y"}, []string{"", "/tools/a", "/tools/b"}
	for mask := 0; mask < 729; mask++ {
		var items []toolRankingCatalogItem
		for n := mask; len(items) < 3; n /= 9 {
			items = append(items, toolRankingCatalogItem{ToolKey: keys[n%3], RoutePath: paths[n/3%3], ToolTitle: fmt.Sprint(len(items))})
		}
		catalog := indexToolRankingCatalog(items)
		for _, key := range keys {
			for _, path := range paths {
				var want toolRankingCatalogItem
				for _, item := range items {
					if key != "" && item.ToolKey == key {
						want = item
						break
					}
					if path != "" && path == item.RoutePath && want.ToolTitle == "" {
						want = item
					}
				}
				if got, ok := catalog.lookup(key, path); got != want || ok != (want.ToolTitle != "") {
					t.Fatalf("目录=%v 键=%q 路径=%q 实际=%v 预期=%v", items, key, path, got, want)
				}
			}
		}
	}
}

// TestConsoleVisitorWindow 验证乱序、跨年和闰日的最近十五天窗口，越界记录不得挤掉当天数据。
func TestConsoleVisitorWindow(t *testing.T) {
	checkRuntimeProperty(t, func(day, mask uint16) bool {
		end := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, int(day))
		var rows []consoleVisitorMetric
		for i := -1; i <= 15; i++ {
			if i >= 0 && i < 15 && mask&(1<<i) == 0 {
				continue
			}
			date := end.AddDate(0, 0, -i).Format("2006-01-02")
			rows = append(rows, consoleVisitorMetric{StatDate: " " + date + " ", ViewCount: int64(i + 10)})
		}
		dates, visits := buildConsoleVisitorSeries(end, rows)
		if len(dates) != 15 || len(visits) != 15 {
			return false
		}
		for i := 0; i < 15; i++ {
			var want int64
			if mask&(1<<i) != 0 {
				want = int64(i + 10)
			}
			if visits[14-i] != want || dates[14-i] != end.Add(-time.Duration(i)*24*time.Hour).Format("2006-01-02") {
				return false
			}
		}
		return true
	})
}
