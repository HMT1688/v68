import React from "react";
import { useAppController } from "./hooks/useAppController";
import { AppWorkspace } from "./components/app/AppWorkspace";

export default function App() {
  const controller = useAppController();
  return <AppWorkspace controller={controller} />;
}
