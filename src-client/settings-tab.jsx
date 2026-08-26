/**
 * Settings section — registered as a TOP-LEVEL entry in the DSH settings left
 * nav (`settings.section` slot, id "dsh-trellis"; moved 2026-08-26 out of the
 * plugins group). Reads/writes the host-side `dsh-trellis` settings namespace
 * through the settingsScope controller (bind({namespace}) from
 * dsh-client-ui-settings), so every edit lands in ~/.dsh/settings.yaml via the
 * standard settings write path (revision-checked mutate) and hot-applies
 * host-side — no restart.
 *
 * Snapshot contract (SettingsScopeController): {status: "loading"|"ready"|
 * "unavailable", value, base, user, revision, writable, mode}. `value` is the
 * resolved layering (schema defaults <- entry config <- user document); a
 * field present in `user` is user-overridden (shows a marker + reset).
 *
 * Visual layer: this section lives inside the DSH settings shell, so it rides
 * the HOST design tokens directly (--dsw-alias-*), matching the shell's own
 * sections (and the dsh-better-sidebar settings recipes): group cards (l2
 * border + layer-3 fill + 16px radius + heading + count badge), feature
 * switch-cards in a responsive grid (on = brand-tinted), native-semantics
 * switches (real checkbox + styled track), and title/desc rows with hairline
 * separators. No raw color literals — alias variables only, so light/dark
 * themes follow the shell automatically.
 */
import React, { useCallback, useSyncExternalStore } from "react";

/* --- host design-token helpers (no raw colors) ---------------------------- */

/** Resolve a --dsw-alias-* variable with an optional fallback. */
const alias = (name, fallback) =>
  fallback ? `var(${name}, ${fallback})` : `var(${name})`;

const T = {
  text1: alias("--dsw-alias-label-primary"),
  text2: alias("--dsw-alias-label-secondary"),
  text3: alias("--dsw-alias-label-tertiary"),
  border1: alias("--dsw-alias-border-l1"),
  border2: alias("--dsw-alias-border-l2"),
  border4: alias("--dsw-alias-border-l4"),
  bg1: alias("--dsw-alias-bg-layer-1"),
  bg2: alias("--dsw-alias-bg-layer-2"),
  bg3: alias("--dsw-alias-bg-layer-3"),
  hover: alias("--dsw-alias-interactive-bg-hover"),
  hoverAccent: alias("--dsw-alias-interactive-bg-hover-accent"),
  active: alias("--dsw-alias-interactive-bg-active"),
  primary: alias("--dsw-alias-button-primary-fill"),
  primaryHover: alias("--dsw-alias-button-primary-hover"),
  accentSoft: alias("--dsw-alias-accent-soft", "var(--dsw-alias-bg-layer-2)"),
  brand: alias("--dsw-alias-brand-primary"),
  focus: alias("--dsw-alias-state-business-primary"),
  error: alias("--dsw-alias-state-error-primary"),
  /** brand color mixed at pct% over transparent (card-on border recipe). */
  mix: (pct) => `color-mix(in srgb, var(--dsw-alias-button-primary-fill) ${pct}%, transparent)`,
};

/* --- field descriptors ----------------------------------------------------- */

/**
 * Field groups drive the layout: "cards" groups render a switch-card grid
 * (the glanceable features), "rows" groups render title/desc + control rows.
 */
const GROUPS = [
  {
    id: "status",
    heading: "状态卡",
    layout: "cards",
    fields: [
      {
        key: "statusCard",
        icon: "panel",
        label: "Web 状态卡",
        hint: "会话状态胶囊与 trellis workflow 标签页",
      },
      {
        key: "liveExecution",
        icon: "pulse",
        label: "实时执行态",
        hint: "agent / 子代理实时执行与判活精化",
      },
    ],
  },
  {
    id: "inject",
    heading: "工作流注入",
    layout: "rows",
    fields: [
      {
        key: "injectWorkflowState",
        type: "bool",
        label: "每轮工作流状态注入",
        hint: "对新建会话生效（已开启的会话保持现状直至重启）",
      },
    ],
  },
  {
    id: "runtime",
    heading: "判定与运行时",
    layout: "rows",
    fields: [
      {
        key: "stallMinutes",
        type: "number",
        width: 76,
        label: "卡住判定（分钟）",
        hint: "无活动超过该分钟且存在未解决失败时，卡片提示「疑似卡住」",
      },
      {
        key: "circuitBreakerThreshold",
        type: "number",
        width: 76,
        label: "回退熔断阈值",
        hint: "meta.rollbacks.count 达到该值触发熔断警示（默认 3）",
      },
      {
        key: "pythonCommand",
        type: "text",
        width: 200,
        label: "Python 解释器",
        hint: "运行 .trellis/scripts 的命令；Windows 上设为 python",
      },
      {
        key: "workflowSectionOrder",
        type: "number",
        width: 76,
        label: "提示段顺序",
        hint: "systemPrompt section 的 order（默认 -97，越靠前渲染越早）；新会话生效",
      },
    ],
  },
];

/** Per-field write feedback state ("saving" | "saved" | "failed" | null). */
const FEEDBACK_TEXT = {
  saving: "保存中…",
  saved: "已保存",
  failed: "保存失败",
};

/* --- tiny icon set (16px, stroke currentColor) ----------------------------- */

function Icon({ kind }) {
  const common = {
    viewBox: "0 0 24 24",
    width: 16,
    height: 16,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    focusable: false,
  };
  if (kind === "panel") {
    return (
      <svg {...common}>
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <path d="M3 9.5h18" />
        <path d="M7.5 13h6M7.5 16.5h9" />
      </svg>
    );
  }
  // pulse
  return (
    <svg {...common}>
      <path d="M3 12h4l2.5-6 4.5 12 2.5-6H21" />
    </svg>
  );
}

/* --- native-semantics switch (real checkbox + styled track) ---------------- */

function Switch({ checked, disabled, onChange, label }) {
  return (
    <label
      style={{
        position: "relative",
        display: "inline-flex",
        flex: "none",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        style={{ position: "absolute", opacity: 0, width: 1, height: 1, margin: 0 }}
      />
      <span
        style={{
          boxSizing: "border-box",
          display: "inline-flex",
          alignItems: "center",
          width: 36,
          height: 20,
          padding: 2,
          borderRadius: 10,
          border: `1px solid ${checked ? T.primary : T.border2}`,
          background: checked ? T.primary : T.bg2,
          transition: "background .15s, border-color .15s",
        }}
      >
        <span
          style={{
            display: "block",
            width: 14,
            height: 14,
            borderRadius: "50%",
            background: checked ? T.bg3 : T.text3,
            transform: checked ? "translateX(16px)" : "none",
            transition: "transform .15s, background .15s",
          }}
        />
      </span>
    </label>
  );
}

/* --- override pill / reset strip ------------------------------------------- */

function OverridePill() {
  return (
    <span
      style={{
        flex: "none",
        borderRadius: 999,
        padding: "1px 8px",
        fontSize: 11,
        fontWeight: 500,
        lineHeight: "16px",
        fontVariantNumeric: "tabular-nums",
        color: T.text2,
        background: T.accentSoft,
      }}
    >
      已覆盖
    </span>
  );
}

/** Feedback text at a control's side. */
function Feedback({ state }) {
  if (!state) return null;
  return (
    <span
      style={{
        flex: "none",
        width: 56,
        fontSize: 12,
        lineHeight: "18px",
        color: state === "failed" ? T.error : T.text3,
      }}
    >
      {FEEDBACK_TEXT[state] ?? ""}
    </span>
  );
}

/* --- feature switch-card (cards layout) ------------------------------------ */

function FeatureCard({ field, value, overridden, writable, feedback, onToggle, onUnset }) {
  const on = value === true;
  return (
    <div
      style={{
        borderRadius: 12,
        border: `1px solid ${on ? T.mix(45) : T.border2}`,
        background: on ? T.active : "transparent",
        minHeight: 96,
        display: "flex",
        flexDirection: "column",
        position: "relative",
        overflow: "hidden",
        transition: "background .12s, border-color .12s",
      }}
      onMouseEnter={(e) => {
        if (!on && writable) e.currentTarget.style.borderColor = T.text3;
      }}
      onMouseLeave={(e) => {
        if (!on) e.currentTarget.style.borderColor = on ? T.mix(45) : T.border2;
      }}
    >
      <button
        type="button"
        disabled={!writable}
        aria-pressed={on}
        title={on ? `关闭${field.label}` : `开启${field.label}`}
        onClick={() => onToggle(!on)}
        style={{
          font: "inherit",
          color: "inherit",
          textAlign: "left",
          cursor: writable ? "pointer" : "not-allowed",
          background: "transparent",
          border: 0,
          flex: 1,
          display: "flex",
          flexDirection: "column",
          gap: 6,
          padding: 12,
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, minHeight: 28 }}>
          <span
            style={{
              flex: "none",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 28,
              height: 28,
              borderRadius: 8,
              border: `1px solid ${on ? T.mix(35) : T.border2}`,
              background: on ? T.mix(12) : T.bg2,
              color: on ? T.primary : T.text3,
            }}
          >
            <Icon kind={field.icon} />
          </span>
          <span
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 13,
              fontWeight: 600,
              lineHeight: "20px",
              color: on ? T.text1 : T.text2,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {field.label}
          </span>
          {/* compact card switch (visual echo of the on state) */}
          <span
            style={{
              flex: "none",
              display: "inline-flex",
              alignItems: "center",
              boxSizing: "border-box",
              width: 30,
              height: 16,
              padding: 2,
              borderRadius: 8,
              border: `1px solid ${on ? T.primary : T.border2}`,
              background: on ? T.primary : T.bg2,
              transition: "background .15s, border-color .15s",
            }}
          >
            <span
              style={{
                display: "block",
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: on ? T.bg3 : T.text3,
                transform: on ? "translateX(14px)" : "none",
                transition: "transform .15s, background .15s",
              }}
            />
          </span>
        </span>
        <span
          style={{
            color: on ? T.text2 : T.text3,
            fontSize: 11,
            lineHeight: "16px",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {field.hint}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 16 }}>
          {overridden ? <OverridePill /> : null}
          {feedback ? (
            <span
              style={{
                fontSize: 11,
                lineHeight: "16px",
                color: feedback === "failed" ? T.error : T.text3,
              }}
            >
              {FEEDBACK_TEXT[feedback] ?? ""}
            </span>
          ) : null}
        </span>
      </button>
      {overridden && writable ? (
        <button
          type="button"
          onClick={() => onUnset(field.key)}
          title="恢复默认（继承插件配置）"
          style={{
            font: "inherit",
            color: T.text2,
            textAlign: "left",
            cursor: "pointer",
            background: "transparent",
            border: 0,
            borderTop: `1px solid ${on ? T.mix(18) : T.border1}`,
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "6px 12px",
            fontSize: 11,
            fontWeight: 500,
            lineHeight: "16px",
            transition: "background .12s, color .12s",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = T.hoverAccent;
            e.currentTarget.style.color = T.brand;
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = "transparent";
            e.currentTarget.style.color = T.text2;
          }}
        >
          ↺ 恢复默认
        </button>
      ) : null}
    </div>
  );
}

/* --- title/desc + control row (rows layout) -------------------------------- */

function Row({ field, value, overridden, writable, feedback, onSet, onUnset, last }) {
  const commit = useCallback(
    (next) => {
      if (next === value) return;
      onSet(field.key, next);
    },
    [field.key, value, onSet],
  );

  let control = null;
  if (field.type === "bool") {
    control = (
      <Switch
        label={field.label}
        checked={value === true}
        disabled={!writable}
        onChange={(next) => commit(next)}
      />
    );
  } else {
    const inputStyle = {
      boxSizing: "border-box",
      font: "inherit",
      fontSize: 13,
      lineHeight: "20px",
      color: T.text1,
      background: T.bg3,
      border: `1px solid ${T.border2}`,
      borderRadius: 8,
      padding: "5px 8px",
      width: field.width ?? 120,
      minWidth: 0,
    };
    control = (
      <input
        type={field.type === "number" ? "number" : "text"}
        defaultValue={value ?? ""}
        disabled={!writable}
        key={String(value)}
        style={inputStyle}
        onBlur={(e) => {
          const raw = e.target.value;
          if (field.type === "number") {
            const n = Number(raw);
            commit(Number.isFinite(n) ? n : value);
          } else {
            commit(raw);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.target.blur();
        }}
      />
    );
  }

  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 16,
        padding: "12px 2px",
        borderBottom: last ? "none" : `1px solid ${T.border2}`,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <span style={{ fontSize: 14, lineHeight: "22px", color: T.text1 }}>{field.label}</span>
          {overridden ? <OverridePill /> : null}
        </span>
        <span style={{ fontSize: 12, lineHeight: "18px", color: T.text3 }}>{field.hint}</span>
      </div>
      <span style={{ display: "flex", alignItems: "center", gap: 8, flex: "none" }}>
        {control}
        {overridden && writable ? (
          <button
            type="button"
            onClick={() => onUnset(field.key)}
            title="恢复默认（继承插件配置）"
            style={{
              font: "inherit",
              cursor: "pointer",
              color: T.text2,
              background: "transparent",
              border: `1px solid ${T.border2}`,
              borderRadius: 8,
              flex: "none",
              padding: "3px 10px",
              fontSize: 12,
              lineHeight: "18px",
              transition: "background .12s, border-color .12s",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = T.hover;
              e.currentTarget.style.borderColor = T.text3;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
              e.currentTarget.style.borderColor = T.border2;
            }}
          >
            重置
          </button>
        ) : null}
        <Feedback state={feedback} />
      </span>
    </div>
  );
}

/* --- group card container --------------------------------------------------- */

function GroupCard({ heading, count, children }) {
  return (
    <section
      style={{
        boxSizing: "border-box",
        border: `1px solid ${T.border2}`,
        background: T.bg3,
        borderRadius: 16,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: 20,
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 7,
          padding: "0 2px 6px",
          fontSize: 13,
          fontWeight: 600,
          lineHeight: "20px",
          color: T.text1,
        }}
      >
        {heading}
        {typeof count === "number" ? (
          <span
            style={{
              background: T.accentSoft,
              color: T.text2,
              fontVariantNumeric: "tabular-nums",
              borderRadius: 999,
              padding: "1px 8px",
              fontSize: 11,
              fontWeight: 500,
              lineHeight: "16px",
            }}
          >
            {count} 项
          </span>
        ) : null}
      </header>
      {children}
    </section>
  );
}

/* --- section body ----------------------------------------------------------- */

/** The settings section body. Props.scope is the bound SettingsScopeController. */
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
      <div style={sectionStyle()}>
        <GroupCard heading="设置服务不可用" count="">
          <div style={{ fontSize: 13, lineHeight: "20px", color: T.text2 }}>
            当前部署未挂载设置服务。插件配置仍可通过 profile 的 cordis.patch.yml（config 段）调整，重启生效。
          </div>
        </GroupCard>
      </div>
    );
  }
  if (snap?.status === "loading" || !snap || snap.value === undefined) {
    return (
      <div style={sectionStyle()}>
        <GroupCard heading="dsh-trellis" count="">
          <div style={{ fontSize: 13, lineHeight: "20px", color: T.text2 }}>正在读取配置…</div>
        </GroupCard>
      </div>
    );
  }

  const value = snap.value ?? {};
  const user = snap.user ?? {};
  const writable = snap.writable !== false;
  const overriddenOf = (key) => Object.prototype.hasOwnProperty.call(user, key);
  const feedbackOf = (key) => feedback[key] ?? null;

  return (
    <div style={sectionStyle()}>
      <p style={{ margin: 0, padding: "0 2px", fontSize: 13, lineHeight: "20px", color: T.text3 }}>
        Trellis 工作流插件配置 · 写入 ~/.dsh/settings.yaml 的 dsh-trellis 段，保存即热生效 ·
        层级：默认值 ← 插件配置 ← 此处覆盖
      </p>
      {GROUPS.map((group) => (
        <GroupCard key={group.id} heading={group.heading} count={group.fields.length}>
          {group.layout === "cards" ? (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
                gap: 12,
              }}
            >
              {group.fields.map((field) => (
                <FeatureCard
                  key={field.key}
                  field={field}
                  value={value[field.key]}
                  overridden={overriddenOf(field.key)}
                  writable={writable}
                  feedback={feedbackOf(field.key)}
                  onToggle={(next) => onSet(field.key, next)}
                  onUnset={onUnset}
                />
              ))}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {group.fields.map((field, i) => (
                <Row
                  key={field.key}
                  field={field}
                  value={value[field.key]}
                  overridden={overriddenOf(field.key)}
                  writable={writable}
                  feedback={feedbackOf(field.key)}
                  onSet={onSet}
                  onUnset={onUnset}
                  last={i === group.fields.length - 1}
                />
              ))}
            </div>
          )}
        </GroupCard>
      ))}
      {!writable ? (
        <div style={{ padding: "0 2px", fontSize: 12, lineHeight: "18px", color: T.text3 }}>
          当前设置只读（provider 未开放写入）。
        </div>
      ) : null}
    </div>
  );
}

function sectionStyle() {
  return {
    display: "flex",
    flexDirection: "column",
    gap: 16,
    width: "100%",
    maxWidth: 760,
    padding: "4px 0 24px",
  };
}
