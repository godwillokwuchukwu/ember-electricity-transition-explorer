import React from "react";

export function LoadingState({ message = "Loading data from backend…" }) {
  return (
    <div className="state-block" role="status" aria-busy="true" aria-live="polite">
      <h3>{message}</h3>
      <p>Aggregating server-side from Ember&apos;s curated dataset.</p>
      <div className="skeleton-grid" aria-hidden="true">
        <div className="skeleton-box" />
        <div className="skeleton-box" />
        <div className="skeleton-box" />
      </div>
    </div>
  );
}

export function EmptyState({
  title = "No data available for this selection",
  message = "Try adjusting the year range, geography, or source filters.",
  action = null,
}) {
  return (
    <div className="state-block" role="status">
      <h3>{title}</h3>
      <p>{message}</p>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  const code = error?.errorCode || "error";
  const msg = error?.message || "Something went wrong while loading this view.";
  const allowed = error?.allowedValues;

  return (
    <div className="state-block banner-danger" role="alert">
      <h3>Request could not be completed</h3>
      <p>
        <span className="badge badge-danger" style={{ marginRight: "8px" }}>
          {code}
        </span>
        {msg}
      </p>
      {Array.isArray(allowed) && allowed.length > 0 ? (
        <p style={{ fontSize: "0.82rem" }}>
          Allowed examples: <code>{allowed.slice(0, 8).join(", ")}</code>
        </p>
      ) : null}
      {onRetry ? (
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}
