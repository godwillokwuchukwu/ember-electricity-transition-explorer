import React, { useMemo, useState } from "react";
import { formatNumber } from "../api/formatters";
import EntityIcon from "./EntityIcon";
import TrendSparkline from "./TrendSparkline";

const SOURCE_KEYS = new Set(["source", "electricity_source", "fuel"]);
const AREA_KEYS = new Set(["area", "country"]);

function computeAutoTrendValues(rows, rowIdx, targetKey) {
  if (!Array.isArray(rows) || !targetKey) return [];
  const currentYear = Number(rows[rowIdx]?.year);
  if (!Number.isFinite(currentYear)) return [];

  const points = [];
  for (const r of rows) {
    const rawY = r?.year;
    const rawV = r?.[targetKey];
    if (rawY === null || rawY === undefined || rawY === "") continue;
    if (rawV === null || rawV === undefined || rawV === "") continue;
    const y = Number(rawY);
    const v = Number(rawV);
    if (Number.isFinite(y) && y <= currentYear && Number.isFinite(v)) {
      points.push({ y, v });
    }
  }
  points.sort((a, b) => a.y - b.y);
  return points.slice(-5).map((p) => p.v);
}

export default function AccessibleDataTable({
  caption,
  columns,
  rows,
  defaultExpanded = false,
  maxRows = 50,
  enableAutoTrend = true,
  invertTrendColor = false,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const visibleRows = rows.slice(0, maxRows);

  const hasSparklineCol = useMemo(
    () => columns.some((c) => c.format === "sparkline"),
    [columns]
  );

  const autoTrendTargetKey = useMemo(() => {
    if (!enableAutoTrend || hasSparklineCol || rows.length < 2) return null;
    const hasYearCol = columns.some((c) => c.key === "year");
    if (!hasYearCol) return null;
    const numericCol =
      columns.find((c) => c.key !== "year" && c.format === "number") ||
      columns.find((c) => c.key !== "year" && rows.some((r) => Number.isFinite(Number(r?.[c.key]))));
    return numericCol ? numericCol.key : null;
  }, [enableAutoTrend, hasSparklineCol, columns, rows]);

  const effectiveColumns = useMemo(() => {
    if (!autoTrendTargetKey) return columns;
    return [
      ...columns,
      {
        key: "__auto_yearly_trend",
        label: "Yearly Trend",
        format: "auto_sparkline",
        align: "right",
      },
    ];
  }, [columns, autoTrendTargetKey]);

  return (
    <div style={{ marginTop: "12px" }}>
      <button
        type="button"
        className="btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        {expanded ? "Hide data table" : `Show data table (${rows.length} rows)`}
      </button>

      {expanded ? (
        <div className="table-scroll">
          <table className="data-table">
            <caption>
              {caption}
              {rows.length > maxRows ? ` (showing first ${maxRows} of ${rows.length})` : ""}
            </caption>
            <thead>
              <tr>
                {effectiveColumns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={col.align === "right" ? "align-right" : undefined}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, idx) => (
                <tr key={row._rowKey ?? idx} className={row._warning ? "row-warning" : undefined}>
                  {effectiveColumns.map((col) => {
                    if (col.format === "auto_sparkline") {
                      const vals = computeAutoTrendValues(rows, idx, autoTrendTargetKey);
                      return (
                        <td key={col.key} className="align-right">
                          <TrendSparkline
                            values={vals}
                            invertColor={invertTrendColor}
                            label={`${autoTrendTargetKey} trend`}
                          />
                        </td>
                      );
                    }

                    const raw = row[col.key];
                    let content;
                    if (col.format === "sparkline") {
                      content = (
                        <TrendSparkline
                          values={raw}
                          invertColor={Boolean(col.invertTrendColor)}
                          label={col.label}
                        />
                      );
                    } else if (col.render) {
                      content = col.render(raw, row);
                    } else if (col.format === "number") {
                      content = formatNumber(raw, col.decimals ?? 1);
                    } else if (raw === null || raw === undefined || raw === "") {
                      content = "—";
                    } else if (SOURCE_KEYS.has(col.key)) {
                      content = (
                        <span className="entity-cell">
                          <EntityIcon type="source" name={String(raw)} size="sm" />
                          <span>{String(raw)}</span>
                        </span>
                      );
                    } else if (AREA_KEYS.has(col.key)) {
                      content = (
                        <span className="entity-cell">
                          <EntityIcon iso3={row.iso3_code} name={String(raw)} size="sm" />
                          <span>{String(raw)}</span>
                        </span>
                      );
                    } else if (col.key === "year") {
                      content = (
                        <span className="entity-cell">
                          <EntityIcon type="year" name={String(raw)} size="sm" />
                          <span className="num">{String(raw)}</span>
                        </span>
                      );
                    } else {
                      content = String(raw);
                    }
                    return (
                      <td
                        key={col.key}
                        className={col.align === "right" ? "align-right num" : undefined}
                      >
                        {content}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
