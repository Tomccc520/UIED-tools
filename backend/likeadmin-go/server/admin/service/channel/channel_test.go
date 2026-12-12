/**
 * @copyright Tomda (https://www.tomda.top)
 * @copyright UIED技术团队 (https://fsuied.com)
 * @author UIED技术团队
 * @createDate 2026-12-01
 */
package channel

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"reflect"
	"strings"
	"testing"

	"gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"likeadmin/admin/schemas/req"
)

type channelSaveTestDB struct {
	values   map[string]string
	attempts []string
	failAt   int
	commits  int
}

type channelSaveConn struct {
	db      *channelSaveTestDB
	pending map[string]string
}

// Connect 创建测试事务连接，避免访问实际数据库或注册全局驱动。
func (db *channelSaveTestDB) Connect(context.Context) (driver.Conn, error) { return db.Open("") }

// Driver 提供标准库连接器所需的测试驱动。
func (db *channelSaveTestDB) Driver() driver.Driver { return db }

// Open 创建一个使用同一测试存储的独立连接。
func (db *channelSaveTestDB) Open(string) (driver.Conn, error) { return &channelSaveConn{db: db}, nil }

// Prepare 拒绝未预期的 SQL 调用，测试只走 GORM 实际 UPDATE 路径。
func (conn *channelSaveConn) Prepare(string) (driver.Stmt, error) {
	return nil, errors.New("unexpected prepared statement")
}

// Close 释放测试连接，此连接没有外部资源。
func (conn *channelSaveConn) Close() error { return nil }

// Begin 开始暂存一笔事务内的配置修改。
func (conn *channelSaveConn) Begin() (driver.Tx, error) {
	conn.pending = make(map[string]string)
	return conn, nil
}

// ExecContext 记录真实 SQL 参数并在指定写入次序注入存储错误。
func (conn *channelSaveConn) ExecContext(_ context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	if conn.pending == nil || !strings.HasPrefix(query, "UPDATE ") || len(args) < 3 || args[len(args)-2].Value != "h5_channel" {
		return nil, errors.New("unexpected channel config write")
	}
	name := args[len(args)-1].Value.(string)
	conn.db.attempts = append(conn.db.attempts, name)
	if len(conn.db.attempts) == conn.db.failAt {
		return nil, errors.New("channel config write failed")
	}
	conn.pending[name] = args[0].Value.(string)
	return driver.RowsAffected(1), nil
}

// Commit 将本次事务的全部暂存值写入内存。
func (conn *channelSaveConn) Commit() error {
	for key, value := range conn.pending {
		conn.db.values[key] = value
	}
	conn.db.commits++
	conn.pending = nil
	return nil
}

// Rollback 丢弃尚未提交的整批修改。
func (conn *channelSaveConn) Rollback() error {
	conn.pending = nil
	return nil
}

// TestChannelBatchWritesAreAtomic 验证第二次写入失败时首项也回滚，正常保存三项一次提交且顺序稳定。
func TestChannelBatchWritesAreAtomic(t *testing.T) {
	for _, test := range []struct {
		name   string
		failAt int
		want   map[string]string
	}{
		{"success", 0, map[string]string{"close": "1", "status": "0", "url": "https://new.example/"}},
		{"second field fails", 2, map[string]string{"close": "0", "status": "1", "url": "https://old.example/"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			store := &channelSaveTestDB{
				values: map[string]string{"close": "0", "status": "1", "url": "https://old.example/"},
				failAt: test.failAt,
			}
			sqlDB := sql.OpenDB(store)
			t.Cleanup(func() { _ = sqlDB.Close() })
			db, err := gorm.Open(mysql.New(mysql.Config{Conn: sqlDB, SkipInitializeWithVersion: true}), &gorm.Config{
				DisableAutomaticPing: true,
				Logger:               logger.Default.LogMode(logger.Silent),
			})
			if err != nil {
				t.Fatal(err)
			}
			err = NewChannelService(db).H5Save(req.ChannelH5SaveReq{Status: 0, Close: 1, Url: " https://new.example/ "})
			if (err != nil) != (test.failAt != 0) || !reflect.DeepEqual(store.values, test.want) {
				t.Fatalf("渠道配置发生部分写入: error=%v values=%v", err, store.values)
			}
			wantOrder, wantCommits := []string{"close", "status", "url"}, 1
			if test.failAt != 0 {
				wantOrder, wantCommits = wantOrder[:test.failAt], 0
			}
			if !reflect.DeepEqual(store.attempts, wantOrder) || store.commits != wantCommits {
				t.Fatalf("渠道配置写入顺序或事务数不符: order=%v commits=%d", store.attempts, store.commits)
			}
		})
	}
}
