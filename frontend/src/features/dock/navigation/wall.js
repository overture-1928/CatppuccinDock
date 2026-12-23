import { appUrl } from "../../../shared/lib/navigation";
export const wallKey = () => "dock:wall:" + appUrl();
export function leaveWall() {
  localStorage.removeItem(wallKey());
  location.replace(appUrl());
}
export function wallShare() {
  try {
    return localStorage.getItem(wallKey()) || "";
  } catch {
    return "";
  }
}
