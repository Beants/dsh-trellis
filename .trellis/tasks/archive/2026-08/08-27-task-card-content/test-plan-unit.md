# Unit Test Plan — 08-27-task-card-content

| 用例 | 覆盖 | 分级 |
|---|---|---|
| UT-101 | US-001 AC1：`- [ ]`/`- [x]`/`- [X]` 三态 + CRLF 行尾解析 | must |
| UT-102 | US-001 AC1：围栏代码块内的 `- [ ]` 不计入 | must |
| UT-103 | US-001 AC2：`## Goal` 段提取 ≤400；无 Goal 回退标题 ≤200 | must |
| UT-104 | US-001 AC3：无 prd.md / 无 checkbox → ac=[]/acTotal=0/description=""，不抛 | must |
| UT-105 | US-002 AC1：index 前 1200 + 最新 3 journal 各前 1500 + 行数 | must |
| UT-106 | US-002 AC2/AC3：目录缺失 → null；空文件 → 空串+0 行 | must |
| UT-107 | US-002 NFR：开发者名 `../../etc` → basename 净化后路径仍在 workspace/ 内（防穿越断言） | must |
| UT-108 | US-003 AC1：多指针指向同任务 → sessions 去重数组 | must |
| UT-109 | US-003 AC2/AC3：stale 指针忽略；损坏 JSON 跳过且其余正常 | must |
| UT-110 | 集成进 status-source：当前任务响应含 ac/acDone/acTotal/description（fixture 驱动） | must |

要点：UT-101~109 直测 `lib/task-content.js` 纯函数（tmp fixture 目录用 node:test 内建 tmpdir）；UT-110 走 test/api 既有 fake handler 模式。
