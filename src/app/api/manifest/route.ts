import { lookup } from "node:dns/promises";

import { NextRequest, NextResponse } from "next/server";

// Proxy IIIF manifest fetches server-side to avoid CORS restrictions. Many
// institutions either omit Access-Control-Allow-Origin entirely or reject
// non-simple requests triggered by custom browser headers.
//
// This is a public endpoint that fetches an arbitrary user-supplied URL, so it
// is hardened against SSRF: every hostname is DNS-resolved and rejected if it
// maps to a private/loopback/link-local/reserved address, redirects are
// followed manually with the same check on each hop, and error responses are
// generic so an internal host's response/identity can't leak back.

// node:dns needs the Node.js runtime (not Edge).
export const runtime = "nodejs";

const MAX_REDIRECTS = 5;

function isBlockedIPv4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true; // malformed — fail closed
  }
  const [a, b] = p;
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // private
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local (incl. 169.254.169.254 metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark 198.18/15
  if (a >= 224) return true; // multicast (224/4) + reserved (240/4)
  return false;
}

function isBlockedIPv6(ip: string): boolean {
  const s = ip.toLowerCase().split("%")[0]; // strip zone id
  if (s === "::1" || s === "::") return true; // loopback / unspecified
  // IPv4-mapped / -embedded (::ffff:127.0.0.1, ::127.0.0.1) — check the v4 part.
  if (s.includes(".")) {
    const v4 = s.split(":").pop();
    if (v4) return isBlockedIPv4(v4);
  }
  const first = parseInt(s.split(":")[0] || "0", 16) || 0;
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/** Resolve a hostname and return true only if every address is publicly routable. */
async function hostIsAllowed(hostname: string): Promise<boolean> {
  let addrs: { address: string; family: number }[];
  try {
    addrs = await lookup(hostname, { all: true });
  } catch {
    return false; // unresolvable — reject
  }
  if (addrs.length === 0) return false;
  return addrs.every((a) =>
    a.family === 4 ? !isBlockedIPv4(a.address) : !isBlockedIPv6(a.address),
  );
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl.searchParams.get("url");
  if (!url) {
    return NextResponse.json({ error: "Missing url parameter" }, { status: 400 });
  }

  // Follow redirects manually so each hop's host is re-validated (a redirect to
  // an internal address would otherwise bypass the initial check).
  let current = url;
  let response: Response;
  for (let hop = 0; ; hop++) {
    if (hop > MAX_REDIRECTS) {
      return NextResponse.json({ error: "Too many redirects" }, { status: 502 });
    }

    let parsed: URL;
    try {
      parsed = new URL(current);
    } catch {
      return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return NextResponse.json({ error: "Only http/https URLs are allowed" }, { status: 400 });
    }
    if (!(await hostIsAllowed(parsed.hostname))) {
      return NextResponse.json({ error: "Blocked or unresolvable host" }, { status: 400 });
    }

    try {
      response = await fetch(current, {
        redirect: "manual",
        headers: {
          Accept: "application/ld+json, application/json, */*",
          "User-Agent": "ColorChartDetect/1.0 (IIIF manifest proxy; +https://github.com/cogapp)",
        },
      });
    } catch {
      return NextResponse.json({ error: "Failed to fetch manifest" }, { status: 502 });
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) break; // redirect with no target — treat as final
      current = new URL(location, current).toString(); // resolve relative redirects
      continue;
    }
    break;
  }

  if (!response.ok) {
    // Don't echo the upstream URL/body — could leak an internal host's response.
    return NextResponse.json({ error: "Upstream returned an error" }, { status: 502 });
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return NextResponse.json({ error: "Upstream response was not valid JSON" }, { status: 502 });
  }

  return NextResponse.json(data);
}
