// Hash routes, so the app works on any static host with no rewrites.
//   #/           home: open quests
//   #/quest/3    one quest
//   #/new        open a quest

import { useEffect, useState } from "react";

export type Route = { page: "home" } | { page: "quest"; id: number } | { page: "new" };

function parse(hash: string): Route {
  const path = hash.replace(/^#/, "") || "/";
  const m = path.match(/^\/quest\/(\d+)$/);
  if (m) return { page: "quest", id: Number(m[1]) };
  if (path === "/new") return { page: "new" };
  return { page: "home" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => { setRoute(parse(window.location.hash)); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export const href = {
  home: "#/",
  quest: (id: number) => `#/quest/${id}`,
  open: "#/new",
};
