import { useCallback, useEffect, useRef, useState } from "react";
import { getTransactions } from "./lib/api";
import { ImportView } from "./views/ImportView";
import { TransactionsView } from "./views/TransactionsView";
import { UncategorizedView } from "./views/UncategorizedView";

type View = "import" | "transactions" | "uncategorized";

export function App() {
  const [view, setView] = useState<View>("transactions");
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
            className={view === "import" ? "active" : ""}
            onClick={() => setView("import")}
          >
            Import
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
        </nav>
      </header>

      {view === "import" && <ImportView onDataChanged={refreshUncatCount} />}
      {view === "transactions" && <TransactionsView />}
      {view === "uncategorized" && (
        <UncategorizedView onDataChanged={refreshUncatCount} />
      )}
    </div>
  );
}
