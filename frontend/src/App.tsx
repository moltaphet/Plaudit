import { useState } from "react";
import type { Wallet } from "./lib/genlayer";
import { CONTRACT, EXPLORER, NETWORK } from "./lib/genlayer";
import { short } from "./lib/format";
import { href, useRoute } from "./lib/route";
import Home from "./pages/Home";
import QuestPage from "./pages/QuestPage";
import NewQuest from "./pages/NewQuest";

export default function App() {
  const route = useRoute();
  const [wallet, setWallet] = useState<Wallet | null>(null);

  return (
    <>
      <header className="top">
        <a className="wordmark" href={href.home}><span className="mark" aria-hidden="true">P</span>Plaudit</a>
        <nav className="nav" aria-label="Main">
          <a href={href.home} aria-current={route.page === "home" ? "page" : undefined}>Quests</a>
          <a href={href.open} aria-current={route.page === "new" ? "page" : undefined}>Open a quest</a>
          <span className="net">{wallet ? short(wallet.address) : `GenLayer ${NETWORK}`}</span>
        </nav>
      </header>

      {route.page === "home" && <Home />}
      {route.page === "quest" && <QuestPage key={route.id} id={route.id} wallet={wallet} onWallet={setWallet} />}
      {route.page === "new" && <NewQuest wallet={wallet} onWallet={setWallet} />}

      <footer className="foot">
        <p>
          Contract <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">{short(CONTRACT ?? "0x")}</a> on
          GenLayer {NETWORK}, GenVM v0.4. Test GEN only. Posts are read from Bluesky's public network.{" "}
          <a href="https://github.com/moltaphet/Plaudit" target="_blank" rel="noreferrer">Source</a>
        </p>
      </footer>
    </>
  );
}
