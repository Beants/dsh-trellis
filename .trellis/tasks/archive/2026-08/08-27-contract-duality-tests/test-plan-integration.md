# Integration Test Plan — 08-27-contract-duality-tests

| 用例 | 覆盖 | 分级 |
|---|---|---|
| IT-401 | 对偶测试对当前真实代码库跑：全绿（若有违例→报告主会话裁决：修源或批准豁免） | must |
| IT-402 | spec-consistency 对当前 spec 层跑：全绿（D1 新增的 pitfalls 文档已被 index 登记即自然通过） | must |
| IT-403 | 既有回归：全量 npm test 绿（新测试并入默认发现路径） | must |
