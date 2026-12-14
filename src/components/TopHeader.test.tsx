// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const mockPush = vi.fn();
let mockPathname = "/dashboard";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const mockSelectProject = vi.fn();
const mockRefreshProjects = vi.fn(async () => {});
const mockPrefetchProject = vi.fn(async () => {});

let mockContextValue: any = {};

vi.mock("@/context/ProjectContext", () => ({
  useProject: () => mockContextValue,
}));

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({
    user: { id: "u-1", name: "Engineer Lead", role: "USER" },
  }),
}));

vi.mock("@/i18n", () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string) => d || _k,
    isRtl: false,
  }),
}));

vi.mock("@/components/LanguageSelector", () => ({
  LanguageSelector: () => <div data-testid="lang-selector" />,
}));
vi.mock("@/components/ThemeSelector", () => ({
  ThemeSelector: () => <div data-testid="theme-selector" />,
}));
vi.mock("@/components/ApiKeysModal", () => ({
  ApiKeysModal: () => null,
}));
vi.mock("@/hooks/useUpgradeTrialProject", () => ({
  useUpgradeTrialProject: () => ({ upgrading: false, upgradeTrialProject: vi.fn() }),
}));

import { TopHeader } from "./TopHeader";

describe("TopHeader Project Switcher", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = "/dashboard";
    vi.stubGlobal("fetch", fetchMock);
    mockContextValue = {
      selectedProjectId: "p-1",
      selectedProject: { id: "p-1", name: "Alpha Tower", isTrial: false, isOwner: true },
      projects: [
        { id: "p-1", name: "Alpha Tower", clientName: "Acme", isTrial: false, isOwner: true },
        { id: "p-2", name: "Beta Mall", clientName: "Beta Co", isTrial: false, isOwner: true },
      ],
      projectsLoading: false,
      selectProject: mockSelectProject,
      refreshProjects: mockRefreshProjects,
      prefetchProject: mockPrefetchProject,
      currentMemberRole: "PROJECT_MANAGER",
    };
  });

  it("renders project options immediately on click without firing fetch or refreshProjects when summaries exist", () => {
    render(<TopHeader />);

    fireEvent.click(screen.getByTitle("Alpha Tower"));

    expect(screen.getByText("Beta Mall")).toBeInTheDocument();
    expect(screen.queryByText(/loading projects/i)).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockRefreshProjects).not.toHaveBeenCalled();
  });

  it("calls refreshProjects when projects list is empty and idle on dropdown open", () => {
    mockContextValue.projects = [];
    mockContextValue.projectsLoading = false;

    render(<TopHeader />);
    fireEvent.click(screen.getByTitle("Alpha Tower"));

    expect(mockRefreshProjects).toHaveBeenCalledTimes(1);
  });

  it("shows loading indicator without duplicate refresh while projectsLoading is true", () => {
    mockContextValue.projects = [];
    mockContextValue.projectsLoading = true;

    render(<TopHeader />);
    fireEvent.click(screen.getByTitle("Alpha Tower"));

    expect(mockRefreshProjects).not.toHaveBeenCalled();
    expect(screen.getByText(/loading projects/i)).toBeInTheDocument();
  });

  it("shows optimistic selected project name from summaries while full selectedProject is still switching", () => {
    mockContextValue.selectedProjectId = "p-2";
    // selectedProject is still p-1 while /api/projects/p-2 is in-flight
    mockContextValue.selectedProject = { id: "p-1", name: "Alpha Tower", isTrial: false, isOwner: true };

    render(<TopHeader />);

    expect(screen.getByTitle("Beta Mall")).toBeInTheDocument();
    expect(screen.getByText("Beta Mall")).toBeInTheDocument();
  });

  it("triggers prefetchProject on mouseEnter/focus of a dropdown project item", () => {
    render(<TopHeader />);
    fireEvent.click(screen.getByTitle("Alpha Tower"));

    const betaBtn = screen.getByText("Beta Mall").closest("button")!;
    fireEvent.mouseEnter(betaBtn);

    expect(mockPrefetchProject).toHaveBeenCalledWith("p-2");
  });

  it("caps trigger width responsively with truncation so long names never occlude Help & Tour", () => {
    const longName = "4-Building 5-Floor Residential Complex Very Long Name That Must Truncate";
    mockContextValue.selectedProject = { id: "p-1", name: longName, isTrial: false, isOwner: true };

    const { container } = render(<TopHeader />);
    const trigger = screen.getByTitle(longName);
    expect(trigger.className).toContain("max-w-[180px]");
    expect(trigger.className).toContain("sm:max-w-[240px]");
    expect(trigger.className).toContain("lg:max-w-[300px]");
    expect(trigger.className).toContain("xl:max-w-[380px]");

    const leftContainer = container.querySelector("header > div:first-child");
    expect(leftContainer?.className).toContain("min-w-0");
    expect(leftContainer?.className).toContain("flex-1");
  });
});
