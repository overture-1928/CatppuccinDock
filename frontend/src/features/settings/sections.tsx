import {tr} from "../../shared/lib/locale.js"
import { lazy, Suspense, type ComponentType } from "react";
import { Archive, Bookmark, FolderDown, Library, ShieldCheck, SlidersHorizontal, Users, UsersRound, type LucideIcon } from "lucide-react";

export type SettingsProps = { isAdmin: boolean };
export type Section = {
  id: string;
  name: string;
  icon: LucideIcon;
  view: ComponentType<SettingsProps>;
  adminOnly?: boolean;
  group?: string;
};

export function editor(load: () => Promise<{ default: ComponentType<SettingsProps> }>, options = {}) {
  const Screen = lazy(load);
  return function Editor(props: SettingsProps) {
    return <Suspense fallback={<p role="status">{tr("설정을 불러오는 중이에요")}</p>}>
      <Screen {...props} {...options}/>
    </Suspense>;
  };
}

const core: Section[] = [
  { id: "bookmarks", name: "내 북마크", icon: Bookmark, view: editor(() => import("../bookmarks/BookmarkManager")) },
  { id: "preferences", name: "개인 설정 · 앱 설치", icon: SlidersHorizontal, view: editor(() => import("./components/PersonalSettings")) },
  { id: "library", name: "공개 링크", icon: Library, view: editor(() => import("./components/SharedLibrary")) },
  { id: "backup", name: "백업 · 가져오기", icon: FolderDown, view: editor(() => import("./components/BackupManager")) },
  { id: "trash", name: "휴지통", icon: Archive, view: editor(() => import("./components/TrashManager")) },
  { id: "security", name: "계정 · 보안", icon: ShieldCheck, view: editor(() => import("./components/AccountSecurity")) },
  { id: "backgrounds", name: "GIF · 배경 관리", icon: Library, adminOnly: true, view: editor(() => import("./components/MediaSettings")) },
  { id: "groups", name: "그룹 관리", icon: UsersRound, adminOnly: true, view: editor(() => import("./components/GroupManager")) },
  { id: "users", name: "사용자 관리", icon: Users, adminOnly: true, view: editor(() => import("./components/UserManager")) },
  { id: "shared", name: "공개 링크 관리", icon: Library, adminOnly: true, view: editor(() => import("./components/SharedLibrary"), { manage: true }) },
  { id: "settings", name: "포털 공통 설정", icon: SlidersHorizontal, adminOnly: true, view: editor(() => import("./components/SiteSettings"), { settingsSection: "portal" }) },
  { id: "sso", name: "SSO · 로그인", icon: ShieldCheck, adminOnly: true, view: editor(() => import("./components/SiteSettings"), { settingsSection: "sso" }) },
];

export async function loadSections() {
  const modules = import.meta.glob<Section[]>("../../modules/*/settings.tsx", { import: "default" });
  const sections = new Map<string, Section>();
  const extra = (await Promise.all(Object.values(modules).map(load => load()))).flat();
  for (const section of [...core, ...extra]) {
    if (sections.has(section.id)) throw new Error("중복된 설정 메뉴 " + section.id);
    sections.set(section.id, section);
  }
  return sections;
}
