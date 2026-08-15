import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Inbox,
  LayoutDashboard,
  Sparkles,
  Target,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { useI18n } from "./i18n/context";
import { LANGS, type Messages } from "./i18n/messages";
import { getTransactions } from "./lib/api";
import { AgentView } from "./views/AgentView";
import { DashboardView } from "./views/DashboardView";
import { GoalsView } from "./views/GoalsView";
import { ImportView } from "./views/ImportView";
import { TransactionsView } from "./views/TransactionsView";
import { UncategorizedView } from "./views/UncategorizedView";

type View = "dashboard" | "goals" | "analyse" | "transactions" | "uncategorized" | "import";

// Labels are read from the catalog at render time, so switching language
// relabels the nav without remounting a view or losing the current selection.
const NAV_ITEMS: Array<{
  key: View;
  label: (m: Messages) => string;
  icon: LucideIcon;
}> = [
  { key: "dashboard", label: (m) => m.nav.dashboard, icon: LayoutDashboard },
  { key: "goals", label: (m) => m.nav.goals, icon: Target },
  { key: "analyse", label: (m) => m.nav.agent, icon: Sparkles },
  { key: "transactions", label: (m) => m.nav.transactions, icon: ArrowLeftRight },
  { key: "uncategorized", label: (m) => m.nav.uncategorized, icon: Inbox },
  { key: "import", label: (m) => m.nav.import, icon: Upload },
];

export function App() {
  const { m, lang, setLang } = useI18n();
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
    <div className="shell">
      <div className="frame">
        <aside className="sidebar">
          <p className="sidebar-title">Kassensturz</p>
          <ul className="nav-list">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
              <li key={key}>
                <button
                  type="button"
                  className={view === key ? "nav-item active" : "nav-item"}
                  onClick={() => setView(key)}
                >
                  <span className="nav-icon">
                    <Icon size={16} strokeWidth={1.5} />
                  </span>
                  <span className="nav-label">{label(m)}</span>
                  {key === "uncategorized" && uncatCount !== null && uncatCount > 0 && (
                    <span className="nav-badge">{uncatCount}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>

          {/* Sits at the foot of the sidebar: findable, but never competing with
              the navigation above it. Two segments rather than one toggling
              button so the current language is readable without being clicked. */}
          <div className="lang-switch" role="group" aria-label={m.nav.switchLanguage}>
            {LANGS.map((code) => (
              <button
                key={code}
                type="button"
                className={lang === code ? "lang-option active" : "lang-option"}
                aria-pressed={lang === code}
                onClick={() => setLang(code)}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        </aside>

        <main className="main">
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
        </main>
      </div>
    </div>
  );
}
