import React, { useMemo } from "react";

function cellColor(count, maxCount) {
  if (!count || count <= 0) return "#f0eee7";
  const ratio = count / Math.max(maxCount, 1);
  if (ratio < 0.2) return "#d9eaec";
  if (ratio < 0.45) return "#a5cfd4";
  if (ratio < 0.75) return "#549ca3";
  if (ratio < 0.95) return "#277279";
  return "#14484d";
}

/**
 * Pure CSS/table coverage heatmap (year x source). No D3 required.
 */
export default function CoverageHeatmap({ sourcesPerYear, sources }) {
  const { years, sourceNames, maxCount } = useMemo(() => {
    const yrs = Object.keys(sourcesPerYear || {})
      .map(Number)
      .sort((a, b) => a - b);
    const names =
      sources && sources.length > 0
        ? sources.map((s) => s.source)
        : Array.from(
            new Set(yrs.flatMap((y) => Object.keys(sourcesPerYear[String(y)] || {})))
          ).sort();
    let maxVal = 0;
    yrs.forEach((y) => {
      const row = sourcesPerYear[String(y)] || {};
      Object.values(row).forEach((v) => {
        if (v > maxVal) maxVal = v;
      });
    });
    return { years: yrs, sourceNames: names, maxCount: maxVal };
  }, [sourcesPerYear, sources]);

  if (years.length === 0) {
    return <p>No coverage heatmap data available.</p>;
  }

  return (
    <div>
      <div className="heatmap-wrap">
        <table className="heatmap-table" aria-label="Area coverage count by year and electricity source">
          <thead>
            <tr>
              <th scope="col">Source</th>
              {years.map((y) => (
                <th key={y} scope="col" className="yr-col num">
                  {y}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sourceNames.map((src) => (
              <tr key={src}>
                <th scope="row">{src}</th>
                {years.map((y) => {
                  const count = sourcesPerYear[String(y)]?.[src] ?? 0;
                  const label = `${src}, ${y}: ${count} areas`;
                  return (
                    <td
                      key={y}
                      className="heatmap-cell"
                      style={{ backgroundColor: cellColor(count, maxCount) }}
                      title={label}
                      aria-label={label}
                      tabIndex={0}
                    />
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="legend-row" aria-label="Coverage heatmap legend">
        <span>Areas present:</span>
        <span>
          <span className="legend-swatch" style={{ background: "#f0eee7" }} /> 0
        </span>
        <span>
          <span className="legend-swatch" style={{ background: "#a5cfd4" }} /> Low
        </span>
        <span>
          <span className="legend-swatch" style={{ background: "#549ca3" }} /> Mid
        </span>
        <span>
          <span className="legend-swatch" style={{ background: "#14484d" }} /> Full ({maxCount})
        </span>
      </div>
    </div>
  );
}
