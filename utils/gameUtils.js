import { nbaEnToHe, nbaHeAltNames } from "./consts";

/**
 * Normalize apostrophe-like characters to a standard apostrophe
 * @param {string} str - String to normalize
 * @returns {string} - Normalized string
 */
export function normalizeApostrophes(str) {
  return str.replace(/[\u05F3\u2018\u2019\u02BC\u00B4`]/g, "'"); // ׳ ‘ ’ ʼ ´ `
}

/**
 * Calculate Levenshtein distance between two strings
 * @param {string} a - First string
 * @param {string} b - Second string
 * @returns {number} - Edit distance
 */
function levenshtein(a, b) {
  const matrix = [];
  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b[i - 1] === a[j - 1]) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

/**
 * Find a fuzzy match for a team name in the title and extract the record
 * @param {string} title - Normalized title string
 * @param {string} targetName - Team name to find (normalized)
 * @param {number} maxDistance - Maximum Levenshtein distance allowed
 * @returns {string|null} - Record string or null
 */
function fuzzyExtractRecord(title, targetName, maxDistance = 3) {
  // Find all patterns like "text (record)" in the title
  // Pattern allows digits within team names (e.g., "76ers") but must start with non-digit
  const recordPattern = /([^\d(\s–—][^(]*?)\s*\((\d+[:\-\u2010-\u2015]\d+)\)/g;
  let match;

  while ((match = recordPattern.exec(title)) !== null) {
    const foundName = match[1].trim();
    const record = match[2];

    // Check if the found name is close enough to the target
    const distance = levenshtein(normalizeApostrophes(foundName), targetName);
    if (distance <= maxDistance) {
      return record;
    }
  }

  return null;
}

/**
 * Extract team record from game title string
 * Supports both English and Hebrew team names with fuzzy matching
 * @param {string} title - Game title containing team records
 * @param {string} teamName - English team name
 * @returns {string|null} - Record string (e.g., "23-19") or null
 */
export function extractRecord(title, teamName) {
  if (!title || !teamName) return null;

  const normalizedTitle = normalizeApostrophes(title.replace(/\*+/g, ''));

  // Try English name first (exact match)
  let regex = new RegExp(`${teamName}[^(]*\\((\\d+[:\\-\\u2010-\\u2015]\\d+)\\)`, 'i');
  let match = normalizedTitle.match(regex);
  if (match) return match[1];

  // Try Hebrew name if available
  const hebrewName = nbaEnToHe[teamName];
  if (hebrewName) {
    const normalizedHebrewName = normalizeApostrophes(hebrewName);

    // Try exact match first
    regex = new RegExp(`${normalizedHebrewName}\\s*\\((\\d+[:\\-\\u2010-\\u2015]\\d+)\\)`, 'i');
    match = normalizedTitle.match(regex);
    if (match) return match[1];

    // Fall back to fuzzy matching for spelling variations
    const fuzzyResult = fuzzyExtractRecord(normalizedTitle, normalizedHebrewName);
    if (fuzzyResult) return fuzzyResult;
  }

  // Try alternate Hebrew names (e.g. "פילדלפיה סיקסרס" vs "פילדלפיה 76'רס")
  for (const alt of (nbaHeAltNames[teamName] || [])) {
    const normalizedAlt = normalizeApostrophes(alt);
    const altRegex = new RegExp(`${normalizedAlt}\\s*\\((\\d+[:\\-\\u2010-\\u2015]\\d+)\\)`, 'i');
    const altMatch = normalizedTitle.match(altRegex);
    if (altMatch) return altMatch[1];
    const fuzzyResult = fuzzyExtractRecord(normalizedTitle, normalizedAlt);
    if (fuzzyResult) return fuzzyResult;
  }

  return leftoverRecord(normalizedTitle, teamName);
}

/**
 * A title names two teams, each with a record. When `teamName` is spelled in a
 * way we don't know, its record is the one whose name matches no other team.
 * @param {string} title - Normalized title string
 * @param {string} teamName - English team name
 * @returns {string|null}
 */
function leftoverRecord(title, teamName) {
  const segments = [...title.matchAll(/([^()]*?)\s*\((\d+[:\-\u2010-\u2015]\d+)\)/g)].map((m) => ({
    name: m[1].replace(/^[^\p{L}]+/u, "").trim(),
    record: m[2],
  }));
  if (segments.length !== 2) return null;
  const isOtherTeam = (name) =>
    Object.keys(nbaEnToHe).some(
      (team) =>
        team !== teamName &&
        [team, nbaEnToHe[team], ...(nbaHeAltNames[team] || [])].some((n) => {
          const known = normalizeApostrophes(n);
          return name.includes(known) || levenshtein(normalizeApostrophes(name), known) <= 3;
        })
    );
  const unclaimed = segments.filter((s) => !isOtherTeam(s.name));
  return unclaimed.length === 1 ? unclaimed[0].record : null;
}

/**
 * A team's record for display: null when there's none, or it's 0-0 (the
 * start of a season, or a playoff recap that doesn't track records)
 * @param {string} title - Game title containing team records
 * @param {string} teamName - English team name
 * @returns {string|null}
 */
export function formatRecord(title, teamName) {
  const record = extractRecord(title, teamName);
  return record && !/^0\D0$/.test(record) ? record : null;
}

/**
 * Extract playoff series record from game title
 * Supports format: "| סדרה: 3-1" or "סדרה: 1-0"
 * @param {string} title - Game title
 * @returns {string|null} - Series record (e.g., "3-1") or null
 */
export function extractSeriesRecord(content) {
  if (!content) return null;
  // The series record lives in the first header line of the content, e.g.:
  // "**סן אנטוניו ספרס (62-20) 103 – 106 פורטלנד טרייל בלייזרס (42-40) | סדרה: 1-1**"
  const firstLine = content.split('\n')[0];
  const normalized = normalizeApostrophes(
    firstLine.replace(/\*+/g, '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
  );
  const match = normalized.match(/סדרה[^0-9]*(\d+[-\u2010-\u2015]\d+)/);
  return match ? match[1] : null;
}

/**
 * Generate team logo URL path
 * @param {string} teamName - English team name
 * @returns {string} - Logo URL path
 */
export function getTeamLogoUrl(teamName) {
  if (!teamName) return '/logos/default.png';
  return `/logos/${teamName.toLowerCase().replace(/\s+/g, '-')}.png`;
}

/**
 * Get team initials for fallback display
 * @param {string} teamName - Team name (English or Hebrew)
 * @returns {string} - Two-letter initials
 */
export function getTeamInitials(teamName) {
  if (!teamName) return 'TM';

  // For Hebrew names, take first two characters
  if (/[\u0590-\u05FF]/.test(teamName)) {
    return teamName.substring(0, 2);
  }

  // For English names, take initials of words
  return teamName
    .split(' ')
    .map(w => w[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();
}

/**
 * The winning side, or null when a score is missing (or tied)
 * @param {object} game - Game with home_score / away_score (numbers or null)
 * @returns {"home"|"away"|null}
 */
export function getWinner(game) {
  const { home_score: home, away_score: away } = game;
  if (home == null || away == null || home === away) return null;
  return home > away ? "home" : "away";
}

/** A score for display: "–" when it's missing */
export const formatScore = (score) => (score == null ? "–" : score);

/**
 * "ניקס 105:98 ספרס", winner first with a colon (reads the same way in
 * right-to-left text), or "ספרס נגד ניקס" (away first) when the scores are missing
 * @param {object} game - Game object
 * @param {(team: string) => string} name - Team name formatter
 */
export function matchupText(game, name) {
  if (game.home_score == null || game.away_score == null) return `${name(game.away_team)} נגד ${name(game.home_team)}`;
  const [w, l] = getWinner(game) === "home" ? ["home", "away"] : ["away", "home"];
  return `${name(game[`${w}_team`])} ${game[`${w}_score`]}:${game[`${l}_score`]} ${name(game[`${l}_team`])}`;
}
