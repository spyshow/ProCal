import { cookies } from 'next/headers';
import { getSessionUser } from '@/lib/auth';
import { getInitialProjectForUser, getProjectSummariesForUser } from '@/lib/project-loader';
import { SELECTED_PROJECT_COOKIE } from '@/lib/project-selection';
import { ProjectProvider } from '@/context/ProjectContext';
import { AppLayoutContainer } from '@/components/AppLayoutContainer';

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  const cookieStore = await cookies();
  const rawSelectedProjectId = cookieStore.get(SELECTED_PROJECT_COOKIE)?.value;
  let savedProjectId: string | null = null;
  if (rawSelectedProjectId) {
    try {
      savedProjectId = decodeURIComponent(rawSelectedProjectId);
    } catch {
      savedProjectId = rawSelectedProjectId;
    }
  }
  const [initialProject, initialProjects] = user
    ? await Promise.all([
        savedProjectId ? getInitialProjectForUser(user, savedProjectId) : Promise.resolve(null),
        getProjectSummariesForUser(user),
      ])
    : [null, []];

  return (
    <ProjectProvider initialProject={initialProject} initialProjects={initialProjects}>
      <AppLayoutContainer>{children}</AppLayoutContainer>
    </ProjectProvider>
  );
}
