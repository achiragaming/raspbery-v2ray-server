import type { Rule } from "@/lib/api"

export const KINDS: Record<string, [label: string, example: string]> = {
  "DOMAIN-SUFFIX": ["Domain suffix", "example.com"],
  DOMAIN: ["Domain", "www.example.com"],
  "DOMAIN-KEYWORD": ["Domain keyword", "example"],
  "DOMAIN-WILDCARD": ["Domain wildcard", "*.example.com"],
  "DOMAIN-REGEX": ["Domain regex", "^ads?\\..+$"],
  "RULE-SET": ["Rule set", ""],
  GEOSITE: ["GeoSite", "youtube"],
  GEOIP: ["GeoIP", "LK"],
  "IP-CIDR": ["Destination IP", "10.0.0.0/8"],
  "SRC-IP-CIDR": ["Source IP", "192.168.8.150/32"],
  "DST-PORT": ["Destination port", "443 or 8000-9000"],
  "SRC-PORT": ["Source port", "5000"],
  NETWORK: ["Network", "tcp or udp"],
}

export const GROUP_KINDS = {
  fallback: "Fallback",
  "url-test": "Fastest",
  "load-balance": "Load balance",
  select: "Manual",
  chain: "Chain",
}

export const ruleName = (r: Rule) => {
  const prefix = { "DST-PORT": "Port ", "SRC-PORT": "From port " }[r.kind] ?? ""
  return r.note || `${prefix}${r.value}`
}
