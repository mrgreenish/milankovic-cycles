"use client";

import { createContext, useContext } from "react";
import type { ExperienceContextValue } from "./ExperienceProvider";

// Apart from the provider, which needs the whole orbital record: the header and
// footer of every page look here for a tour to take the lab link from.
export const ExperienceContext = createContext<ExperienceContextValue | null>(
  null,
);

/** The tour's state, or null on a page without the tour. */
export function useOptionalExperience() {
  return useContext(ExperienceContext);
}
