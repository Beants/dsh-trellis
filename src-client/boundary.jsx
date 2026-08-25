/** Error boundary so a crashing seat degrades to visible diagnostics, never blank. */
import React from "react";

export class TrellisBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    // surface in console with a greppable prefix
    console.error("[trellis-card] render error:", error, info?.componentStack);
  }
  render() {
    if (this.state.error) {
      return React.createElement(
        "div",
        {
          style: {
            margin: 24,
            padding: 16,
            border: "1px solid #b85450",
            borderRadius: 10,
            fontSize: 12,
            whiteSpace: "pre-wrap",
          },
        },
        "[trellis-card] 渲染出错：\n",
        String(this.state.error?.message ?? this.state.error),
      );
    }
    return this.props.children;
  }
}

/** Visible probe for "why is there no data" — renders only when diagnostics on. */
export function DebugBox({ props }) {
  const keys = Object.keys(props ?? {}).join(", ") || "(无 props)";
  return React.createElement(
    "div",
    {
      style: {
        margin: 24,
        padding: 16,
        border: "1px dashed #999",
        borderRadius: 10,
        fontSize: 12,
        whiteSpace: "pre-wrap",
        opacity: 0.9,
      },
    },
    "[trellis-card] 尚未取到会话上下文\n",
    `props keys: ${keys}\n`,
    "若持续出现，请把控制台中 [trellis-card] 开头的日志发给维护者。",
  );
}
