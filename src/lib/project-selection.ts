export const SELECTED_PROJECT_STORAGE_KEY = "selected_project_id";
export const SELECTED_PROJECT_COOKIE = "procal_selected_project_id";

export function setSelectedProjectCookie(id: string | null): void {
  if (typeof document === "undefined") return;
  if (id) {
    document.cookie = `${SELECTED_PROJECT_COOKIE}=${encodeURIComponent(id)}; path=/; max-age=31536000; SameSite=Lax`;
  } else {
    document.cookie = `${SELECTED_PROJECT_COOKIE}=; path=/; max-age=0; SameSite=Lax`;
  }
}
