import React from "react";

export default function AreaSelect({
  id,
  label = "Area",
  value,
  onChange,
  filters,
  scope = "both",
}) {
  const regions = filters?.regions || [];
  const countries = filters?.countries || [];

  return (
    <div className="control-group" style={{ minWidth: "200px" }}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {(scope === "both" || scope === "regions") && regions.length > 0 ? (
          <optgroup label="Regions &amp; Groups (overlapping)">
            {regions.map((r) => (
              <option key={r.area} value={r.area}>
                {r.area} ({r.last_year})
              </option>
            ))}
          </optgroup>
        ) : null}
        {(scope === "both" || scope === "countries") && countries.length > 0 ? (
          <optgroup label="Countries &amp; Economies">
            {countries.map((c) => (
              <option key={c.area} value={c.area}>
                {c.area} ({c.last_year})
              </option>
            ))}
          </optgroup>
        ) : null}
      </select>
    </div>
  );
}
