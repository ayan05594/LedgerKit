"use client";

import { createContext } from "react";

/** Routes the shell's Add expense shortcut to the open trip. */
export const TripQuickAdd = createContext<{ open: boolean; close: () => void } | null>(null);
