import type { ParsedRobotsGroup, ParsedRobotsRule, ParsedRobotsTxt } from './evidenceTypes.ts';

export function parseRobotsTxt(rawText: string): ParsedRobotsTxt {
  const lines = rawText.split(/\r?\n/);
  const groups: ParsedRobotsGroup[] = [];
  const sitemaps: string[] = [];
  let currentAgents: string[] = [];
  let currentRules: ParsedRobotsRule[] = [];
  const syntaxWarnings: string[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon === -1) {
      syntaxWarnings.push(`Line ${idx + 1}: missing ':' -> "${line.slice(0, 60)}"`);
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      if (currentRules.length > 0 && currentAgents.length > 0) {
        groups.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
      }
      currentAgents.push(val.toLowerCase());
    } else if (key === 'allow' || key === 'disallow') {
      if (currentAgents.length === 0) {
        syntaxWarnings.push(`Line ${idx + 1}: ${key} before User-agent`);
      } else {
        currentRules.push({ type: key, path: val });
      }
    } else if (key === 'sitemap') {
      sitemaps.push(val);
    } else if (key === 'crawl-delay') {
      currentRules.push({ type: 'crawl-delay', path: val });
    } else {
      syntaxWarnings.push(`Line ${idx + 1}: unrecognized directive "${key}"`);
    }
  }
  if (currentAgents.length > 0) groups.push({ agents: currentAgents, rules: currentRules });
  return { groups, sitemaps, syntaxWarnings };
}

export function isAllowedByRobots(
  parsedRobots: ParsedRobotsTxt | null,
  agentToken: string,
  pathWithQuery: string
): { allowed: boolean; matchedRule: string | null } {
  if (!parsedRobots || !parsedRobots.groups.length) return { allowed: true, matchedRule: null };
  const token = agentToken.toLowerCase();
  let matchedGroup = parsedRobots.groups.find(g => g.agents.includes(token));
  if (!matchedGroup) matchedGroup = parsedRobots.groups.find(g => g.agents.includes('*'));
  if (!matchedGroup) return { allowed: true, matchedRule: null };

  let bestRule: ParsedRobotsRule | null = null;
  let bestLen = -1;
  for (const r of matchedGroup.rules) {
    if (r.type !== 'allow' && r.type !== 'disallow') continue;
    if (r.type === 'disallow' && r.path === '') continue;
    const regexStr =
      '^' +
      r.path
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\\\$$/, '$');
    try {
      const rx = new RegExp(regexStr);
      if (rx.test(pathWithQuery)) {
        const specificity = r.path.length;
        if (specificity > bestLen || (specificity === bestLen && r.type === 'allow')) {
          bestLen = specificity;
          bestRule = r;
        }
      }
    } catch {
      // ignore malformed pattern
    }
  }
  if (!bestRule) return { allowed: true, matchedRule: null };
  return { allowed: bestRule.type === 'allow', matchedRule: `${bestRule.type}: ${bestRule.path}` };
}
