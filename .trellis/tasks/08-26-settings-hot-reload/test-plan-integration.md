# Integration test plan — settings-hot-reload

## IT-001 settings → 生效配置 → 路由全链路

- fake ctx（inject 立即回调）+ fake settings 服务（register 返回可变 scope）
- createEffectiveConfig → createStatusRouteHandler({getConfig: cfg.get})
- 同一 handler 两次请求，期间改 fake scope 的 stallMinutes 值
- 断言两次 /api/status 响应中 stall 相关字段随阈值变化

## IT-002 statusCard watch 挂/卸路由

- fake webServer.register/unregister + cfg.watch 真实联动
- scope 值 statusCard true→false：register 恰好一次、disposer 被调
- false→true：重新注册

## IT-03 bundle 契约

- package.json dsh.client.inject 含 "@deepseek-ai/dsh-client-runtime" 与
  "@deepseek-ai/dsh-client-ui-settings"
- lib/client.js 头部 wrapper 三行形状不变；bundle 含 settingsScope 字符串
  与 settings.plugins.tab 注册

## IT-04 命令 pythonCommand 活性

- fake invocation + 可变 cfg（pythonCommand 切换）→ handleStatus 两次调用
  使用不同解释器（fake execFile 验证参数）——可降为 UT 级 stub 验证
