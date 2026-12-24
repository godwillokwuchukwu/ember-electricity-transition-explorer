import React, { Suspense, lazy, useEffect, useState } from "react";
import { clearApiCache, fetchFilters, fetchMetadata } from "./api/client";
import ErrorBoundary from "./components/ErrorBoundary";
import Layout, { NAV_ITEMS } from "./components/Layout";
import { ErrorState, LoadingState } from "./components/StateBlocks";
import { useApiQuery } from "./hooks/useApiQuery";
import HomeView from "./views/HomeView";

const AboutEmberView = lazy(() => import("./views/AboutEmberView"));
const AskDataView = lazy(() => import("./views/AskDataView"));
const CapacityView = lazy(() => import("./views/CapacityView"));
const DataQualityView = lazy(() => import("./views/DataQualityView"));
const EmissionsView = lazy(() => import("./views/EmissionsView"));
const ForecastLabView = lazy(() => import("./views/ForecastLabView"));
const GeographyView = lazy(() => import("./views/GeographyView"));
const MixExplorerView = lazy(() => import("./views/MixExplorerView"));
const OverviewView = lazy(() => import("./views/OverviewView"));

const VALID_VIEWS = new Set(NAV_ITEMS.map((i) => i.id));

function readHashView() {
  const raw = window.location.hash.replace(/^#/, "").trim();
  return VALID_VIEWS.has(raw) ? raw : "home";
}

export default function App() {
  const [activeView, setActiveView] = useState(readHashView);

  useEffect(() => {
    const onHash = () => setActiveView(readHashView());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const handleSelectView = (viewId) => {
    setActiveView(viewId);
    if (window.location.hash !== `#${viewId}`) {
      window.location.hash = viewId;
    }
  };

  const filtersQuery = useApiQuery((signal) => fetchFilters(signal), []);
  const metadataQuery = useApiQuery((signal) => fetchMetadata(signal), []);

  const bootLoading = (filtersQuery.loading && !filtersQuery.data) || (metadataQuery.loading && !metadataQuery.data);
  const bootError = filtersQuery.error || metadataQuery.error;

  const renderView = () => {
    if (activeView === "home") {
      return <HomeView onNavigate={handleSelectView} />;
    }
    if (activeView === "about") {
      return <AboutEmberView onNavigate={handleSelectView} />;
    }
    if (activeView === "quality") {
      return (
        <DataQualityView
          onDataSynced={() => {
            clearApiCache();
            filtersQuery.refetch();
            metadataQuery.refetch();
          }}
        />
      );
    }
    if (bootLoading) return <LoadingState message="Loading dataset metadata and filters…" />;
    if (bootError) {
      return (
        <ErrorState
          error={bootError}
          onRetry={() => {
            filtersQuery.refetch();
            metadataQuery.refetch();
          }}
        />
      );
    }

    const filters = filtersQuery.data;
    switch (activeView) {
      case "mix":
        return <MixExplorerView filters={filters} />;
      case "geography":
        return <GeographyView filters={filters} />;
      case "emissions":
        return <EmissionsView filters={filters} />;
      case "capacity":
        return <CapacityView filters={filters} />;
      case "forecast":
        return <ForecastLabView filters={filters} />;
      case "ask":
        return <AskDataView filters={filters} />;
      case "overview":
      default:
        return <OverviewView filters={filters} />;
    }
  };

  return (
    <Layout
      activeView={activeView}
      onSelectView={handleSelectView}
      metadata={metadataQuery.data}
    >
      <ErrorBoundary key={activeView}>
        <Suspense fallback={<LoadingState message="Loading page…" />}>{renderView()}</Suspense>
      </ErrorBoundary>
    </Layout>
  );
}
