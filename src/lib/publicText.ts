// Checks text that everyone will see (a published loadout's name, notes and author) for links and
// slurs. Used by the site (to say what's wrong before publishing) and the sync service (worker/),
// which has the final say. No imports, so the Worker can bundle it as it is.

/** Words blocked anywhere in the text, even run together or spelled with symbols ("n1gg3r"). */
const ANYWHERE = ["nigger", "nigga", "faggot", "tranny", "wetback", "retarded", "killyourself"];
/** Words blocked only on their own, because they're part of ordinary words ("Scunthorpe", "spice"). */
const WHOLE = ["kys", "fag", "fags", "retard", "retards", "chink", "chinks", "spic", "spics", "kike", "kikes", "coon", "coons", "beaner", "cunt", "cunts", "gook", "dyke", "nazi", "hitler"];

const LINK = /(https?:|www\.|discord\.gg|\b[a-z0-9-]+\.(com|net|org|gg|io|ly|me|xyz|ru|co|tv|link|app|site|shop|club|info|biz)\b)/i;

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", $: "s", "!": "i", "|": "i" };

function simplify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[0134578@$!|]/g, (c) => LEET[c] ?? c);
}

/** What's wrong with text everyone will see: "link", "words", or "" when it's fine. */
export function textProblem(text: string): "" | "link" | "words" {
  if (!text) return "";
  if (LINK.test(text)) return "link";
  const s = simplify(text);
  // Letters only, to catch words split up with spaces or dots.
  const joined = s.replace(/[^a-z]/g, "");
  if (ANYWHERE.some((w) => joined.includes(w))) return "words";
  const words = s.split(/[^a-z]+/);
  if (words.some((w) => WHOLE.includes(w))) return "words";
  return "";
}

/** Limits for a published loadout's author name. */
export const AUTHOR_MAX = 24;
