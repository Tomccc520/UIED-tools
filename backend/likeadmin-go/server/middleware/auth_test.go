/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-08-26
 */
package middleware

import "testing"

// TestHasCompatiblePermission 函数说明：验证旧角色拥有 Provider 页面权限时可兼容使用新增模型获取接口。
func TestHasCompatiblePermission(t *testing.T) {
	perms := []string{"setting:ai:provider:detail"}
	if !hasCompatiblePermission(perms, "setting:ai:provider:models") {
		t.Fatal("Provider 页面权限应兼容模型获取接口")
	}
	if hasCompatiblePermission(perms, "setting:ai:model:save") {
		t.Fatal("只读页面权限不应越权兼容保存接口")
	}
}

// TestCompatiblePermissionSubsets 枚举角色所有子集，新增模型读取权限只能由直接授权或历史页面读取权限获得。
func TestCompatiblePermissionSubsets(t *testing.T) {
	names := []string{"setting:ai:provider:detail", "setting:ai:provider:models", "setting:ai:provider:save", "setting:ai:model:save", "setting:ai:model:detail", "setting:ai:provider:models:other"}
	for subset := 0; subset < 1<<len(names); subset++ {
		var granted []string
		for i, auth := range names {
			if subset&(1<<i) != 0 {
				granted = append(granted, auth, auth)
			}
		}
		for i, auth := range names {
			want := subset&(1<<i) != 0 || (i == 1 && subset&1 != 0)
			if hasCompatiblePermission(granted, auth) != want {
				t.Fatalf("权限组合=%b 目标=%s", subset, auth)
			}
		}
	}
}
