import type { ReactNode } from "react";
import { useCompanionSession } from "./hooks/useCompanionSession";

/**
 * Owns the session runtime (effects, IPC, OpenBot). Publishes Chrome/Domain
 * stores so memoized UI can subscribe by frequency without sitting on the
 * mega-hook render path.
 */
export function CompanionRuntime({ children }: { children: ReactNode }) {
  useCompanionSession();
  return children;
}
