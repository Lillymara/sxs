import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { accountKey } from "./accounts";

/**
 * useState that persists to localStorage; falls back to memory if storage is unavailable. Keys that
 * belong to one game account (accounts.ts) are kept per account: App remounts when the account changes.
 */
export function usePersistentState<T extends object>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [key] = useState(() => accountKey(name));
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored ? { ...initial, ...JSON.parse(stored) } : initial;
    } catch {
      return initial;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private mode or blocked storage: keep working without saving.
    }
  }, [key, value]);

  return [value, setValue];
}
