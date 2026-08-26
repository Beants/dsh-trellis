# Unit test plan — settings-hot-reload

> 目标文件 `lib/settings.js`（新）+ `lib/status-route.js`（getConfig 形态）。

## UT-001 createEffectiveConfig 无 provider 回退

- fake ctx.inject 不触发回调（记录调用但不执行）
- get() 返回 schema 规范化 base（含默认值 statusCard=true 等）

## UT-002 层级解析：user 覆盖 base

- fake settings.register 返回 scope，scope.get() → {statusCard:false,...}
- cfg.get() 返回 scope 值（user 文档覆盖 entry config）

## UT-003 scope.get() 返回 undefined 回退 base

## UT-004 register 抛错回退 + warn

- fake register 抛 Error；断言 logger.warn 被调用、get() 返回 base、不抛

## UT-005 watch 订阅与解除

- fake scope.watch(cb) 记录回调；cfg.watch(fn) 后触发 scope 回调 → fn 被调
- 无 provider 时 cfg.watch(fn) 返回 no-op（调用不报错，disposer 可调用）

## UT-006 namespace 与 base 传递

- register 收到 ns='dsh-trellis'、schema 引用相同、base 为规范化对象

## UT-007 路由 getConfig 活性（stallMinutes）

- handler 以 {mountPath, getConfig} 构造；fake 请求经 node 级 harness（或
  直接驱动 computeStatus 路径）断言阈值变化前后 stall 判定不同
  （用既有 api 测试的 fixture 风格：构造 stalled 任务，阈值 15→0）

## UT-008 路由旧值形态兼容

- {stallMinutes: X} 直接构造 → 行为与 getConfig 等价（回归保护）
