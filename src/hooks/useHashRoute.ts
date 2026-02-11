import { useEffect, useState } from "react";

export const useHashRoute = (hasPlan: boolean) => {
  const [route, setRoute] = useState<string>(() => {
    const raw = window.location.hash || "";
    const path = raw.startsWith("#") ? raw.slice(1) : raw;
    return path || "/";
  });

  useEffect(() => {
    const onHashChange = () => {
      const raw = window.location.hash || "";
      const path = raw.startsWith("#") ? raw.slice(1) : raw;
      setRoute(path || "/");
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const isWideEditor = route === "/editor";

  useEffect(() => {
    if (isWideEditor && !hasPlan) {
      window.location.hash = "/";
    }
  }, [isWideEditor, hasPlan]);

  return { route, isWideEditor };
};
