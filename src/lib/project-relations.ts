import type { Project } from "@/types";

/**
 * Re-links deduplicated relation references (`apartmentTemplate` and
 * `loadLibraryItem`) on building floor items and building loads using the
 * project's top-level `apartmentTemplates` and `loadLibraryItems` arrays.
 */
export function hydrateProjectRelations<T extends Project | null>(project: T): T {
  if (!project || !project.buildings?.length) {
    return project;
  }

  const templateById = new Map(
    (project.apartmentTemplates ?? []).map((tpl) => [tpl.id, tpl])
  );
  const libraryById = new Map(
    (project.loadLibraryItems ?? []).map((lib) => [lib.id, lib])
  );

  const buildings = project.buildings.map((building) => ({
    ...building,
    floorDesigns: (building.floorDesigns ?? []).map((floor) => ({
      ...floor,
      items: (floor.items ?? []).map((item) => ({
        ...item,
        apartmentTemplate:
          item.apartmentTemplate ??
          (item.apartmentTemplateId
            ? templateById.get(item.apartmentTemplateId) ?? null
            : null),
        loadLibraryItem:
          item.loadLibraryItem ??
          (item.loadLibraryItemId
            ? libraryById.get(item.loadLibraryItemId) ?? null
            : null),
      })),
    })),
    buildingLoads: (building.buildingLoads ?? []).map((bl) => ({
      ...bl,
      loadLibraryItem:
        bl.loadLibraryItem ??
        (bl.loadLibraryItemId ? libraryById.get(bl.loadLibraryItemId) ?? null : null),
    })),
  }));

  return {
    ...project,
    buildings,
  } as T;
}
