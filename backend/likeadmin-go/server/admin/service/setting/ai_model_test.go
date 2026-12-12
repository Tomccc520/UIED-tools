/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-08-25
 */
package setting

import (
	"strings"
	"testing"

	"likeadmin/admin/schemas/req"
)

// TestNormalizeTextProviderModel 函数说明：验证旧 SiliconFlow 模型会自动迁移，自定义模型保持不变。
func TestNormalizeTextProviderModel(t *testing.T) {
	service := settingAiModelService{}
	tests := []struct {
		name     string
		provider string
		model    string
		want     string
	}{
		{name: "迁移已下线的 R1 7B", provider: "siliconflow", model: "deepseek-ai/DeepSeek-R1-Distill-Qwen-7B", want: defaultSiliconFlowModel},
		{name: "迁移旧 DeepSeek V3", provider: "siliconflow", model: "deepseek-ai/DeepSeek-V3", want: defaultSiliconFlowModel},
		{name: "保留用户自定义模型", provider: "siliconflow", model: "custom/provider-model", want: "custom/provider-model"},
		{name: "不修改其他 Provider", provider: "openai", model: "deepseek-ai/DeepSeek-V3", want: "deepseek-ai/DeepSeek-V3"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := service.normalizeTextProviderModel(test.provider, test.model); got != test.want {
				t.Fatalf("normalizeTextProviderModel() = %q, want %q", got, test.want)
			}
		})
	}
}

// TestProviderMigrationProperties 检查全部旧模型及其邻近值，禁止跨渠道改写和重复迁移。
func TestProviderMigrationProperties(t *testing.T) {
	service := settingAiModelService{}
	// 预期值独立于生产映射。误删任一历史 ID 时也要触发失败。
	replacements := map[string]string{
		"deepseek-ai/DeepSeek-R1-Distill-Llama-70B": "deepseek-ai/DeepSeek-V3.2",
		"deepseek-ai/DeepSeek-R1-Distill-Llama-8B":  "deepseek-ai/DeepSeek-V3.2",
		"deepseek-ai/DeepSeek-R1-Distill-Qwen-32B":  "deepseek-ai/DeepSeek-V3.2",
		"deepseek-ai/DeepSeek-R1-Distill-Qwen-14B":  "deepseek-ai/DeepSeek-V3.2",
		"deepseek-ai/DeepSeek-R1-Distill-Qwen-7B":   "deepseek-ai/DeepSeek-V3.2",
		"deepseek-ai/DeepSeek-V3":                   "deepseek-ai/DeepSeek-V3.2",
		"Qwen/Qwen2.5-72B-Instruct":                 "Qwen/Qwen3-32B",
		"THUDM/glm-4-9b-chat":                       "Qwen/Qwen3-8B",
	}
	for old, replacement := range replacements {
		for _, provider := range []string{"siliconflow", " SiliconFLOW ", "other", "siliconflow-test", ""} {
			for _, model := range []string{old, " " + old + " ", old + "-custom", "Pro/" + old, replacement} {
				want := strings.TrimSpace(model)
				if (provider == "siliconflow" || provider == " SiliconFLOW ") && want == old {
					want = replacement
				}
				got := service.normalizeTextProviderModel(provider, model)
				if got != want || service.normalizeTextProviderModel(provider, got) != got {
					t.Fatalf("渠道 %q 输入 %q 得到 %q，期望稳定为 %q", provider, model, got, want)
				}
				if provider == "" {
					continue
				}
				raw := aiProviderConfig{
					Provider: provider, Label: "文案" + old, Description: "历史 " + old,
					DefaultModel: model, ApiKey: "fixture-" + old, BaseURL: "https://example.invalid/" + old,
					Models: []aiProviderModelOption{
						{Label: old, Value: model, Desc: old, MaxTokens: 307},
						{Label: "重复", Value: want, MaxTokens: 1},
					},
				}
				merged := service.mergeProviderConfigsWithDefaults([]aiProviderConfig{raw})
				found := 0
				for _, item := range merged {
					if item.Provider != strings.TrimSpace(provider) {
						continue
					}
					found++
					if item.DefaultModel != want || item.Label != raw.Label || item.Description != raw.Description ||
						item.ApiKey != raw.ApiKey || item.BaseURL != raw.BaseURL || len(item.Models) != 1 {
						t.Fatalf("渠道 %q 未隔离非模型字段或未正确去重 %q", provider, model)
					}
					options := service.getProviderModelOptions(item)
					if len(options) != 1 || options[0].Value != want || options[0].Label != old ||
						options[0].Desc != old || options[0].MaxTokens != 307 || !service.isProviderModelAllowed(item, got) {
						t.Fatalf("渠道 %q 模型选项和请求允许列表不一致 %q", provider, model)
					}
					item.DefaultModel = "另一个模型"
					if !service.isProviderModelAllowed(item, got) {
						t.Fatal("非默认的已迁移模型被错误拒绝", got)
					}
				}
				if found != 1 || raw.Models[0].Value != model {
					t.Fatal("渠道丢失、重复或修改了原始选项", provider)
				}
			}
		}
	}
}

// TestNormalizeProviderReqsKeepsFetchedModels 函数说明：验证通过 Key 获取的模型列表保存后仍会保留并去重。
func TestNormalizeProviderReqsKeepsFetchedModels(t *testing.T) {
	service := settingAiModelService{}
	providers := service.normalizeProviderReqs([]req.SettingAiProviderConfigReq{
		{
			Provider:     "siliconflow",
			Label:        "SiliconFlow",
			Enabled:      true,
			IsDefault:    true,
			BaseURL:      "https://api.siliconflow.cn/v1",
			ApiKey:       "test-key",
			DefaultModel: defaultSiliconFlowModel,
			Models: []req.SettingAiProviderModelOptionReq{
				{Label: "DeepSeek V3.2", Value: defaultSiliconFlowModel, MaxTokens: 8000},
				{Label: "重复模型", Value: defaultSiliconFlowModel, MaxTokens: 8000},
			},
		},
	})
	if len(providers) == 0 || len(providers[0].Models) != 1 {
		t.Fatalf("模型列表未正确持久化去重: %#v", providers)
	}
	options := service.getProviderModelOptions(providers[0])
	if len(options) != 1 || options[0].Value != defaultSiliconFlowModel {
		t.Fatalf("Provider 响应未优先使用已获取模型: %#v", options)
	}
}

// TestProviderModelAllowed 函数说明：验证前台只能调用默认模型或后台已获取的模型，拒绝任意模型 ID。
func TestProviderModelAllowed(t *testing.T) {
	service := settingAiModelService{}
	provider := aiProviderConfig{
		Provider:     "siliconflow",
		DefaultModel: defaultSiliconFlowModel,
		Models: []aiProviderModelOption{
			{Label: "Qwen3", Value: "Qwen/Qwen3-8B", MaxTokens: 8000},
		},
	}
	if !service.isProviderModelAllowed(provider, defaultSiliconFlowModel) {
		t.Fatal("默认模型应允许调用")
	}
	if !service.isProviderModelAllowed(provider, "Qwen/Qwen3-8B") {
		t.Fatal("后台模型列表中的模型应允许调用")
	}
	if service.isProviderModelAllowed(provider, "untrusted/expensive-model") {
		t.Fatal("后台未允许的模型不应调用")
	}
}

// TestAiProviderPromptSizeLimit 函数说明：验证 AI 消息总长度超过限制时会被拒绝。
func TestAiProviderPromptSizeLimit(t *testing.T) {
	if !isAiProviderPromptSizeAllowed([]req.CommonAiProviderChatMessageReq{{Role: "user", Content: "正常内容"}}) {
		t.Fatal("正常消息应通过长度校验")
	}
	if isAiProviderPromptSizeAllowed([]req.CommonAiProviderChatMessageReq{{Role: "user", Content: strings.Repeat("x", maxAiProviderPromptBytes+1)}}) {
		t.Fatal("超长消息应被拒绝")
	}
}

// TestProviderPromptBoundary 验证角色与消息按 UTF-8 字节合计，拆分消息不能改变同一总长度的判定。
func TestProviderPromptBoundary(t *testing.T) {
	for _, unit := range []string{"x", "字", "🌙"} {
		for _, parts := range []int{1, 2, 7, 32} {
			for _, delta := range []int{-4, -1, 0, 1, 4} {
				total := maxAiProviderPromptBytes + delta
				left := total - 4*parts
				var messages []req.CommonAiProviderChatMessageReq
				for i := 0; i < parts; i++ {
					n := left / (parts - i)
					text := strings.Repeat(unit, n/len(unit)) + strings.Repeat("a", n%len(unit))
					messages = append(messages, req.CommonAiProviderChatMessageReq{Role: "user", Content: text})
					left -= n
				}
				if isAiProviderPromptSizeAllowed(messages) != (delta <= 0) {
					t.Fatalf("字节数=%d，消息数=%d，字符=%s", total, parts, unit)
				}
			}
		}
	}
	if isAiProviderPromptSizeAllowed(nil) {
		t.Fatal("空消息不应通过")
	}
}

// TestMattingDisplayIsolation 穷举两种渠道顺序与独立的文案状态，正常字段、密钥及接口地址不能被默认值覆盖。
func TestMattingDisplayIsolation(t *testing.T) {
	samples := []struct {
		text     string
		fallback bool
	}{{"", true}, {"   ", true}, {"???", true}, {"前�后", true}, {"中文", false}, {"文案??", false}, {"🧩", false}, {"帮助?a=1&b=?", false}}
	service := settingAiModelService{}
	for _, reverse := range []bool{false, true} {
		for _, label := range samples {
			for _, desc := range samples {
				var input []aiMattingProviderConfig
				for _, provider := range []string{"aliyun", "koukoutu"} {
					input = append(input, aiMattingProviderConfig{
						Provider: provider, Label: label.text, Description: desc.text,
						ApiURL: "https://example.invalid/?name=" + provider, ApiKey: "fixture-" + provider,
					})
				}
				if reverse {
					input[0], input[1] = input[1], input[0]
				}
				original := append([]aiMattingProviderConfig(nil), input...)
				got := service.mergeMattingProviderConfigsWithDefaults(input)
				if len(got) != 2 {
					t.Fatal("渠道缺失或重复")
				}
				for i, item := range got {
					if input[i] != original[i] {
						t.Fatal("读取结果修改了原始配置")
					}
					base := defaultMattingProviderConfigs[i]
					wantLabel, wantDesc := label.text, desc.text
					if label.fallback {
						wantLabel = base.Label
					}
					if desc.fallback {
						wantDesc = base.Description
					}
					if item.Provider != base.Provider || item.Label != wantLabel || item.Description != wantDesc ||
						item.ApiKey != "fixture-"+base.Provider || item.ApiURL != "https://example.invalid/?name="+base.Provider {
						t.Fatalf("渠道错配或文案被覆盖: %s / %q / %q", base.Provider, label.text, desc.text)
					}
				}
			}
		}
	}
}

// TestProviderSelection 穷举三项渠道的停用、缺地址、缺密钥、缺模型及就绪状态，以及四种默认选择。
func TestProviderSelection(t *testing.T) {
	service := settingAiModelService{}
	for mask := 0; mask < 125; mask++ {
		for preferred := -1; preferred < 3; preferred++ {
			var items []aiProviderConfig
			firstEnabled, ready := -1, -1
			value := mask
			for i, name := range []string{"a", "b", "c"} {
				state := value % 5
				value /= 5
				row := aiProviderConfig{Provider: name, Enabled: state != 0, IsDefault: i == preferred,
					BaseURL: "https://example.invalid/", ApiKey: "fixture", DefaultModel: "main"}
				switch state {
				case 1:
					row.BaseURL = " "
				case 2:
					row.ApiKey = ""
				case 3:
					row.DefaultModel = ""
				case 4:
					if ready < 0 || i == preferred {
						ready = i
					}
				}
				if state != 0 && firstEnabled < 0 {
					firstEnabled = i
				}
				items = append(items, row)
			}
			var wantProxy, wantDisplay *aiProviderConfig
			if ready >= 0 {
				wantProxy, wantDisplay = &items[ready], &items[ready]
			} else if firstEnabled >= 0 {
				wantDisplay = &items[firstEnabled]
			}
			if service.pickReadyTextProvider(items) != wantProxy || service.pickCurrentTextProvider(items) != wantDisplay {
				t.Fatalf("显示与请求渠道错误: 状态=%d 默认=%d", mask, preferred)
			}
		}
	}
}

// TestCustomProviderOrder 任意自建渠道顺序与显式默认项在重复合并后保持稳定，模板不能抢占选择。
func TestCustomProviderOrder(t *testing.T) {
	service := settingAiModelService{}
	for _, order := range []string{"abc", "acb", "bac", "bca", "cab", "cba"} {
		for preferred := -1; preferred < 3; preferred++ {
			items := []aiProviderConfig{}
			for i, name := range order {
				items = append(items, aiProviderConfig{Provider: string(name), Label: string(name), Enabled: true,
					IsDefault: preferred == i, BaseURL: "https://example.invalid", ApiKey: "fixture", DefaultModel: "main"})
			}
			want := order[:1]
			if preferred >= 0 {
				want = order[preferred : preferred+1]
			}
			for repeat := 0; repeat < 3; repeat++ {
				items = service.mergeProviderConfigsWithDefaults(items)
				got := service.pickCurrentTextProvider(items)
				if got == nil || got.Provider != want || len(items) != len(defaultAiProviderConfigs)+3 {
					t.Fatalf("选择发生变化: 顺序=%s 默认=%d 次数=%d", order, preferred, repeat)
				}
				for i, name := range order {
					if items[len(defaultAiProviderConfigs)+i].Provider != string(name) {
						t.Fatal("自建渠道乱序", order)
					}
				}
			}
		}
	}
}
