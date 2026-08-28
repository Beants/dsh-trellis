# 集成测试方案 (Integration Test Plan) — test-like 一致性收尾

> Generated from: `prd.md`
> Date: 2028-08-28
> Scope: 双仓回归 + 全链冒烟

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 业务流程 | 关联用例 |
|-------------|---------|---------|---------|
| S-I1 | 双仓同构与全量回归 | marketplace pyunit 与本地同构、npm 全绿、对账无新增 | IT-001 |
| S-I2 | 三处判定端到端一致 | 同一 jsonl 同时喂 report_store 与探针路径，归类一致 | IT-002 |

## 涉及范围 (Affected Surface)

**接口 / APIs**

| Method | Endpoint | 请求头 | 方向 | 说明 |
|--------|----------|-------|------|------|
| CLI | `python3 -m unittest discover -s tests`（MP 与本地） | 无 | 入站 | 双仓同构 |
| CLI | `delivery_checklist.py --task` / `report_store.py record-check --task` | 无 | 入站 | 同一批事件的两侧消费 |

**环境前置 / Environment**

| 项 | 值 |
|----|----|
| 环境标识 | local |
| 测试数据 | tmp 自造项目（同前任务布局）；真实归档任务只读对照 |

## Coverage Matrix

| Requirement | Test Cases | Type | 自动化方式 |
|-------------|-----------|------|-----------|
| §4 约束（七步 3/5/7） | IT-001 | COMPOSITE | API-Script |
| AC-US001-4: 两侧归类不可能不一致 | IT-002 | COMPOSITE | API-Script |

## Test Cases

### IT-001: 双仓同构 + npm 回归 + 对账

- **Scenario**: S-I1
- **Source**: prd.md §4
- **Type**: COMPOSITE
- **自动化方式**: API-Script
- **环境**: local
- **测试步骤 (Steps)**:
  1. MP 侧 unittest discover，断言: OK 记录 Ran 数
  2. 本地同命令，断言: OK 且 Ran 数相同
  3. `npm test`，断言: `# fail 0`
  4. 触及文件 cmp IDENTICAL；全量对账无新增 drift
- **数据还原 (Restore)**: 无需清理
- **Expected Result**: 全部断言为真
- **Pass Criteria**: 全部断言为真

### IT-002: 同一批事件两侧归类一致

- **Scenario**: S-I2
- **Source**: prd.md §2 US-001 AC-4
- **Type**: COMPOSITE
- **自动化方式**: API-Script
- **环境**: local
- **测试步骤 (Steps)**:
  1. tmp 项目：plan 含 `skill-tests`（test-like）与 `lint`（非）各一命令；jsonl 各一条 pass 事件（skill-tests 带 metrics）
  2. `report_store.py record-check demo`，断言: `bySuite` 含 `skill-tests` 不含 `lint`
  3. `delivery_checklist.py --task demo`，断言: 探针**静默**（skill-tests parsed 已 covered；lint 非 test-like 本就不在探针范围——2026-08-28 修正：初版断言误期待 lint 被点名）
- **数据还原 (Restore)**: `rm -rf "$T"`
- **Expected Result**: 全部断言为真
- **Pass Criteria**: 全部断言为真
