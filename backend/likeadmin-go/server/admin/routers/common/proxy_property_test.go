/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-12
 */
package common

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"likeadmin/admin/schemas/req"
	"likeadmin/admin/schemas/resp"
	"likeadmin/admin/service/setting"
	"likeadmin/config"
	"likeadmin/core"
)

// TestModelSettingsRoundTrip 从连接私有临时表读取真实配置，比较公开模型、请求体和原始存储，不访问模型上游。
func TestModelSettingsRoundTrip(t *testing.T) {
	if os.Getenv("UIED_TEST_ISOLATED_MYSQL") != "1" || !strings.Contains(config.Config.DatabaseUrl, "@tcp(127.0.0.1:") || config.Config.DbTablePrefix != "la_" {
		t.Skip("需要独立的本机 MySQL 和 UIED_TEST_ISOLATED_MYSQL=1")
	}
	// 固定连接以确保所有读写只发生在临时表上。断开后 MySQL 也会清理该表。
	err := core.GetDB().Connection(func(conn *gorm.DB) error {
		db := conn.Session(&gorm.Session{NewDB: true})
		if err := db.Exec("CREATE TEMPORARY TABLE la_system_config (id INT PRIMARY KEY, type VARCHAR(30), name VARCHAR(60), value LONGTEXT) CHARACTER SET utf8mb4").Error; err != nil {
			return err
		}
		defer db.Exec("DROP TEMPORARY TABLE la_system_config")
		handler := aiModelPublicHandler{srv: setting.NewSettingAiModelService(db)}
		for old, replacement := range map[string]string{
			"deepseek-ai/DeepSeek-V3":   "deepseek-ai/DeepSeek-V3.2",
			"Qwen/Qwen2.5-72B-Instruct": "Qwen/Qwen3-32B",
			"THUDM/glm-4-9b-chat":       "Qwen/Qwen3-8B",
		} {
			for _, provider := range []string{"siliconflow", "openai"} {
				for _, stored := range []string{old, old + "-custom", replacement} {
					want := stored
					if provider == "siliconflow" && stored == old {
						want = replacement
					}
					input := fmt.Sprintf(`[{"provider":%q,"enabled":true,"isDefault":true,"apiKey":"fixture-secret","baseUrl":"https://example.invalid/","defaultModel":%q,"description":%q,"models":[{"label":"自定义","value":%q}]}]`, provider, stored, old, stored)
					if err := db.Exec("REPLACE INTO la_system_config VALUES (1,'ai_model','ai_provider_configs',?)", input).Error; err != nil {
						return err
					}
					out := httptest.NewRecorder()
					ctx, _ := gin.CreateTestContext(out)
					ctx.Request = httptest.NewRequest(http.MethodGet, "/api/common/ai/provider/current?scene=chat", nil)
					handler.currentProvider(ctx)
					var payload struct {
						Code int                               `json:"code"`
						Data resp.SettingAiProviderCurrentResp `json:"data"`
					}
					if err := json.Unmarshal(out.Body.Bytes(), &payload); err != nil {
						return err
					}
					data := payload.Data
					if payload.Code != 200 || !data.Available || data.Provider != provider || data.Description != old ||
						data.DefaultModel != want || len(data.Models) != 1 || data.Models[0].Value != want || strings.Contains(out.Body.String(), "fixture-secret") {
						t.Fatalf("公开配置未按渠道隔离或泄露测试密钥: %s / %s", provider, stored)
					}
					for _, selected := range []string{"", stored, data.Models[0].Value} {
						proxy, err := handler.srv.BuildChatProxyPayload(req.CommonAiProviderChatReq{
							Model: selected, Messages: []req.CommonAiProviderChatMessageReq{{Role: "user", Content: "测试"}},
						})
						if err != nil || proxy.RequestBody["model"] != want || proxy.Provider != provider {
							t.Fatalf("选项、默认值和代理载荷不一致: %s / %s / %s", provider, stored, selected)
						}
					}
					var saved string
					if err := db.Raw("SELECT value FROM la_system_config WHERE id=1").Row().Scan(&saved); err != nil || saved != input {
						t.Fatalf("读取后原始配置发生变化: %s / %s", provider, stored)
					}
				}
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// localProxyFixture 将两个代理指向进程内测试服务器，避免接触真实模型、凭据和计费链路。
type localProxyFixture struct {
	setting.ISettingAiModelService
	url string
}

// BuildChatProxyPayload 返回固定测试正文和回环地址。
func (f localProxyFixture) BuildChatProxyPayload(req.CommonAiProviderChatReq) (setting.AiProviderProxyPayload, error) {
	return setting.AiProviderProxyPayload{BaseURL: f.url, RequestBody: map[string]interface{}{"example": true}}, nil
}

// BuildImageAbilityProxyPayload 返回只接受本机测试上传的模拟能力。
func (f localProxyFixture) BuildImageAbilityProxyPayload(string) (setting.AiImageAbilityProxyPayload, error) {
	return setting.AiImageAbilityProxyPayload{UpstreamURL: f.url, Method: http.MethodPost, TimeoutSeconds: 5}, nil
}

// TestPublicProxyProperty 只在显式指定的本地隔离 Redis 中验证真实代理的状态、响应头和正文，以及榜单计数的分组与窗口边界。
func TestPublicProxyProperty(t *testing.T) {
	if os.Getenv("UIED_TEST_ISOLATED_REDIS") != "1" || !strings.HasPrefix(config.Config.RedisUrl, "redis://127.0.0.1:") {
		t.Skip("需要独立的本机 Redis 和 UIED_TEST_ISOLATED_REDIS=1")
	}
	prefix := config.Config.RedisPrefix
	config.Config.RedisPrefix = fmt.Sprintf("uied-test-%d:", time.Now().UnixNano())
	defer func() { config.Config.RedisPrefix = prefix }()

	for _, code := range []int{200, 201, 400, 429, 502} {
		for _, mime := range []string{"application/json", "application/octet-stream"} {
			text := fmt.Sprintf("{\"status\":%d,\"text\":\"测试\"}", code)
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", mime)
				w.Header().Set("X-Fixture", "origin")
				w.WriteHeader(code)
				fmt.Fprint(w, text)
			}))
			handler := newAiModelPublicHandler(localProxyFixture{url: upstream.URL})
			for _, proxy := range []gin.HandlerFunc{handler.proxyChat, handler.proxyImageAbility} {
				out := httptest.NewRecorder()
				ctx, _ := gin.CreateTestContext(out)
				ctx.Request = httptest.NewRequest(http.MethodPost, "/?ability=test",
					strings.NewReader(`{"messages":[{"role":"user","content":"测试"}]}`))
				ctx.Request.Header.Set("Content-Type", "application/json")
				proxy(ctx)
				res := out.Result()
				res.Body.Close()
				if res.StatusCode != code || res.Header.Get("Content-Type") != mime || res.Header.Get("X-Fixture") != "origin" || out.Body.String() != text {
					t.Errorf("上游 %d %s，代理返回 %d %s，正文长度 %d", code, mime, res.StatusCode, res.Header.Get("Content-Type"), out.Body.Len())
				}
			}
			upstream.Close()
		}
	}

	// 恰好跨分钟时重试一次，不能把新窗口的第一条误判为上一窗口超额。
	for attempt := 0; attempt < 2; attempt++ {
		start := time.Now().Unix() / 60
		for i := int64(1); i <= toolRankingTrackMinuteLimit+1; i++ {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/", nil)
			input := req.CommonToolRankingTrackReq{ToolKey: []string{" A ", "a"}[i%2], EventType: " Start "}
			if allowToolRankingTrack(ctx, input) != (i <= toolRankingTrackMinuteLimit) && time.Now().Unix()/60 == start {
				t.Fatalf("榜单第 %d 项与同一分钟内的额度不一致", i)
			}
			if time.Now().Unix()/60 != start {
				break
			}
		}
		if time.Now().Unix()/60 != start {
			config.Config.RedisPrefix += "retry:"
			continue
		}
		for _, input := range []req.CommonToolRankingTrackReq{{ToolKey: "a", EventType: "download"}, {ToolKey: "b", EventType: "start"}} {
			ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
			ctx.Request = httptest.NewRequest(http.MethodPost, "/", nil)
			if !allowToolRankingTrack(ctx, input) {
				t.Fatal("不同事件或工具不应共用计数")
			}
		}
		return
	}
	t.Fatal("连续两次跨过分钟边界")
}
