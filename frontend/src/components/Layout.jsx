import React, { useState } from "react";

export const NAV_ITEMS = [
  { id: "home", label: "Home", phase: null },
  { id: "overview", label: "Overview", phase: null },
  { id: "mix", label: "Electricity Mix", phase: null },
  { id: "geography", label: "Geography", phase: null },
  { id: "emissions", label: "Emissions", phase: null },
  { id: "capacity", label: "Capacity", phase: null },
  { id: "forecast", label: "Forecast Lab", phase: null },
  { id: "quality", label: "Data Quality", phase: null },
  { id: "ask", label: "Ask the Data", phase: null },
  { id: "about", label: "About Ember", phase: null },
];

export default function Layout({ activeView, onSelectView, metadata, children }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const isHome = activeView === "home";

  const handleSelect = (id) => {
    onSelectView(id);
    setMenuOpen(false);
  };

  return (
    <div className={`app-shell${isHome ? " app-shell--home" : ""}`}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {!isHome ? (
        <div className="app-backdrop" aria-hidden="true">
          <img
            src="/images/ember-hero-horizon.jpg"
            alt=""
            className="app-backdrop-img"
          />
          <div className="app-backdrop-vignette" />
        </div>
      ) : null}

      <header className={`site-header site-header--unified${isHome ? " site-header--overlay" : ""}`}>
        <div className="header-inner">
          <div className="overlay-brand-row">
            <button
              type="button"
              className="overlay-brand-btn"
              onClick={() => handleSelect("home")}
            >
              <span className="overlay-brand-dot" aria-hidden="true" />
              <span>Ember Electricity Transition Explorer</span>
            </button>
            <div className="overlay-mobile-actions">
              <span className="overlay-cc-pill">CC BY 4.0</span>
              <button
                type="button"
                className="nav-toggle overlay-nav-toggle"
                aria-expanded={menuOpen}
                aria-controls="primary-navigation"
                onClick={() => setMenuOpen((open) => !open)}
              >
                {menuOpen ? "Close" : "Menu"}
              </button>
            </div>
          </div>

          <nav
            id="primary-navigation"
            aria-label="Primary views"
            className={`primary-nav${menuOpen ? " open" : ""}`}
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="nav-tab"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => handleSelect(item.id)}
                >
                  <span>{item.label}</span>
                  {item.phase ? <span className="nav-soon-dot">{item.phase}</span> : null}
                </button>
              );
            })}
          </nav>

          <span className="overlay-cc-pill overlay-cc-desktop">CC BY 4.0</span>
        </div>
      </header>

      <main
        id="main-content"
        className={`main-content${isHome ? " main-content--home" : ""}`}
        tabIndex={-1}
      >
        {children}
      </main>

      {!isHome ? (
        <footer className="site-footer">
          <div className="footer-inner">
            <div>
              Data source:{" "}
              <a
                href={
                  metadata?.dataset_url || "https://ember-energy.org/data/yearly-electricity-data/"
                }
                target="_blank"
                rel="noreferrer"
              >
                Ember Yearly Electricity Data
              </a>{" "}
              (CC BY 4.0) ·{" "}
              <a
                href={
                  metadata?.methodology_url ||
                  "https://files.ember-energy.org/public-downloads/ember_electricity_data_methodology.pdf"
                }
                target="_blank"
                rel="noreferrer"
              >
                Methodology PDF
              </a>
            </div>
            <div>
              Independent portfolio exploration — not an Ember product or audit. Data is revised by
              Ember.
            </div>
          </div>
        </footer>
      ) : null}
    </div>
  );
}
