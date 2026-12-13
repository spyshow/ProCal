"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import type { Project } from "@/types";
import { SELECTED_PROJECT_STORAGE_KEY, setSelectedProjectCookie } from "@/lib/project-selection";
import { hydrateProjectRelations } from "@/lib/project-relations";

export type PreferredManufacturer = "ABB" | "SCHNEIDER" | "EATON" | "SIEMENS" | "LEGRAND" | "ISKRA" | "MIXED";

export type ProjectMemberRole = "PROJECT_MANAGER" | "ENGINEER" | "QA";
export type PagePermissionAction = "VIEW" | "EDIT" | "NONE";

interface ProjectContextType {
  selectedProjectId: string | null;
  selectedProject: Project | null;
  preferredManufacturer: PreferredManufacturer;
  hasCompletedOnboarding: boolean;
  selectProject: (id: string | null) => void;
  setManufacturer: (mfg: PreferredManufacturer) => void;
  completeOnboarding: () => void;
  refreshProject: () => Promise<void>;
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
}: {
  children: React.ReactNode;
  initialProject?: Project | null;
}) {
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(initialProject?.id ?? null);
  const [selectedProject, setSelectedProject] = useState<Project | null>(() =>
    hydrateProjectRelations(initialProject ?? null)
  );
  const [preferredManufacturer, setPreferredManufacturer] = useState<PreferredManufacturer>(
    (initialProject?.preferredManufacturer as PreferredManufacturer) || "MIXED"
  );
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);
  const hydratedProjectIdRef = useRef<string | null>(initialProject?.id ?? null);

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

  const fetchProjectDetails = useCallback(async (projectId: string) => {
    const existing = inflightFetches.current.get(projectId);
    if (existing) return existing;

    const promise = (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/projects/${projectId}`);
        if (res.ok) {
          const data = await res.json();
          // Only update if this response corresponds to the currently active selection
          if (selectedProjectIdRef.current === projectId) {
            setSelectedProject(hydrateProjectRelations(data));
            if (data.preferredManufacturer) {
              setPreferredManufacturer(data.preferredManufacturer);
              localStorage.setItem("preferred_manufacturer", data.preferredManufacturer);
            }
          }
        } else {
          if (selectedProjectIdRef.current === projectId) {
            setSelectedProject(null);
          }
        }
      } catch (error) {
        if ((error as Error)?.name !== "AbortError" && !(error instanceof TypeError)) {
          console.error("Error fetching project:", error);
        }
        if (selectedProjectIdRef.current === projectId) {
          setSelectedProject(null);
        }
      } finally {
        setLoading(false);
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
      await fetchProjectDetails(selectedProjectId);
    }
  }, [selectedProjectId, fetchProjectDetails]);

  const mutateProject = useCallback((updater: (prev: Project | null) => Project | null) => {
    setSelectedProject((prev) => updater(prev));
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
        preferredManufacturer,
        hasCompletedOnboarding,
        selectProject,
        setManufacturer,
        completeOnboarding,
        refreshProject,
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
