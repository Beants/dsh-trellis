# Unit Test Plan — 08-27-contract-duality-tests

（本任务为纯测试任务：测试即交付物。下表既是覆盖矩阵也是交付清单。）

| 用例 | 覆盖 | 分级 |
|---|---|---|
| UT-401 | US-001 AC1：bundle fetch 面提取器（含 ASCII 转义容忍）→ 对宿主路由面 ⊆ 断言 | must |
| UT-402 | US-001 AC2：`data.*` 消费字段提取 ⊆ 载荷组装键；`{trellis:false}` 分支豁免清单化 | must |
| UT-403 | US-001 AC3：不可静态解析项进显式 ignore（附理由），断言清单非空时每条有注释 | must |
| UT-404 | US-002 AC1：index 链接存在性 + 同层文件被引用（双向） | must |
| UT-405 | US-002 AC2：TBD/placeholder 扫描（围栏跳过）；豁免清单机制 | must |
| UT-406 | NFR：失败输出含文件+片段（非笼统）——以故意注入违规的 fixture 断言消息内容 | should |

要点：UT-401/402 的「面提取」须做成可导出的纯函数（放测试文件内导出或 test/lib），fixture 驱动自测，避免正则本身成为未测代码。
