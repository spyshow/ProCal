import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getCachedEquipmentCatalog } from "@/lib/catalog-cache";

export async function GET(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category");
    const manufacturer = searchParams.get("manufacturer");
    const minCurrent = searchParams.get("minCurrent");
    const maxCurrent = searchParams.get("maxCurrent");

    let equipment = await getCachedEquipmentCatalog();

    if (category) {
      const categories = new Set(
        category
          .split(",")
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean)
      );
      if (categories.size > 0) {
        equipment = equipment.filter((e) => categories.has(e.category.toUpperCase()));
      }
    }

    if (minCurrent) {
      const min = parseFloat(minCurrent);
      if (Number.isFinite(min)) {
        equipment = equipment.filter((e) => e.ratedCurrent >= min);
      }
    }

    if (maxCurrent) {
      const max = parseFloat(maxCurrent);
      if (Number.isFinite(max)) {
        equipment = equipment.filter((e) => e.ratedCurrent <= max);
      }
    }

    if (manufacturer) {
      const mfg = manufacturer.toUpperCase();
      equipment = equipment.filter(
        (e) => e.manufacturer.toUpperCase() === mfg
      );
    }

    return NextResponse.json(
      equipment.map((e) => ({
        ...e,
        familyId: e.family?.id ?? null,
        familyName: e.family?.name ?? null,
      })),
      {
        headers: {
          "Cache-Control": "private, max-age=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (error) {
    console.error("GET Equipment Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
