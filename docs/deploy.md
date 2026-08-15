# Öffentlicher Demo-Deploy (Phase 6)

Single Source of Truth für den öffentlichen Kassensturz-Demo, den Noah für sein Praktikums-Portfolio zeigt. **Das ist eine bewusste, eng begrenzte Ausnahme** von „läuft ausschließlich auf localhost" (CLAUDE.md) — Begründung und Alternativen in `decisions.md` 2026-08-11.

Diese Anleitung deckt zwei Dinge ab: was der Code automatisch tut (nichts davon braucht Noahs Zutun bei jedem Deploy), und die Schritte, die **nur Noah selbst** machen kann, weil sie einen Account bei einem Drittanbieter voraussetzen.

## Was automatisch passiert

- **Ein Prozess, eine Origin.** `npm run start` (root) → `server/src/index.ts` startet den Hono-Server, der bei vorhandenem `web/dist` das gebaute Frontend mitausliefert (`app.use("/*", serveStatic(...))`, siehe `index.ts`). Kein CORS-Problem, weil Frontend und API vom selben Ursprung kommen.
- **Frische Demo-Daten bei jedem Neustart.** Es gibt **kein persistentes Volume** — Absicht, nicht Sparsamkeit: ohne Volume ist die Festplatte des Containers bei jedem Neustart leer, `DEMO_SEED=true` befüllt sie dann automatisch mit sechs Monaten erfundener Buchungen, einem Sparziel und zwei vorbereiteten Berichten (`server/src/demoSeed.ts`). Ein Redeploy setzt die Demo also von selbst zurück, falls ein Besucher sie durcheinanderbringt.
- **Noahs echte Daten können gar nicht erst hinkommen.** `data/` steht seit jeher in `.gitignore` — ein Git-Deploy zieht sie nicht mit. Das ist keine neue Schutzmaßnahme für Phase 6, sondern eine bestehende Eigenschaft, die hier nur bestätigt wird.
- **Der KI-Agent läuft über einen echten API-Key**, nicht über Noahs Abo (das würde in einem Container ohnehin nicht funktionieren — kein `claude`-Login dort). Ist `ANTHROPIC_API_KEY` nicht gesetzt, versucht der Server trotzdem den Abo-Pfad, der im Container sauber mit 503 fehlschlägt (kein Crash, nur die Analyse-Funktion ist dann aus) — siehe `client.ts`.
- **Ein Tageslimit** (`agent_call_log`, Default 20 Aufrufe/Tag) schützt vor unkontrollierten Kosten, wenn `ANTHROPIC_API_KEY` gesetzt ist. Bei Sonnet-5-Preisen liegt der Worst Case bei rund einem Dollar am Tag.

## Umgebungsvariablen

| Variable | Nötig? | Wert | Wirkung |
|---|---|---|---|
| `DEMO_SEED` | **ja** | `true` | Befüllt eine leere DB beim Start mit Fake-Daten. Ohne diese Variable bleibt die App leer — und Noahs Mac setzt sie nie, kann seine echte DB also nie treffen. |
| `HOST` | **ja** | `0.0.0.0` | Ohne das bindet der Server nur auf `127.0.0.1` *innerhalb* des Containers — von außen unerreichbar, Railway kann nicht durchrouten. |
| `ANTHROPIC_API_KEY` | für den KI-Agenten | `sk-ant-...` von [platform.claude.com](https://platform.claude.com) | Schaltet den echten API-Pfad frei (statt des lokalen Abo-Wegs). **Das erste Secret, das dieses Projekt je hatte** — nie in `.env`, nie committen, nur als Deploy-Secret bei Railway. |
| `KASSENSTURZ_DEFAULT_LANG` | **ja, für die Demo** | `en` | Zwei Wirkungen: die Sprache, in der die Oberfläche beim **ersten** Aufruf startet (wer umschaltet, überschreibt das dauerhaft im eigenen Browser via `localStorage`), **und** die Sprache der Demo-Daten selbst — Empfänger, Verwendungszwecke, Sparziel-Name und die zwei vorbereiteten Berichte. Nicht gesetzt → Deutsch, deshalb bleibt Noahs Mac unverändert. Unbekannter Wert → ebenfalls Deutsch, kein Fehler. **Achtung:** Die Daten entstehen beim Seed, also beim Start mit leerer DB — eine Änderung dieser Variablen wirkt auf die Daten erst beim nächsten Neustart (was hier ohnehin jeder Redeploy tut, da es kein Volume gibt). |
| `AGENT_DAILY_LIMIT` | optional | Zahl, Default `20` | Tagesobergrenze für echte Modellaufrufe. |
| `PORT` | nein | — | Setzt Railway automatisch, der Code liest es bereits (`index.ts`). |

## Schritte, die nur Noah selbst machen kann

Ich kann das Repo vorbereiten, aber keinen Account bei einem Drittanbieter für dich anlegen, keine Zahlungsdaten hinterlegen und keinen API-Key erzeugen — das sind alles Dinge, die deine Zustimmung und deinen Login brauchen.

1. **API-Key erzeugen:** [platform.claude.com](https://platform.claude.com) → Account/Organisation mit Guthaben → API-Key anlegen. Falls die Console ein Budget-/Ausgabenlimit pro Key oder Workspace anbietet, dort direkt ein niedriges Limit setzen — zusätzlich zum `AGENT_DAILY_LIMIT` im Code, nicht statt dessen.
2. **Railway-Account** unter [railway.app](https://railway.app) anlegen (Login per GitHub ist am einfachsten, da direkt verknüpft).
3. **Neues Projekt** → „Deploy from GitHub repo" → das Repo `camillenoah09-cpu/Kassensturz` auswählen (ggf. die Railway-GitHub-App erst für das Repo autorisieren, falls es privat ist).
4. **Umgebungsvariablen setzen** (Projekt → Variables): `DEMO_SEED=true`, `HOST=0.0.0.0`, `KASSENSTURZ_DEFAULT_LANG=en`, `ANTHROPIC_API_KEY=<dein Key>`, optional `AGENT_DAILY_LIMIT`.
5. **Kein Volume hinzufügen** — das ist Absicht (siehe oben), nicht vergessen.
6. **Deploy auslösen** (passiert bei Schritt 3 meist automatisch; Railway nutzt `railway.json` im Repo für Build/Start-Kommando).
7. **Domain prüfen:** Railway vergibt eine `*.up.railway.app`-URL automatisch (Settings → Networking → „Generate Domain", falls nicht automatisch geschehen).
8. **Nach dem ersten Deploy verifizieren:** `<url>/api/health` → `{"ok":true}`; `<url>/api/config` → `{"defaultLang":"en"}`; `<url>/` → die App mit sechs Monaten Fake-Daten, **auf Englisch — samt Daten** (Transaktionen zeigen „Example Supermarket", nicht „REWE Markt"); in der Seitenleiste `DE` klicken → Oberfläche auf Deutsch, die Daten bleiben englisch (sie stehen so in der DB, siehe Tabelle oben); „Analyse" → „Neu erzeugen" klicken, um den echten API-Pfad einmal zu testen (kostet einen Aufruf vom Tageslimit).

Danach: jeder Push auf den Branch, den Railway beobachtet, deployt automatisch neu (Standardverhalten) — und jeder Neustart setzt die Demo-Daten frisch.

## Bewusst nicht abgesichert

Import, Kategorien, Regeln und Sparziel-Zuweisungen sind im Demo-Deploy genauso offen wie überall sonst — kein Zugriffsschutz, keine Ratenbegrenzung. Für ein Portfolio mit Fake-Daten und niedrigem Traffic ist das Risiko gering (schlimmstenfalls verunstaltet jemand den Demo-Datensatz bis zum nächsten Neustart); echtes Geld kostet ausschließlich der Agent-Endpunkt, und nur der ist begrenzt. Siehe decisions.md 2026-08-11 für die Abwägung.
