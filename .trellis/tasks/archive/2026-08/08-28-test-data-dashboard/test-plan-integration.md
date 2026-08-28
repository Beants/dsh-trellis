# 集成测试方案 (Integration Test Plan) — 测试数据上板

> Generated from: `prd.md` + `design.md`
> Date: 2026-08-28
> Scope: 真实路由调用 + bundle 重建 + 全仓回归；无浏览器/DB

## 测试场景 (Test Scenarios)

| Scenario ID | 场景名称 | 业务流程 | 关联用例 |
|-------------|---------|---------|---------|
| S-I1 | 路由端到端 | 真实任务（本仓 08-28-test-counts-artifact-first 存量数据）→ status 路由 → testData 断言 | IT-001 |
| S-I2 | bundle 与回归 | build:client 含标记 + npm 全绿 + pyunit 不受影响 | IT-002 |

## 涉及范围 (Affected Surface)

**接口 / APIs**

| Method | Endpoint | 请求头 | 方向 | 说明 |
|--------|----------|-------|------|------|
| 内部 | status 路由处理函数（既有端点，扩 payload） | 无 | 入站 | testData 段断言 |
| CLI | `npm run build:client` | 无 | 入站 | bundle 重建 |
| CLI | `node --test test/unit/*.test.mjs`、`node --test test/api/*.test.mjs`、`python3 -m unittest discover -s .trellis/workflows/ai-native-harness-dev/tests` | 无 | 入站 | 全量回归 |

**环境前置 / Environment**

| 项 | 值 |
|----|----|
| 环境标识 | local |
| 数据源 | 本仓真实任务目录（08-28-test-counts-artifact-first：report.json bySuite 含 pyunit 225）+ tmp fixture |
| 测试数据 | 存量真数据 + tmp 自造（用毕清理） |

## Coverage Matrix

| Requirement | Test Cases | Type | 自动化方式 |
|-------------|-----------|------|-----------|
| AC-US003/004/006 数据可达 | IT-001 | COMPOSITE | API-Script |
| US-005 探针在真实任务数据上的行为 | IT-001 | COMPOSITE | API-Script |
| §4 bundle 标记 + 全量回归 | IT-002 | COMPOSITE | API-Script |

## Test Cases

### IT-001: 真实任务数据经路由可达

- **Scenario**: S-I1
- **Source**: prd.md §2 US-003/004/005/006
- **Type**: COMPOSITE
- **自动化方式**: API-Script（node --test 驱动路由处理函数）
- **环境**: local
- **测试步骤 (Steps)**:
  1. 以本仓真实任务 `08-28-test-counts-artifact-first`（已归档，report.json/attribution.json 齐备）为 fixture
  2. 调用 status 路由处理函数
  3. 断言: `testData.testStats.bySuite.pyunit == 225`、`totalCases == 509`、`runs` 含 parsed
  4. 断言: `testData.attribution.byGate` 含 `unit/api/pyunit/baseline/readiness`
  5. 探针：该任务 unit/api/pyunit 均 parsed → 断言: 无 `test-count-provenance` WARN 项
  6. 对照组：tmp 任务 inline-only → WARN 项含命令 id
- **数据还原 (Restore)**: tmp 用毕 `rm -rf`；真实任务目录只读
- **Expected Result**: 全部断言为真
- **Pass Criteria**: 全部断言为真

### IT-002: bundle 标记 + 全量回归

- **Scenario**: S-I2
- **Source**: prd.md §4
- **Type**: COMPOSITE
- **自动化方式**: API-Script
- **环境**: local
- **测试步骤 (Steps)**:
  1. `npm run build:client`，断言: exit 0
  2. 断言: `lib/client.js` 含新标记串（如 `test-count-provenance`、统计卡 marker、provenance 徽标文案）
  3. `npm test`，断言: `# fail 0`
  4. `python3 -m unittest discover -s .trellis/workflows/ai-native-harness-dev/tests`，断言: `Ran 225 / OK`（模板域零影响）
  5. `git status --short` 触及面核对，断言: 仅白名单文件
- **数据还原 (Restore)**: 无需清理
- **Expected Result**: 全部断言为真
- **Pass Criteria**: 全部断言为真
