/**
 * Settings tab — registered into the Plugins settings section
 * (`settings.plugins.tab`, id "dsh-trellis"). Reads/writes the host-side
 * `dsh-trellis` settings namespace through the settingsScope controller
 * (bind({namespace}) from dsh-client-ui-settings), so every edit lands in
 * ~/.dsh/settings.yaml via the standard settings write path (revision-checked
 * mutate) and hot-applies host-side — no restart.
 *
 * Snapshot contract (SettingsScopeController): {status: "loading"|"ready"|
 * "unavailable", value, base, user, revision, writable, mode}. `value` is the
 * resolved layering (schema defaults <- entry config <- user document);
 * a field present in `user` is user-overridden (shows a marker + reset).
 *
 * Visual layer follows src-client/theme.js tokens (no raw color literals).
 */
import React, { useCallback, useSyncExternalStore } from "react";
import { RADIUS, SPACE, FONT, tc } from "./theme.js";

/** Field descriptors: key order is the form order; labels are zh (bundled). */
const FIELDS = [
  {
    key: "statusCard",
    type: "bool",
    label: "Web 状态卡",
    hint: "会话状态胶囊与 trellis workflow 标签页（含 /trellis-card 端点）；关闭即时卸载路由",
  },
  {
    key: "injectWorkflowState",
    type: "bool",
    label: "每轮工作流状态注入",
    hint: "对新建会话生效（已开启的会话保持现状直至重启）",
  },
  {
    key: "stallMinutes",
    type: "number",
    label: "卡住判定（分钟）",
    hint: "无活动超过该分钟且存在未解决失败时，卡片提示「疑似卡住」",
  },
  {
    key: "circuitBreakerThreshold",
    type: "number",
    label: "回退熔断阈值",
    hint: "meta.rollbacks.count 达到该值触发熔断警示（默认 3）",
  },
  {
    key: "pythonCommand",
    type: "text",
    label: "Python 解释器",
    hint: "运行 .trellis/scripts 的命令；Windows 上设为 python",
  },
  {
    key: "workflowSectionOrder",
    type: "number",
    label: "提示段顺序",
    hint: "systemPrompt section 的 order（默认 -97，越靠前渲染越早）；新会话生效",
  },
];

/** Per-field write feedback state ("saving" | "saved" | "failed" | null). */
const FEEDBACK_TEXT = {
  saving: "保存中…",
  saved: "已保存",
  failed: "保存失败",
};

/**
 * One field row: label + control + override marker + reset + write feedback.
 * Commits are immediate (settings writes are revision-checked server-side);
 * text/number inputs commit on blur/Enter so typing does not spam the queue.
 */
function FieldRow({ field, value, overridden, writable, onSet, onUnset, feedback }) {
  const commit = useCallback(
    (next) => {
      if (next === value) return;
      onSet(field.key, next);
    },
    [field.key, value, onSet],
  );

  let control = null;
  if (field.type === "bool") {
    const on = value === true;
    control = (
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={!writable}
        onClick={() => commit(!on)}
        style={{
          width: 34,
          height: 19,
          borderRadius: RADIUS.pill,
          border: `1px solid ${on ? tc.accent : tc.hairline}`,
          background: on ? tc.accentSoft : tc.surface2,
          position: "relative",
          cursor: writable ? "pointer" : "not-allowed",
          padding: 0,
          flex: "0 0 auto",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 1,
            left: on ? 16 : 1,
            width: 15,
            height: 15,
            borderRadius: "50%",
            background: on ? tc.accent : tc.text3,
            transition: "left 120ms ease",
          }}
        />
      </button>
    );
  } else if (field.type === "number") {
    control = (
      <input
        type="number"
        defaultValue={value ?? ""}
        disabled={!writable}
        key={String(value)}
        onBlur={(e) => {
          const n = Number(e.target.value);
          commit(Number.isFinite(n) ? n : value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.target.blur();
        }}
        style={inputStyle()}
      />
    );
  } else {
    control = (
      <input
        type="text"
        defaultValue={value ?? ""}
        disabled={!writable}
        key={String(value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.target.blur();
        }}
        style={inputStyle({ minWidth: 160 })}
      />
    );
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: SPACE.md, padding: `${SPACE.sm} 0` }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: SPACE.xs }}>
          <span style={{ fontSize: FONT.body, color: tc.text, fontWeight: 500 }}>{field.label}</span>
          {overridden ? (
            <span style={{ fontSize: FONT.micro, color: tc.accent }}>· 已覆盖默认</span>
          ) : null}
        </div>
        <div style={{ fontSize: FONT.micro, color: tc.text3, marginTop: 2 }}>{field.hint}</div>
      </div>
      {control}
      {overridden && writable ? (
        <button
          type="button"
          title="恢复默认（继承插件配置）"
          onClick={() => onUnset(field.key)}
          style={ghostButtonStyle()}
        >
          重置
        </button>
      ) : null}
      {feedback ? (
        <span style={{ fontSize: FONT.micro, color: feedback === "failed" ? tc.text : tc.text3, width: 52 }}>
          {FEEDBACK_TEXT[feedback] ?? ""}
        </span>
      ) : null}
    </div>
  );
}

/** The settings tab body. Props.scope is the bound SettingsScopeController. */
export function TrellisSettingsTab({ scope }) {
  const subscribe = useCallback((listener) => scope.subscribe(listener), [scope]);
  const getSnapshot = useCallback(() => scope.getSnapshot(), [scope]);
  const snap = useSyncExternalStore(subscribe, getSnapshot);

  // Local write-feedback keyed by field (not part of the snapshot).
  const [feedback, setFeedback] = React.useReducer((state, action) => ({ ...state, ...action }), {});

  const onSet = useCallback(
    (key, value) => {
      setFeedback({ [key]: "saving" });
      Promise.resolve(scope.set(key, value))
        .then(() => setFeedback({ [key]: "saved" }))
        .catch(() => setFeedback({ [key]: "failed" }));
    },
    [scope],
  );
  const onUnset = useCallback(
    (key) => {
      setFeedback({ [key]: "saving" });
      Promise.resolve(scope.unset(key))
        .then(() => setFeedback({ [key]: "saved" }))
        .catch(() => setFeedback({ [key]: "failed" }));
    },
    [scope],
  );

  if (snap?.mode !== "host" || snap?.status === "unavailable") {
    return (
      <div style={boxStyle()}>
        <div style={{ fontSize: FONT.body, color: tc.text, fontWeight: 500 }}>
          当前部署未挂载设置服务
        </div>
        <div style={{ fontSize: FONT.body, color: tc.text2, marginTop: SPACE.xs }}>
          插件配置仍可通过 profile 的 cordis.patch.yml（config 段）调整，重启生效。
        </div>
      </div>
    );
  }
  if (snap?.status === "loading" || !snap || snap.value === undefined) {
    return (
      <div style={boxStyle()}>
        <span style={{ fontSize: FONT.body, color: tc.text2 }}>正在读取配置…</span>
      </div>
    );
  }

  const value = snap.value ?? {};
  const user = snap.user ?? {};
  const writable = snap.writable !== false;

  return (
    <div style={{ padding: SPACE.lg, maxWidth: 640 }}>
      <div style={{ fontSize: FONT.body, color: tc.text2, marginBottom: SPACE.md }}>
        dsh-trellis 插件配置（写入 ~/.dsh/settings.yaml 的 dsh-trellis 段，免重启生效；
        层级：默认值 ← 插件配置 ← 此处覆盖）
      </div>
      <div style={{ borderTop: `1px solid ${tc.hairline}` }}>
        {FIELDS.map((field) => (
          <FieldRow
            key={field.key}
            field={field}
            value={value[field.key]}
            overridden={Object.prototype.hasOwnProperty.call(user, field.key)}
            writable={writable}
            onSet={onSet}
            onUnset={onUnset}
            feedback={feedback[field.key] ?? null}
          />
        ))}
      </div>
      {!writable ? (
        <div style={{ fontSize: FONT.micro, color: tc.text3, marginTop: SPACE.sm }}>
          当前设置只读（provider 未开放写入）。
        </div>
      ) : null}
    </div>
  );
}

// --- shared inline styles (token-only) -------------------------------------

function boxStyle() {
  return {
    margin: SPACE.lg,
    padding: SPACE.lg,
    borderRadius: RADIUS.md,
    border: `1px solid ${tc.hairline}`,
    background: tc.surface,
  };
}

function inputStyle(extra = {}) {
  return {
    fontSize: FONT.body,
    color: tc.text,
    background: tc.surface,
    border: `1px solid ${tc.hairline}`,
    borderRadius: RADIUS.sm,
    padding: `${SPACE.xs}px ${SPACE.sm}px`,
    width: 110,
    ...extra,
  };
}

function ghostButtonStyle() {
  return {
    fontSize: FONT.micro,
    color: tc.text2,
    background: "transparent",
    border: `1px solid ${tc.hairline}`,
    borderRadius: RADIUS.sm,
    padding: `${SPACE.xs}px ${SPACE.sm}px`,
    cursor: "pointer",
    flex: "0 0 auto",
  };
}
