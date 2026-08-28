# Workflow Config Extension Design

## Status

对未来 Trellis CLI 能力的设计提案。当前的 AI Native Harness bundle 在安装时
不改写 `.trellis/config.yaml`。

## 问题

一个 workflow bundle 能把脚本装到 `.trellis/workflows/<id>/` 下，但无法安全地
启用调用这些脚本的 task 生命周期 hook。复制或打补丁 YAML 不安全，因为
`.trellis/config.yaml` 归项目所有，可能已经含有无关的 hook、package 声明、
注释和本地格式。

## 必需属性

1. 即便不接受 config extension，workflow 激活仍有用。
2. 启用一个 extension 需要显式用户意图。
3. YAML 被结构化地解析和修改；不做文本搜索/替换。
4. 既有命令和未知配置键被保留。
5. 重复的启用操作幂等。
6. 冲突的 extension ID 或命令定义在写入前停止。
7. Trellis 记录每个启用的 extension 由哪个 workflow 提供。
8. 切换 workflow 不静默移除或替换已启用的自动化。
9. disable/uninstall 只移除仍与 owned 值一致的条目；本地编辑过的条目需要人工决策。
10. 预览和非交互模式暴露机器可读的计划。

## Manifest 形态

workflow manifest 可声明 extension 而不启用它们：

```json
{
  "version": 2,
  "assets": [],
  "configExtensions": [
    {
      "id": "baseline-snapshots",
      "description": "Capture before/after validation baselines",
      "target": ".trellis/config.yaml",
      "operations": [
        {
          "kind": "append-unique",
          "path": ["hooks", "after_start"],
          "value": "<bundle-relative command>"
        }
      ]
    }
  ]
}
```

manifest 解析必须拒绝未知的 operation kind、非 config 目标、重复的 extension ID、非字符串 hook 值，以及位于显式 allowlist 之外的路径。bundle 相对占位符只有在 bundle 成功 stage 后才解析。

## CLI 流程

```text
trellis workflow --template <id> --enable-extension <extension-id>
trellis workflow --template <id> --enable-extension all --dry-run --json
trellis workflow --disable-extension <workflow-id>/<extension-id>
```

激活与 extension 启用是两个独立的决策。`trellis init -y` 不得隐含同意在每个
task 生命周期事件上运行外部命令。

该命令先构建一个计划，包含：

- 目标文件；
- 当前解析值；
- 新增、no-op 与冲突；
- 解析后的 workflow/bundle 源；
- ownership ledger 变更。

只有无冲突且被显式批准的计划才写入。

## 结构化合并

使用能保留注释和节点顺序的 YAML document API。对
`append-unique`：

1. 解析目标文档，要求目标路径不存在或是 sequence。
2. 比较归一化标量值以判定命令是否完全相同。
3. 若已存在，报告 `unchanged`。
4. 若不存在，append 一个标量节点。
5. 若该路径是其他类型，报告冲突且不写入。
6. 序列化到临时文件，再次解析，然后原子重命名。

合并不得使用正则、行哨兵或整文件替换。

## Ownership Ledger

把 extension ownership 与 `.template-hashes.json` 分开存储，因为配置文件
整体仍归用户所有：

```text
.trellis/.workflow-extensions.json
```

每个条目记录 workflow ID、extension ID、registry source/ref、manifest
digest、目标路径、operation path 和已安装值的确切哈希。disable 只移除当前哈希仍
匹配的值。被修改的值作为用户拥有的冲突报告并保留。

## 切换与更新

- 切换 workflow 时保留已启用的 extension，并报告属于上一个 workflow 的那些。
- 更新 bundle 时预览 extension 变更；绝不只因下载了新 manifest 就重写已启用
  的值。
- 用户显式接受变更后的命令，作为 extension 升级。
- 移除 manifest 声明会把已启用的 extension 标为孤儿，但不自动执行或删除任何
  东西。

## AI Native Harness 映射

`baseline-before-snapshot` 会是一个可选 extension，含一条
`after_start` 命令，使用 `snapshot --phase before --if-missing`，并引用：

```text
.trellis/workflows/ai-native-harness-dev/scripts/baseline.py
```

该 extension 必须要求用户选择目标项目的校验命令。after 快照与 diff 仍是显式
的 workflow 质量门禁；`after_finish` 不是完成信号。在 Trellis 实现本契约之前，
workflow 保留显式的 baseline 步骤，并文档化一种经 review 的人工 YAML 配置。

## 验证

必需的测试包括：配置缺失、既有无关 hook、重复启用、畸形 YAML、节点类型错误、
被修改的 owned 命令、workflow 切换、manifest 升级、disable、dry-run 零写入、
原子失败、Windows 路径/引号，以及注释保留。
