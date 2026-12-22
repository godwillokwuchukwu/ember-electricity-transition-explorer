import React, { useState } from "react";
import { formatNumber } from "../api/formatters";

export default function AccessibleDataTable({
  caption,
  columns,
  rows,
  defaultExpanded = false,
  maxRows = 50,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const visibleRows = rows.slice(0, maxRows);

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
                {columns.map((col) => (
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
                  {columns.map((col) => {
                    const raw = row[col.key];
                    let content;
                    if (col.render) {
                      content = col.render(raw, row);
                    } else if (col.format === "number") {
                      content = formatNumber(raw, col.decimals ?? 1);
                    } else if (raw === null || raw === undefined || raw === "") {
                      content = "—";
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
