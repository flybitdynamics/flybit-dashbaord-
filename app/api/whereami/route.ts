import { NextResponse } from "next/server";

/* The caller's own IP address and roughly where it is, for the device list.
 * The host's own headers are used when it sends them (Vercel, Cloudflare);
 * otherwise the IP is looked up on ipwho.is. Only the caller's IP is sent,
 * nothing about who they are. */

export const dynamic = "force-dynamic";

type Where = { ip: string; city: string; region: string; country: string; isp: string };

const decode = (v: string | null) => {
  if (!v) return "";
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

function isPrivate(ip: string): boolean {
  return (
    !ip ||
    ip === "::1" ||
    ip.startsWith("127.") ||
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    ip.startsWith("fc") ||
    ip.startsWith("fd") ||
    ip.startsWith("fe80")
  );
}

export async function GET(req: Request) {
  const h = req.headers;
  const ip = (
    h.get("cf-connecting-ip") ||
    h.get("x-real-ip") ||
    h.get("x-forwarded-for")?.split(",")[0] ||
    ""
  )
    .trim()
    .replace(/^::ffff:/, "");

  const where: Where = {
    ip,
    city: decode(h.get("x-vercel-ip-city") || h.get("cf-ipcity")),
    region: decode(h.get("x-vercel-ip-country-region") || h.get("cf-region")),
    country: decode(h.get("x-vercel-ip-country") || h.get("cf-ipcountry")),
    isp: "",
  };

  if (isPrivate(ip)) {
    return NextResponse.json({ ...where, city: "", region: "", country: "", isp: "Local network" });
  }

  // Fill in what the host didn't send.
  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,city,region,country,connection`, {
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    const j = (await res.json()) as {
      success?: boolean;
      city?: string;
      region?: string;
      country?: string;
      connection?: { isp?: string; org?: string };
    };
    if (j.success) {
      where.city = where.city || j.city || "";
      where.region = j.region || where.region;
      where.country = j.country || where.country;
      where.isp = j.connection?.isp || j.connection?.org || "";
    }
  } catch {
    // Location is a nicety; the IP alone still goes back.
  }

  return NextResponse.json(where, { headers: { "Cache-Control": "no-store" } });
}
