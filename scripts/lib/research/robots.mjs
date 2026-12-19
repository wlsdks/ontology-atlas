// What a site's robots.txt asks of one program (RFC 9309), and whether it opts out of being given to
// a model (Cloudflare's Content-Signal line). A 4xx answer means no rules, anything else unreadable
// means stay out; the caller turns that into `null` or a refusal.

function pattern(rule) {
  const end = rule.endsWith('$');
  const body = (end ? rule.slice(0, -1) : rule).split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${body}${end ? '$' : ''}`);
}

/** Whether `robots` (the file's text) lets `agent` read `pathname`: the longest rule wins, allow on a tie. */
export function robotsAllow(robots, agent, pathname) {
  const groups = [];
  let open = null;
  for (const line of robots.split(/\r?\n/)) {
    const field = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/i.exec(line);
    if (!field) continue;
    const [, name, value] = field;
    if (/^user-agent$/i.test(name)) {
      if (open === null || open.rules.length > 0 || open.optOut) groups.push((open = { agents: [], rules: [], optOut: false }));
      open.agents.push(value.toLowerCase());
    } else if (open && /^(?:dis)?allow$/i.test(name)) {
      if (value !== '') open.rules.push({ allow: name.length === 5, value });
    } else if (open && /^content-signal$/i.test(name) && /ai-input\s*=\s*no/i.test(value)) open.optOut = true;
  }
  const named = groups.filter(({ agents }) => agents.some((name) => name !== '*' && agent.toLowerCase().startsWith(name)));
  const applying = named.length > 0 ? named : groups.filter(({ agents }) => agents.includes('*'));
  if (applying.some(({ optOut }) => optOut)) return false;
  const matches = applying.flatMap(({ rules }) => rules).filter(({ value }) => pattern(value).test(pathname));
  const best = matches.sort((a, b) => b.value.length - a.value.length || Number(b.allow) - Number(a.allow))[0];
  return best?.allow ?? true;
}
