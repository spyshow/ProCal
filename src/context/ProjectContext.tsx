"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import type { Project, ProjectSummaryItem } from "@/types";
import { SELECTED_PROJECT_STORAGE_KEY, setSelectedProjectCookie } from "@/lib/project-selection";
import { hydrateProjectRelations } from "@/lib/project-relations";

export type PreferredManufacturer = "ABB" | "SCHNEIDER" | "EATON" | "SIEMENS" | "LEGRAND" | "ISKRA" | "MIXED";

export type ProjectMemberRole = "PROJECT_MANAGER" | "ENGINEER" | "QA";
export type PagePermissionAction = "VIEW" | "EDIT" | "NONE";

const PROJECT_CACHE_TTL_MS = 120_000;

interface ProjectContextType {
  selectedProjectId: string | null;
  selectedProject: Project | null;
  projects: ProjectSummaryItem[];
  projectsLoading: boolean;
  preferredManufacturer: PreferredManufacturer;
  hasCompletedOnboarding: boolean;
  selectProject: (id: string | null) => void;
  setManufacturer: (mfg: PreferredManufacturer) => void;
  completeOnboarding: () => void;
  refreshProject: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  prefetchProject: (id: string) => Promise<void>;
  mutateProject: (updater: (prev: Project | null) => Project | null) => void;
  loading: boolean;
  currentMemberRole: ProjectMemberRole | null;
  currentMemberPermissions: Record<string, PagePermissionAction>;
  isProjectManager: boolean;
  isQA: boolean;
  canView: (pageKey: string) => boolean;
  canEdit: (pageKey: string) => boolean;
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export function ProjectProvider({
  children,
  initialProject = null,
  initialProjects = [],
}: {
  children: React.ReactNode;
  initialProject?: Project | null;
  initialProjects?: ProjectSummaryItem[];
}) {
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(initialProject?.id ?? null);
  const [selectedProject, setSelectedProject] = useState<Project | null>(() =>
    hydrateProjectRelations(initialProject ?? null)
  );
  const [projects, setProjects] = useState<ProjectSummaryItem[]>(initialProjects);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [preferredManufacturer, setPreferredManufacturer] = useState<PreferredManufacturer>(
    (initialProject?.preferredManufacturer as PreferredManufacturer) || "MIXED"
  );
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);
  const hydratedProjectIdRef = useRef<string | null>(initialProject?.id ?? null);
  const projectCacheRef = useRef<Map<string, { project: Project; at: number }>>(new Map());
  if (selectedProject && !projectCacheRef.current.has(selectedProject.id)) {
    projectCacheRef.current.set(selectedProject.id, { project: selectedProject, at: Date.now() });
  }

  useEffect(() => {
    if (initialProjects.length > 0) {
      setProjects(initialProjects);
    }
  }, [initialProjects]);

  // Load initial selection from localStorage and sync cookie
  useEffect(() => {
    const savedProjId = localStorage.getItem(SELECTED_PROJECT_STORAGE_KEY);
    const savedMfg = localStorage.getItem("preferred_manufacturer") as PreferredManufacturer;
    const savedOnboarding = localStorage.getItem("has_completed_onboarding");

    if (initialProject) {
      if (!savedProjId) {
        localStorage.setItem(SELECTED_PROJECT_STORAGE_KEY, initialProject.id);
        setSelectedProjectCookie(initialProject.id);
      } else if (savedProjId !== initialProject.id) {
        hydratedProjectIdRef.current = null;
        setSelectedProjectId(savedProjId);
        setSelectedProjectCookie(savedProjId);
      } else {
        setSelectedProjectCookie(initialProject.id);
      }
    } else if (savedProjId) {
      setSelectedProjectId(savedProjId);
      setSelectedProjectCookie(savedProjId);
    }

    if (savedMfg) setPreferredManufacturer(savedMfg);
    if (savedOnboarding === "true") setHasCompletedOnboarding(true);
  }, [initialProject]);

  // Track latest selected project id to prevent stale fetch race conditions
  const selectedProjectIdRef = useRef<string | null>(selectedProjectId);
  useEffect(() => {
    selectedProjectIdRef.current = selectedProjectId;
  }, [selectedProjectId]);

  // Dedupe concurrent fetches for the same project
  const inflightFetches = useRef<Map<string, Promise<void>>>(new Map());
  const inflightSummariesRef = useRef<Promise<void> | null>(null);

  const loadProjectIntoCache = useCallback(
    async (projectId: string, options?: { force?: boolean; silent?: boolean }) => {
      const force = Boolean(options?.force);
      const silent = Boolean(options?.silent);

      if (!force) {
        const cached = projectCacheRef.current.get(projectId);
        if (cached && Date.now() - cached.at < PROJECT_CACHE_TTL_MS) {
          if (!silent && selectedProjectIdRef.current === projectId) {
            setSelectedProject(cached.project);
            if (cached.project.preferredManufacturer) {
              const mfg = cached.project.preferredManufacturer as PreferredManufacturer;
              setPreferredManufacturer(mfg);
              localStorage.setItem("preferred_manufacturer", mfg);
            }
            setLoading(false);
          }
          return;
        }
      }

      const existing = inflightFetches.current.get(projectId);
      if (existing) return existing;

      const promise = (async () => {
        if (!silent) setLoading(true);
        try {
          const res = await fetch(`/api/projects/${projectId}`);
          if (res.ok) {
            const data = await res.json();
            const hydrated = hydrateProjectRelations(data);
            if (hydrated) {
              projectCacheRef.current.set(projectId, { project: hydrated, at: Date.now() });
            }
            // Only update active selection if this response corresponds to the currently active selection
            if (!silent && selectedProjectIdRef.current === projectId) {
              setSelectedProject(hydrated);
              if (data.preferredManufacturer) {
                setPreferredManufacturer(data.preferredManufacturer);
                localStorage.setItem("preferred_manufacturer", data.preferredManufacturer);
              }
            }
          } else if (!silent && selectedProjectIdRef.current === projectId) {
            setSelectedProject(null);
          }
        } catch (error) {
          if ((error as Error)?.name !== "AbortError" && !(error instanceof TypeError)) {
            console.error("Error fetching project:", error);
          }
          if (!silent && selectedProjectIdRef.current === projectId) {
            setSelectedProject(null);
          }
        } finally {
          if (!silent) setLoading(false);
        }
      })();

      inflightFetches.current.set(projectId, promise);
      try {
        await promise;
      } finally {
        if (inflightFetches.current.get(projectId) === promise) {
          inflightFetches.current.delete(projectId);
        }
      }
    },
    []
  );

  const fetchProjectDetails = useCallback(
    async (projectId: string, force = false) => {
      await loadProjectIntoCache(projectId, { force, silent: false });
    },
    [loadProjectIntoCache]
  );

  const prefetchProject = useCallback(
    async (projectId: string) => {
      if (!projectId) return;
      await loadProjectIntoCache(projectId, { force: false, silent: true });
    },
    [loadProjectIntoCache]
  );

  const refreshProjects = useCallback(async () => {
    if (inflightSummariesRef.current) return inflightSummariesRef.current;

    const promise = (async () => {
      setProjectsLoading(true);
      try {
        const res = await fetch("/api/projects?summary=true");
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data) ? data : (data.projects ?? []);
          setProjects(list);
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError" && !(err instanceof TypeError)) {
          console.error("Error refreshing project list:", err);
        }
      } finally {
        setProjectsLoading(false);
      }
    })();

    inflightSummariesRef.current = promise;
    try {
      await promise;
    } finally {
      if (inflightSummariesRef.current === promise) {
        inflightSummariesRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    if (selectedProjectId) {
      if (hydratedProjectIdRef.current === selectedProjectId) {
        hydratedProjectIdRef.current = null;
        return;
      }
      fetchProjectDetails(selectedProjectId);
    } else {
      setSelectedProject(null);
    }
  }, [selectedProjectId, fetchProjectDetails]);

  const selectProject = useCallback((id: string | null) => {
    hydratedProjectIdRef.current = null;
    setSelectedProjectId(id);
    selectedProjectIdRef.current = id;
    if (id) {
      localStorage.setItem(SELECTED_PROJECT_STORAGE_KEY, id);
    } else {
      localStorage.removeItem(SELECTED_PROJECT_STORAGE_KEY);
    }
    setSelectedProjectCookie(id);
  }, []);

  const setManufacturer = useCallback((mfg: PreferredManufacturer) => {
    setPreferredManufacturer(mfg);
    localStorage.setItem("preferred_manufacturer", mfg);
    // Optionally update in DB
    if (selectedProjectId) {
      fetch(`/api/projects/${selectedProjectId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferredManufacturer: mfg }),
      });
    }
  }, [selectedProjectId]);

  const completeOnboarding = useCallback(() => {
    setHasCompletedOnboarding(true);
    localStorage.setItem("has_completed_onboarding", "true");
  }, []);

  const refreshProject = useCallback(async () => {
    if (selectedProjectId) {
      await fetchProjectDetails(selectedProjectId, true);
    }
  }, [selectedProjectId, fetchProjectDetails]);

  const mutateProject = useCallback((updater: (prev: Project | null) => Project | null) => {
    setSelectedProject((prev) => {
      const next = updater(prev);
      if (next?.id) {
        projectCacheRef.current.set(next.id, { project: next, at: Date.now() });
      }
      return next;
    });
  }, []);

  const currentMemberRole: ProjectMemberRole | null =
    selectedProject?.currentMemberRole || (selectedProject?.isOwner ? "PROJECT_MANAGER" : null);

  const currentMemberPermissions: Record<string, PagePermissionAction> =
    selectedProject?.currentMemberPermissions || {};

  const isProjectManager = currentMemberRole === "PROJECT_MANAGER";
  const isQA = currentMemberRole === "QA";

  const canView = useCallback(
    (pageKey: string): boolean => {
      if (!selectedProject) return true; // Default viewable if no project loaded
      if (isProjectManager) return true;
      if (isQA) return true;
      const perm = currentMemberPermissions[pageKey];
      return perm === "VIEW" || perm === "EDIT" || perm === undefined;
    },
    [selectedProject, isProjectManager, isQA, currentMemberPermissions]
  );

  const canEdit = useCallback(
    (pageKey: string): boolean => {
      if (!selectedProject) return true;
      if (isProjectManager) return true;
      if (isQA) return false;
      const perm = currentMemberPermissions[pageKey];
      return perm === "EDIT" || perm === undefined;
    },
    [selectedProject, isProjectManager, isQA, currentMemberPermissions]
  );

  return (
    <ProjectContext.Provider
      value={{
        selectedProjectId,
        selectedProject,
        projects,
        projectsLoading,
        preferredManufacturer,
        hasCompletedOnboarding,
        selectProject,
        setManufacturer,
        completeOnboarding,
        refreshProject,
        refreshProjects,
        prefetchProject,
        mutateProject,
        loading,
        currentMemberRole,
        currentMemberPermissions,
        isProjectManager,
        isQA,
        canView,
        canEdit,
      }}
    >
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject() {
  const context = useContext(ProjectContext);
  if (context === undefined) {
    throw new Error("useProject must be used within a ProjectProvider");
  }
  return context;
}
