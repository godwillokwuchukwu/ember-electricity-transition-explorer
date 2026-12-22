import React from "react";

/**
 * Structured business/data-analyst storytelling block rendered beneath every chart.
 */
export default function ChartExplainer({ measures, solves, shows, watchOuts }) {
  return (
    <aside className="chart-explainer" aria-label="Chart explanation and analyst notes">
      <div className="explainer-grid">
        <div className="explainer-item">
          <span className="explainer-label">What this chart measures</span>
          <p>{measures}</p>
        </div>
        <div className="explainer-item">
          <span className="explainer-label">Problem / question solved</span>
          <p>{solves}</p>
        </div>
        <div className="explainer-item">
          <span className="explainer-label">What the current data shows</span>
          <p>{shows}</p>
        </div>
        <div className="explainer-item explainer-watch">
          <span className="explainer-label">How to read it safely</span>
          <p>{watchOuts}</p>
        </div>
      </div>
    </aside>
  );
}
