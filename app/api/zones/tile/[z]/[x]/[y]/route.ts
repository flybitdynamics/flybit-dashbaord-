import { blankTile, renderZoneTile } from "@/app/lib/zone-tiles";

/** A see-through map tile of DigitalSky's red and yellow zones. */
export async function GET(_req: Request, { params }: { params: Promise<{ z: string; x: string; y: string }> }) {
  const { z, x, y } = await params;
  const [zi, xi, yi] = [z, x, y.replace(/\.png$/, "")].map((v) => parseInt(v, 10));
  const valid = [zi, xi, yi].every(Number.isInteger) && xi >= 0 && yi >= 0 && xi < 2 ** zi && yi < 2 ** zi;
  let png: Buffer;
  try {
    png = valid ? await renderZoneTile(zi, xi, yi) : await blankTile();
  } catch (err) {
    console.warn("Zone tile failed:", err instanceof Error ? err.message : err);
    png = await blankTile();
  }
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=21600" },
  });
}
