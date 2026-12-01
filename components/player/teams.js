import { nbaEnToHe, nbaShortHe } from "@/utils/consts";

/** ESPN display name ("Boston Celtics") → short Hebrew name ("סלטיקס"). */
export const teamShortHe = (name) => nbaShortHe[name] || nbaEnToHe[name] || name || "";
