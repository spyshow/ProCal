import { db } from "@/lib/db";
import { getEffectiveCountrySettings } from "@/lib/country-overrides";
import { getCountryDefaults } from "@/lib/country-defaults";
import { parseMemberPermissions } from "@/lib/project-permissions";
import type { Project, ProjectSummaryItem } from "@/types";

export type { ProjectSummaryItem };

export async function getProjectSummariesForUser(
  user: { id: string; role: string } | null
): Promise<ProjectSummaryItem[]> {
  if (!user) {
    return [];
  }

  try {
    const where =
      user.role === "ADMIN"
        ? {
            OR: [
              { userId: user.id },
              { members: { some: { userId: user.id } } },
            ],
          }
        : {
            OR: [
              { userId: user.id },
              { members: { some: { userId: user.id } } },
            ],
          };

    const rows = await db.project.findMany({
      where,
      select: {
        id: true,
        name: true,
        client: true,
        isTrial: true,
        userId: true,
      },
      orderBy: { updatedAt: "desc" },
    });

    return rows.map((p) => ({
      id: p.id,
      name: p.name,
      client: p.client,
      clientName: p.client || "",
      isTrial: p.isTrial,
      isOwner: p.userId === user.id,
    }));
  } catch (err) {
    console.warn("getProjectSummariesForUser failed:", err);
    return [];
  }
}

export async function getInitialProjectForUser(
  user: { id: string; role: string } | null,
  projectId: string | null | undefined
): Promise<Project | null> {
  if (!user || !projectId) {
    return null;
  }

  try {
    const project = await db.project.findUnique({
      where: { id: projectId },
      include: {
        buildings: {
          include: {
            floorDesigns: {
              include: {
                items: true,
              },
            },
            buildingLoads: true,
          },
        },
        apartmentTemplates: {
          include: { rooms: true },
        },
        loadLibraryItems: true,
        members: {
          include: {
            user: { select: { id: true, name: true, email: true, username: true } },
          },
        },
      },
    });

    if (!project) {
      return null;
    }

    let role: string;
    let permissions: Record<string, string>;

    if (user.role === "ADMIN") {
      role = "PROJECT_MANAGER";
      permissions = parseMemberPermissions(null, "PROJECT_MANAGER");
    } else {
      const member = project.members.find((m) => m.userId === user.id);
      if (member) {
        role = member.role;
        permissions = parseMemberPermissions(member.permissions, member.role);
      } else if (project.userId === user.id) {
        role = "PROJECT_MANAGER";
        permissions = parseMemberPermissions(null, "PROJECT_MANAGER");
      } else {
        return null;
      }
    }

    const effectiveSettings = await getEffectiveCountrySettings();
    const countryDefaults =
      effectiveSettings[project.country] || getCountryDefaults(project.country);

    return JSON.parse(
      JSON.stringify({
        ...project,
        countryDefaults,
        currentMemberRole: role,
        currentMemberPermissions: permissions,
        isOwner: project.userId === user.id,
      })
    ) as Project;
  } catch (err) {
    console.warn("getInitialProjectForUser failed:", err);
    return null;
  }
}
