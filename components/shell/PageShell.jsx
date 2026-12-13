"use client";

import { NavigationProvider } from "@/components/NavigationProvider";
import { TeamPickerProvider } from "@/components/games/TeamPicker";
import TopBar from "./TopBar";

// The top bar (logo home, search) for pages outside the main routes:
// not-found, errors, offline. Search works there too.
export default function PageShell({ children }) {
  return (
    <NavigationProvider>
      <TeamPickerProvider favorite={null}>
        <TopBar />
        {children}
      </TeamPickerProvider>
    </NavigationProvider>
  );
}
