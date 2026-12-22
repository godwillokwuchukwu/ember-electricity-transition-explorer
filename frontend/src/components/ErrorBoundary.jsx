import React from "react";

/**
 * Catches unexpected runtime render errors inside a view so the app shell never turns blank.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || "An unexpected rendering error occurred.",
    };
  }

  componentDidCatch(error, info) {
    // Keep visible in DevTools console for debugging
    console.error("View render error caught by ErrorBoundary:", error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="state-block banner-danger" role="alert">
          <h3>This view encountered a rendering error</h3>
          <p>{this.state.errorMessage}</p>
          <div style={{ display: "flex", gap: "8px", justifyContent: "center" }}>
            <button type="button" className="btn" onClick={this.handleReset}>
              Retry view
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
