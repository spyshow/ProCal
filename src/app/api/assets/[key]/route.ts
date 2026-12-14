import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getSessionUser } from "@/lib/auth";
import { getLogoAsset } from "@/lib/app-settings";

/**
 * GET /api/assets/[key] — serves a DB-backed uploaded asset (company logos).
 * Authenticated like the rest of the app so this cannot be abused as open
 * file hosting; <img> requests carry the session cookie same-origin.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ key: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { key } = await params;
  const decoded = decodeURIComponent(key);
  const asset = await getLogoAsset(decoded);
  if (!asset) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const bytes = Buffer.from(asset.data, "base64");
  const etag = `"${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}"`;
  const cacheControl = decoded.startsWith("logo:")
    ? "private, max-age=86400, immutable"
    : "private, max-age=300";

  const ifNoneMatch = request.headers.get("If-None-Match");
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": cacheControl,
      },
    });
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": asset.mime,
      "Cache-Control": cacheControl,
      ETag: etag,
      "Content-Length": String(bytes.byteLength),
    },
  });
}
