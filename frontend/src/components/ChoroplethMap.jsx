import React from "react";
import Plotly from "plotly.js-geo-dist-min";
import createPlotlyComponent from "react-plotly.js/factory";

const Plot = createPlotlyComponent(Plotly);

/**
 * Lazy-loaded ISO-3 choropleth map for countries-only rankings.
 * Never rendered when viewing overlapping regions.
 */
export default function ChoroplethMap({ items, metricLabel, unit, year }) {
  const validItems = (items || []).filter(
    (item) => item.iso3_code && item.value !== null && item.value !== undefined
  );

  if (validItems.length === 0) {
    return (
      <div className="banner banner-info" role="status">
        No countries with ISO-3 codes and non-null values are available for this map selection.
      </div>
    );
  }

  const locations = validItems.map((i) => i.iso3_code);
  const zValues = validItems.map((i) => i.value);
  const textLabels = validItems.map(
    (i) =>
      `${i.area} (${i.iso3_code})<br>${metricLabel}: ${Number(i.value).toLocaleString("en-US", {
        maximumFractionDigits: 2,
      })} ${unit || ""}<br>Last observation: ${i.last_observation_year}`
  );

  return (
    <div aria-label={`World choropleth map of ${metricLabel} for ${year}`}>
      <Plot
        data={[
          {
            type: "choropleth",
            locationmode: "ISO-3",
            locations,
            z: zValues,
            text: textLabels,
            hoverinfo: "text",
            colorscale: [
              [0, "#0f2438"],
              [0.35, "#0e6b8a"],
              [0.7, "#38bdf8"],
              [1, "#34d399"],
            ],
            colorbar: {
              title: { text: unit || "", side: "right", font: { color: "#cbd5e1" } },
              tickfont: { color: "#94a3b8" },
              thickness: 14,
              len: 0.75,
            },
            marker: {
              line: { color: "#0b1628", width: 0.5 },
            },
          },
        ]}
        layout={{
          margin: { t: 8, r: 10, b: 8, l: 10 },
          paper_bgcolor: "rgba(0,0,0,0)",
          plot_bgcolor: "rgba(0,0,0,0)",
          font: { color: "#cbd5e1" },
          geo: {
            showframe: false,
            showcoastlines: true,
            coastlinecolor: "#334155",
            showland: true,
            landcolor: "#0c1729",
            projection: { type: "natural earth" },
            bgcolor: "rgba(0,0,0,0)",
          },
          height: 390,
        }}
        config={{ displayModeBar: true, responsive: true, displaylogo: false }}
        style={{ width: "100%", height: "390px" }}
        useResizeHandler
      />
    </div>
  );
}
