import { useCallback, useEffect, useRef, useState } from "react";
import { getTransactions } from "./lib/api";
import { AgentView } from "./views/AgentView";
import { DashboardView } from "./views/DashboardView";
import { GoalsView } from "./views/GoalsView";
import { ImportView } from "./views/ImportView";
import { TransactionsView } from "./views/TransactionsView";
import { UncategorizedView } from "./views/UncategorizedView";

type View = "dashboard" | "goals" | "analyse" | "transactions" | "uncategorized" | "import";

export function App() {
  // The dashboard answers "Wo steht der Monat?" and must be the first thing
  // Noah sees — no click required (Phase-2 gate).
  const [view, setView] = useState<View>("dashboard");
  const [uncatCount, setUncatCount] = useState<number | null>(null);

  // Badge count for the queue; refreshed after every data mutation.
  // Overlapping refreshes can resolve out of order — only the latest request
  // (tracked via sequence number) may write the count.
  const seq = useRef(0);
  const refreshUncatCount = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const rows = await getTransactions({ uncategorized: true });
      if (mine === seq.current) setUncatCount(rows.length);
    } catch {
      // no badge if the server is unreachable
      if (mine === seq.current) setUncatCount(null);
    }
  }, []);

  useEffect(() => {
    void refreshUncatCount();
  }, [refreshUncatCount]);

  return (
    <div className="app">
      <header className="app-header">
        <h1 className="app-title">Kassensturz</h1>
        <nav className="nav">
          <button
            type="button"
            className={view === "dashboard" ? "active" : ""}
            onClick={() => setView("dashboard")}
          >
            Dashboard
          </button>
          <button
            type="button"
            className={view === "goals" ? "active" : ""}
            onClick={() => setView("goals")}
          >
            Sparziele
          </button>
          <button
            type="button"
            className={view === "analyse" ? "active" : ""}
            onClick={() => setView("analyse")}
          >
            Analyse
          </button>
          <button
            type="button"
            className={view === "transactions" ? "active" : ""}
            onClick={() => setView("transactions")}
          >
            Transaktionen
          </button>
          <button
            type="button"
            className={view === "uncategorized" ? "active" : ""}
            onClick={() => setView("uncategorized")}
          >
            Unkategorisiert
            {uncatCount !== null && uncatCount > 0 && (
              <span className="badge">{uncatCount}</span>
            )}
          </button>
          <button
            type="button"
            className={view === "import" ? "active" : ""}
            onClick={() => setView("import")}
          >
            Import
          </button>
        </nav>
      </header>

      {view === "dashboard" && (
        <DashboardView onGoToUncategorized={() => setView("uncategorized")} />
      )}
      {view === "goals" && <GoalsView />}
      {view === "analyse" && <AgentView />}
      {view === "import" && <ImportView onDataChanged={refreshUncatCount} />}
      {view === "transactions" && (
        <TransactionsView onDataChanged={refreshUncatCount} />
      )}
      {view === "uncategorized" && (
        <UncategorizedView onDataChanged={refreshUncatCount} />
      )}
    </div>
  );
}
