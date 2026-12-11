// Player ids for the recap's "הבולטים" rows. The recap tables carry names only;
// the box score (already loaded by GameView) has each player's ESPN id.

const SUFFIX = /\b(jr|sr|ii|iii|iv|v)$/;

/** "Nikola Jokić" / "Jaren Jackson Jr." → "nikola jokic" / "jaren jackson". */
export function normalizeName(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(SUFFIX, "")
    .trim();
}

const initialLast = (norm) => {
  const parts = norm.split(" ");
  return parts.length > 1 ? `${parts[0][0]} ${parts.slice(1).join(" ")}` : norm;
};

/**
 * Team name (English, as on the game record) → lookup of that team's players.
 * @param {object|null} boxscore  ESPN summary.boxscore
 * @returns {Map<string, { full: Map<string, string>, short: Map<string, string|null> }>}
 */
export function buildPlayerIndex(boxscore) {
  const index = new Map();
  for (const team of boxscore?.players || []) {
    const full = new Map();
    const short = new Map();
    for (const row of team?.statistics?.[0]?.athletes || []) {
      const id = row?.athlete?.id;
      if (!id) continue;
      const norm = normalizeName(row.athlete.displayName);
      if (!norm) continue;
      full.set(norm, String(id));
      // "J. Brunson": only kept when no teammate shares it.
      const key = initialLast(norm);
      short.set(key, short.has(key) ? null : String(id));
    }
    index.set(normalizeName(team?.team?.displayName), { full, short });
  }
  return index;
}

/** ESPN id for a recap row's player, or null when it can't be matched with confidence. */
export function findPlayerId(index, teamName, playerName) {
  const norm = normalizeName(playerName);
  if (!index || !norm) return null;
  const own = index.get(normalizeName(teamName));
  const teams = own ? [own] : [...index.values()];
  for (const t of teams) if (t.full.has(norm)) return t.full.get(norm);
  for (const t of teams) {
    const id = t.short.get(initialLast(norm));
    if (id) return id;
  }
  return null;
}
