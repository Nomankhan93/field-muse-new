import {directoryCache,readDirectory} from './directory';
import {ORGANIZATION_DIRECTORY_COLUMNS,fetchOrganizationContactDetail} from '../lib/organizationContact';
import {workspaceLifecycle,workspaceAuthorityKey,contextWorkspaceIds} from './workspaceLifecycle';
import {useDirectoryPage} from './DirectoryPage';
const SurveyReviewQueue=lazy(()=>import("../features/surveys/SurveyReviewQueue").then(m=>({default:m.SurveyReviewQueue})));
import {AuthoringNavigationGuard,requestAuthoringNavigation,installAuthoringHistoryGuard} from '../shared/authoringNavigation';
import type {ReportSelection} from "../features/analytics/model";
import {isExplicitRoute, parseAppRoute, routePath, writeRoute, type RouteEntityKind, type RouteTarget} from "./routes";
import {
  shouldRunForegroundRefresh,
  workspacePageNeedsAccounts,
  workspacePageNeedsFullActivity,
  workspacePageNeedsGeographies,
  workspacePageNeedsOrganizationDirectory,
  workspacePageNeedsMembershipDirectory,
} from "./workspaceRefresh";
import {AccountActionsMenu, PRIVACY_PANEL_ID, SECURITY_PANEL_ID, SidebarNavigation} from "../components/layout/SidebarNavigation";
import {FieldLanceBrand} from "../components/ui/FieldLanceBrand";
import {WorkflowOverview} from "../components/ui/WorkflowOverview";
import {Button, DataTable, MobileRecordCard, PageHeader} from "../components/ui/FieldLanceUI";
import {getMobileNavigation, getNavigationGroups, readSidebarCollapsed, saveSidebarCollapsed, organizationPageLabel, staffPageLabel, workspaceLabels, workspacePageLabel} from "./navigation";
import type { Session } from "@supabase/supabase-js";
import {
  Activity,
  Award,
  BadgeCheck,
  Briefcase,
  ClipboardCheck,
  Database as DatabaseIcon,
  FileText,
  FolderKanban,
  FolderLock,
  LayoutTemplate,
  PanelLeftClose,
  Scale,
  UserSearch,
  UsersRound,
  Wallet,
  PanelLeftOpen,
  ArrowRight,
  Bell,
  Building2,
  CalendarDays,
  CreditCard,
  ClipboardList,
  HeartHandshake,
  KeyRound,
  LayoutDashboard,
  MapPin,
  Menu,
  Plus,
  ShieldCheck,
  Share2,
  UserRound,
  Users,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { EventList } from "../features/audit/EventList";
import { AccountAccess } from "../features/auth/AccountAccess";
import {resolveWorkspace, workspaceHome, readPreferredWorkspace, rememberPreferredWorkspace, type WorkspaceAccess} from "../features/workspaces/access";
const GeographyManager=lazy(()=>import("../features/geography/GeographyManager").then(m=>({default:m.GeographyManager})));
import { type Geo } from "../features/geography/model";
const Notifications = lazy(() => import("../features/notifications/Notifications").then(m => ({default:m.Notifications})));
const DataSharingWorkspace = lazy(() => import("../features/sharing/DataSharingWorkspace").then(m => ({default:m.DataSharingWorkspace})));
import { MembershipActions } from "../features/organizations/MembershipActions";
import { MembershipForm } from "../features/organizations/MembershipForm";
import membershipStyles from "../features/organizations/MembershipWorkspace.module.css";
import { NgoOperations } from "../features/organizations/NgoOperations";
import { OrgForm } from "../features/organizations/OrgForm";
const PartnerNgoApplication = lazy(() => import("../features/organizations/PartnerNgoApplication").then(m => ({default:m.PartnerNgoApplication})));
const PartnerNgoApplicationsReview = lazy(() => import("../features/organizations/PartnerNgoApplicationsReview").then(m => ({default:m.PartnerNgoApplicationsReview})));
import { OrganizationLogoImage } from "../features/organizations/OrganizationLogo";
const OrganizationDashboard = lazy(() => import("../features/organizations/OrganizationDashboard").then(m => ({default:m.OrganizationDashboard})));
const FieldLanceStaffDashboard = lazy(() => import("../features/operations/FieldLanceStaffDashboard").then(m => ({default:m.FieldLanceStaffDashboard})));
const TaskCenter=lazy(()=>import("../features/operations/TaskCenter").then(m=>({default:m.TaskCenter})));
const ProjectTeamWorkspace = lazy(() => import("../features/projects/ProjectTeamWorkspace").then(m => ({default:m.ProjectTeamWorkspace})));
const ReportsWorkspace = lazy(() => import("../features/analytics/ReportsWorkspace").then(m=>({default:m.ReportsWorkspace})));
const ProjectWorkspace = lazy(() => import("../features/projects/ProjectWorkspace").then(m => ({default: m.ProjectWorkspace})));
import type {ProjectWorkspaceTab} from "../features/projects/ProjectWorkspace";
import {getAuthorizedNavigationPages, getAuthorizedProjectTabs, getCapabilityContract, hasProjectWorkspaceAccess, hasStaffWorkspaceAccess, type NavigationWorkspaceKind} from "./capabilityContract";
const OrganizationSettings=lazy(()=>import("../features/organizations/OrganizationSettings").then(m=>({default:m.OrganizationSettings})));
const OrganizationInvitationInbox=lazy(()=>import("../features/organizations/OrganizationInvitationInbox").then(m=>({default:m.OrganizationInvitationInbox})));
const ReputationCertificates=lazy(()=>import("../features/workforce/ReputationCertificates").then(m=>({default:m.ReputationCertificates})));
import { APP_VERSION } from "./version";
const PayablesWorkspace = lazy(()=>import("../features/payables/PayablesWorkspace").then(m=>({default:m.PayablesWorkspace})));
const ProjectFundingWorkspace = lazy(()=>import("../features/finance/ProjectFundingWorkspace").then(m=>({default:m.ProjectFundingWorkspace})));
const EarningsWorkspace = lazy(()=>import("../features/payments/EarningsWorkspace").then(m=>({default:m.EarningsWorkspace})));
const EWalletWithdrawalWorkspace = lazy(()=>import("../features/payments/EWalletWithdrawalWorkspace").then(m=>({default:m.EWalletWithdrawalWorkspace})));
const MockEWalletSandbox = import.meta.env.DEV ? lazy(()=>import("../features/payments/MockEWalletSandbox").then(m=>({default:m.MockEWalletSandbox}))) : () => null;
const WithdrawalOperationsWorkspace = lazy(()=>import("../features/payments/WithdrawalOperationsWorkspace").then(m=>({default:m.WithdrawalOperationsWorkspace})));
const BeneficiaryCasesWorkspace = lazy(()=>import("../features/cases/BeneficiaryCasesWorkspace").then(m=>({default:m.BeneficiaryCasesWorkspace})));
const DelegatedCasesWorkspace = lazy(()=>import("../features/cases/DelegatedCasesWorkspace").then(m=>({default:m.DelegatedCasesWorkspace})));
const AssistanceLedgerWorkspace = lazy(()=>import("../features/assistance/AssistanceLedgerWorkspace").then(m=>({default:m.AssistanceLedgerWorkspace})));
const VerificationWorkspace = lazy(() => import("../features/verification/VerificationWorkspace").then(m => ({default:m.VerificationWorkspace})));
const ProjectGovernance = lazy(() => import("../features/governance/ProjectGovernance").then(m => ({default:m.ProjectGovernance})));
const CanonicalWorkbench = lazy(() => import("../features/registry/canonical/CanonicalWorkbench").then(m => ({ default: m.CanonicalWorkbench })));
const SurveyProjects = lazy(() =>
  import("../features/surveys/SurveyProjects").then((m) => ({
    default: m.SurveyProjects,
  })),
);
const SurveyTemplates = lazy(() =>
  import("../features/surveys/SurveyTemplates").then((m) => ({
    default: m.SurveyTemplates,
  })),
);
import {flushActiveDraft} from "../features/surveys/activeDraft";
import {lockFieldDevice} from "../features/surveys/fieldOwner";
const SurveySyncStatus=lazy(()=>import("../features/surveys/SurveySyncStatus").then(m=>({default:m.SurveySyncStatus})));

const Directory = lazy(() => import("../features/volunteers/Directory").then(m => ({default:m.Directory})));
const Documents=lazy(()=>import("../features/volunteers/Documents").then(m=>({default:m.Documents})));
const ExperiencePanel=lazy(()=>import("../features/volunteers/ExperiencePanel").then(m=>({default:m.ExperiencePanel})));
import { ProfileDetailsView } from "../features/volunteers/ProfileDetailsView";
import { ProfileForm } from "../features/volunteers/ProfileForm";
import { ProfilePhoto } from "../features/volunteers/ProfilePhoto";
import { isMissingRpcError, type VolunteerProfileDetail } from "../features/volunteers/profilePrivacy";
const InvitationsPanel=lazy(()=>import("../features/workforce/InvitationsPanel").then(m=>({default:m.InvitationsPanel})));
const WorkforceMarketplace = lazy(() => import("../features/workforce/WorkforceMarketplace").then(m => ({default:m.WorkforceMarketplace})));
const WorkAvailabilitySchedule = lazy(() => import("../features/workforce/WorkAvailabilitySchedule").then(m => ({default:m.WorkAvailabilitySchedule})));
const AttendanceWorkspace = lazy(() => import("../features/workforce/AttendanceWorkspace").then(m => ({default:m.AttendanceWorkspace})));
import type { FieldMapViewStore } from "../features/maps/fieldMapViewState";
const FieldOperationsMap = lazy(() => import("../features/maps/FieldOperationsMap").then(m => ({default:m.FieldOperationsMap})));
const FieldWorkerDashboard = lazy(() => import("../features/workforce/FieldWorkerDashboard").then(m => ({default:m.FieldWorkerDashboard})));
import { db, rpc } from "../lib/supabase/client";
import { reportDiagnostic, userFacingError, friendlyError } from "../lib/observability";
import { OTHER_DEVICES_REVOKED_NOTICE, revokeOtherSessions, type SignOutScope } from "../lib/sessionRevocation";
const MfaSecurityPanel=lazy(()=>import("../features/auth/MfaSecurityPanel").then(m=>({default:m.MfaSecurityPanel})));
const ConsentRetentionPanel=lazy(()=>import("../features/privacy/ConsentRetentionPanel").then(m=>({default:m.ConsentRetentionPanel})));
import { evaluateStepUp, gatedCapabilityForPage, isMfaUnavailableError, isStepUpBlocking, loadMfaState, readOrStartGrace, type MfaClient, type StepUpDecision } from "../lib/mfaStepUp";
import type { Database } from "../lib/supabase/database.types";
import { Row } from "../shared/legacyTypes";
import { Badge, human } from "../shared/ui/FormFields";
function navigationIcon(page: string) {
  if (["Task Center", "Survey review"].includes(page)) return ClipboardList;
  if (["My profile"].includes(page)) return UserRound;
  if (["Partner NGO application", "Access status", "NGO applications", "Organization Settings", "Partner NGOs"].includes(page)) return Building2;
  if (["My Attendance", "My Timesheets", "My Schedule", "My Availability"].includes(page)) return CalendarDays;
  if (["E-Wallets & withdrawals", "Withdrawal operations", "E-Wallet sandbox"].includes(page)) return CreditCard;
  if (["Beneficiary cases", "Assistance ledger", "My Cases", "My Follow-ups"].includes(page)) return HeartHandshake;
  if (page === "Accounts") return KeyRound;
  if (["Geography", "My Field Map"].includes(page)) return MapPin;
  if (page === "Data sharing") return Share2;
  if (page === "Notifications" || page === "Invitations") return Bell;
  if (["Reports & Analytics", "Project funding", "Activity"].includes(page)) return Activity;
  if (page === "Work experience" || page === "Reputation & Certificates") return Award;
  if (page === "Available Opportunities") return Briefcase;
  if (page === "My Applications") return FileText;
  if (page === "My Assigned Surveys") return ClipboardCheck;
  if (page === "Workforce payables") return Wallet;
  if (page === "Recruitment" || page === "Workforce marketplace") return UserSearch;
  if (page === "Project team") return UsersRound;
  if (["Volunteers", "Memberships"].includes(page)) return Users;
  if (page === "Private documents") return FolderLock;
  if (page === "Survey projects") return FolderKanban;
  if (page === "Verification") return BadgeCheck;
  if (page === "Project governance") return Scale;
  if (page === "Survey templates") return LayoutTemplate;
  if (page === "Canonical registry") return DatabaseIcon;
  return LayoutDashboard;
}

function mobileNavigationIcon(target: string) {
  if (target === "Overview") return LayoutDashboard;
  if (["Available Opportunities", "Workforce marketplace"].includes(target)) return Users;
  if (["My Assigned Surveys", "Survey projects", "Task Center"].includes(target)) return ClipboardList;
  if (target === "Workforce payables") return CreditCard;
  if (target === "My profile") return UserRound;
  if (target === "Partner NGOs") return Building2;
  if (target === "Notifications") return Bell;
  return navigationIcon(target);
}

export function Workspace({ session, openField }: { session: Session; openField:()=>void }) {
  const fieldMapViews = useMemo<FieldMapViewStore>(() => new Map(), [session.user.id]);
  const [browserRoute,setBrowserRoute]=useState(()=>parseAppRoute());
  const [reportSelection,setReportSelection]=useState<ReportSelection|null>(null);
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed);
  function toggleSidebar() { setCollapsed(old => {saveSidebarCollapsed(!old);return !old;}); }
  const [account, setAccount] = useState<Row | null>(null),
    [profiles, setProfiles] = useState<Row[]>([]),
    [directoryOrgs, setOrgs] = useState<Row[]>([]),
    [directoryMembers, setMembers] = useState<Row[]>([]),
    [ownOrgs, setOwnOrgs] = useState<Row[]>([]),
    [ownMembers, setOwnMembers] = useState<Row[]>([]),
    [projectStaff, setProjectStaff] = useState<Row[]>([]),
    [staffProjects, setStaffProjects] = useState<Row[]>([]),
    [accounts, setAccounts] = useState<Row[]>([]),
    [events, setEvents] = useState<Row[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [page, setPageState] = useState(()=>browserRoute.page || "Overview"),
    [scope, setScope] = useState(""),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [selected, setSelected] = useState<Row | null>(null),
    [selectedDetail, setSelectedDetail] = useState<VolunteerProfileDetail | null>(null),
    [selectedDetailState, setSelectedDetailState] = useState<"idle"|"loading"|"ready"|"pending-db"|"refused">("idle"),
    [focusedProject, setFocusedProject] = useState<Row | null>(null),
    [orgEdit, setOrgEdit] = useState<Row | null>(null),
    orgEditContactFor = useRef<string>(""),
    [menu, setMenu] = useState(false),
    [showMfaPanel, setShowMfaPanel] = useState(false),
    [showPrivacyPanel, setShowPrivacyPanel] = useState(false),
    [mfaDecision, setMfaDecision] = useState<StepUpDecision | null>(null),
    [mfaGateRevision, setMfaGateRevision] = useState(0),
    [geographies, setGeographies] = useState<Geo[]>([]),
    [notifications, setNotifications] = useState<import('../lib/supabase/database.types').Database['public']['Tables']['notifications']['Row'][]>([]);
  useEffect(()=>{
    if(!menu)return;
    const media=window.matchMedia('(max-width:800px)');
    const closeOnDesktop=()=>{if(!media.matches)setMenu(false)};
    closeOnDesktop();media.addEventListener('change',closeOnDesktop);
    const drawer=document.getElementById('workspace-navigation');
    const main=document.getElementById('workspace-main');
    if(media.matches){main?.setAttribute('inert','');drawer?.querySelector<HTMLElement>('button,select')?.focus()}
    const trap=(event:KeyboardEvent)=>{
      if(event.key!=='Tab'||!media.matches||!drawer||document.querySelector('dialog[open]'))return;
      const items=Array.from(drawer.querySelectorAll<HTMLElement>('button:not(:disabled),select,a[href]')).filter(el=>el.getClientRects().length);
      const first=items[0],last=items.at(-1);
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
    };
    document.addEventListener('keydown',trap);
    return()=>{main?.removeAttribute('inert');media.removeEventListener('change',closeOnDesktop);document.removeEventListener('keydown',trap)};
  },[menu]);
  const browserPathRef=useRef(location.pathname);
  useEffect(()=>{
    return installAuthoringHistoryGuard(async()=>{await flushActiveDraft();navigationEpoch.current++;browserPathRef.current=location.pathname;const route=parseAppRoute();routeRef.current=route;setBrowserRoute(route);},()=>setError("Could not protect device draft. Please retry."));
  },[]);
  function syncRoute(target:{scope:string;page:string;projectId?:string|null;projectTab?:string|null;entityKind?:RouteEntityKind;entityId?:string|null},replace=false){
    const path=routePath(target);
    writeRoute(target,replace);
    browserPathRef.current=path;
    const route = parseAppRoute(path);
    routeRef.current = route;
    setBrowserRoute(route);
  }
  function setPage(next:string,after?:()=>void){
    const navigation=++navigationEpoch.current, epoch=authorityEpoch.current, currentScope=scopeRef.current;
    void requestAuthoringNavigation().then(async leave=>{
      if(!leave)return;await flushActiveDraft();
      if(navigation!==navigationEpoch.current || epoch!==authorityEpoch.current || currentScope!==scopeRef.current || !accessRef.current)return;
      // Directory reads are page-effect owned; do not let slow reads delay navigation.
      setPageState(next);after?.();
    }).catch(e=>setError("Could not protect device draft: "+friendlyError(e)));
  }
  const [revision, setRevision] = useState(0);
  const [access, setAccessState] = useState<WorkspaceAccess | null>(null);
  const accessRef = useRef<WorkspaceAccess | null>(null);
  function setAccess(next: WorkspaceAccess | null) { accessRef.current = next; setAccessState(next); }
  const lifecycle = useMemo(workspaceLifecycle, [session.user.id]);
  const activeSession=useRef(true);
  const [authorityRevision,setAuthorityRevision] = useState(0);
  const [directoryRevision,setDirectoryRevision] = useState(0);
  const [projectRefreshRevision,setProjectRefreshRevision] = useState(0);
  const bootstrapComplete = useRef(false);
  const forceForeground = useRef(false);
  const authorityEpoch = useRef(0);
  const navigationEpoch = useRef(0);
  const routeRef = useRef(browserRoute);
  routeRef.current = browserRoute;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const accountRef = useRef(account);
  accountRef.current = account;
  const pageRef = useRef(page);
  pageRef.current = page;
  const workspaceFocusKey = useRef(`${scope}:${page}`);
  useEffect(() => {
    const nextKey = `${scope}:${page}`;
    if (workspaceFocusKey.current === nextKey) return;
    workspaceFocusKey.current = nextKey;
    requestAnimationFrame(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"],dialog[open]')) return;
      document.getElementById("workspace-content")?.focus({ preventScroll: true });
    });
  }, [scope, page]);
  const requestId = useRef(0);
  const organizationKey = useRef<string | null>(null);
  const projectContextRef = useRef<Row[]>([]);
  const assignmentAuthorityRef=useRef('');

  const foregroundRefreshAt = useRef(0);
  const geographiesLoaded = useRef(false);
  const geographiesLoading = useRef(false);
  const directories = useMemo(() => ({
    accounts: directoryCache<Row>(),
    organizations: directoryCache<Row>(),
    memberships: directoryCache<Row>(),
  }), [session.user.id]);
  const scopeTenant=/^[0-9a-f-]{36}$/i.test(scope)?scope:scope.startsWith('project:')?staffProjects.find(p=>p.id===scope.slice(8))?.organization_id:null;
  const orgs = directories.organizations.loaded ? directoryOrgs : scopeTenant?ownOrgs.filter(o=>o.id===scopeTenant):scope.startsWith('project:')?[]:ownOrgs;
  const members = directories.memberships.loaded ? directoryMembers : scopeTenant?ownMembers.filter(m=>m.organization_id===scopeTenant):scope.startsWith('project:')?[]:ownMembers;
  const eventLimitLoaded = useRef(0);
  const eventsLoading = useRef(false);
  function applyAccess(next: WorkspaceAccess, preferred = scopeRef.current || readPreferredWorkspace(session.user.id), followApproval = false, respectRoute = true) {
    setAccess(next);
    const approvalCompleted = followApproval && preferred === 'onboarding' && next.applications?.some(a => a.status === 'approved') && !next.applications?.some(a => !['approved','withdrawn','rejected'].includes(a.status));
    const route = routeRef.current;
    const requestedScope = respectRoute && isExplicitRoute(route) && route.scopeHint ? route.scopeHint : (approvalCompleted ? next.defaultScope : preferred);
    const resolved = resolveWorkspace(next, requestedScope);
    const routeMatches = isExplicitRoute(route) && route.scopeHint === resolved;
    const nextPage = routeMatches && route.page ? route.page : workspaceHome(resolved);
    if (resolved !== scopeRef.current) {
      invalidateDirectories();
      navigationEpoch.current++;
      setScope(resolved);
      scopeRef.current = resolved;
      setSelected(null);
      setFocusedProject(null);
      setOrgEdit(null);
      setQuery("");
      setFilter("all");
    }
    setPageState(nextPage);
    if (route.kind === "root" || (respectRoute && isExplicitRoute(route) && !routeMatches)) syncRoute({scope:resolved,page:nextPage},true);
  }
  async function refreshNotifications() {
    const epoch=authorityEpoch.current;
    const result = await db!
      .from("notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    if (result.error) throw result.error;
    if(epoch===authorityEpoch.current && accessRef.current) setNotifications(result.data || []);
  }
  // Own profile details are RPC-only after migration 00900 (direct
  // table SELECT on detail columns is revoked). Before the owner
  // applies 00900 hosted, the RPC does not exist yet, so fall back to
  // the legacy own-row read; that path stops working by design once
  // 00900 lands, when the RPC is present.
  async function fetchOwnProfile(): Promise<Row | null> {
    try {
      const detail = await rpc("get_volunteer_profile", { p_user: session.user.id, p_org: null }) as unknown as VolunteerProfileDetail;
      return detail as unknown as Row;
    } catch (e) {
      if (/profile not available/i.test((e as Error)?.message || "")) return null;
      if (!isMissingRpcError(e)) throw e;
      const result = await db!
        .from("volunteer_profiles")
        .select("*")
        .eq("user_id", session.user.id)
        .maybeSingle();
      if (result.error) throw result.error;
      return result.data ? result.data as Row : null;
    }
  }
  async function refreshOwnProfile() {
    const epoch=authorityEpoch.current;
    const profile = await fetchOwnProfile();
    if(epoch===authorityEpoch.current && accessRef.current) setProfiles(profile ? [profile] : []);
  }
  // Full profile is detail-on-demand: the directory card never carries
  // contact fields, so opening a profile calls the audited,
  // relationship-redacted RPC. Pre-00900 the RPC is missing and the
  // card is shown with an honest pending notice instead of a legacy
  // full-row read.
  const selectedDetailRequest = useRef(0);
  async function fetchSelectedDetail(userId: string) {
    // Cross-person race guard: only the latest request for the person
    // still selected, in the same scope and authority epoch, may publish.
    // A slow response for volunteer A must never render under B's card,
    // and a detail fetched in one workspace must not surface in another.
    const request = ++selectedDetailRequest.current;
    const epoch = authorityEpoch.current;
    const requestScope = scopeRef.current;
    const stillCurrent = () =>
      request === selectedDetailRequest.current &&
      epoch === authorityEpoch.current &&
      requestScope === scopeRef.current &&
      selectedRef.current?.user_id === userId &&
      Boolean(accessRef.current);
    setSelectedDetail(null);
    setSelectedDetailState("loading");
    try {
      const detail = await rpc("get_volunteer_profile", {
        p_user: userId,
        p_org: ["poem","personal","onboarding"].includes(requestScope) ? null : requestScope,
      }) as unknown as VolunteerProfileDetail;
      if (!stillCurrent() || detail?.user_id !== userId) return;
      setSelectedDetail(detail);
      setSelectedDetailState("ready");
    } catch (e) {
      if (!stillCurrent()) return;
      setSelectedDetailState(isMissingRpcError(e) ? "pending-db" : "refused");
    }
  }
  useEffect(() => {
    if (selected?.user_id) void fetchSelectedDetail(selected.user_id);
    else { selectedDetailRequest.current++; setSelectedDetail(null); setSelectedDetailState("idle"); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.user_id, scope]);
  async function ensureGeographies(force = false) {
    if ((!force && geographiesLoaded.current) || geographiesLoading.current) return;
    geographiesLoading.current = true;
    try {
      const rows: Geo[] = [];
      for (let offset = 0; ; offset += 1000) {
        const result = await db!
          .from("geographies")
          .select("*")
          .order("id")
          .range(offset, offset + 999);
        if (result.error) throw result.error;
        rows.push(...(result.data || []));
        if ((result.data || []).length < 1000) break;
      }
      setGeographies(rows);
      geographiesLoaded.current = true;
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      geographiesLoading.current = false;
    }
  }
  // Step 3 (00950): phone/address are RPC-only; merge the entitled
  // contact detail into the organization edit form when it opens.
  useEffect(()=>{
    const id=orgEdit?.id;
    if(!id||page!=="Partner NGOs"||orgEdit.phone!==undefined||orgEditContactFor.current===id)return;
    orgEditContactFor.current=id;
    let live=true;
    fetchOrganizationContactDetail(id)
      .then(detail=>{if(live)setOrgEdit(current=>current?.id===id?{...current,phone:detail.phone,address:detail.address}:current)})
      .catch(()=>{});
    return()=>{live=false};
  },[orgEdit,page]);
  async function ensureAccounts() {
    if(!accessRef.current)return;
    const global = scopeRef.current==='poem' && ['admin','super_admin'].includes(accountRef.current?.platform_role);
    await directories.accounts.load(
      (start,end) => {
        const query=db!.from('accounts').select('*', {count:'exact'});
        return (global ? query : query.eq('id',session.user.id)).order('full_name').order('id').range(start,end);
      },
      row => row.id,
      setAccounts, setError,
    );
  }
  async function ensureEvents(limit = 4, force = false) {
    if ((!force && eventLimitLoaded.current >= limit) || eventsLoading.current) return;
    eventsLoading.current = true;
    const epoch=authorityEpoch.current;
    try {
      const result = await db!
        .from("audit_events")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (result.error) throw result.error;
      if(epoch!==authorityEpoch.current || !accessRef.current)return;
      setEvents(result.data || []);
      eventLimitLoaded.current = limit;
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      eventsLoading.current = false;
    }
  }
  function organizationWorkspaceIds(value: WorkspaceAccess | null) {
    return (value?.workspaces || []).map(w => w.id).filter(id => /^[0-9a-f-]{36}$/i.test(id)).sort();
  }
  function invalidateDirectories() {
    setDirectoryRevision(n=>n+1);
    Object.values(directories).forEach(cache => cache.reset());
    setAccounts([]);
    setOrgs([]);
    setMembers([]);
  }
  function invalidateAuthority(protectDraft=true) {
    authorityEpoch.current++;
    navigationEpoch.current++;
    const epoch=authorityEpoch.current;
    // Revocation cannot wait for authoring confirmation. Start the existing
    // owner-bound encrypted draft flush before unmounting; never discard data.
    if(protectDraft&&accessRef.current)void flushActiveDraft().catch(e=>{
      if(activeSession.current && epoch===authorityEpoch.current){reportDiagnostic("offline",e,{operation:"protect_active_draft",phase:"access_change",online:navigator.onLine});setError("Could not protect the latest device draft. Previously saved copies remain on this device.");}
    });
    setAuthorityRevision(n=>n+1);
    setNotifications([]);setEvents([]);eventLimitLoaded.current=0;
    invalidateDirectories();
    setSelected(null);setFocusedProject(null);setOrgEdit(null);setReportSelection(null);
    setQuery("");setFilter("all");
    fieldMapViews.clear();
  }
  function clearAccessContext(protectDraft=true) {
    organizationKey.current=null;
    invalidateAuthority(protectDraft);
    setAccess(null);setOwnOrgs([]);setOwnMembers([]);
    setProjectStaff([]);setStaffProjects([]);projectContextRef.current=[];assignmentAuthorityRef.current='';
    setNotifications([]);setEvents([]);eventLimitLoaded.current=0;
  }
  async function refreshOwnOrganizationContext(fresh: WorkspaceAccess, request: number, refreshedAccount: Row, assignments: Row[], reloadDirectories=false) {
    const ids = organizationWorkspaceIds(fresh);
    const projectIds = fresh.workspaces.map(w=>w.id).filter(id=>id.startsWith('project:')).map(id=>id.slice(8));
    const current=()=>request===requestId.current;
    // Only retain assignments explicitly returned by the current RPC; active
    // rows alone are insufficient (date windows and organization status matter).
    const eligibleAssignments=assignments.filter(a=>projectIds.includes(a.project_id)&&a.user_id===session.user.id&&a.status==='active');
    const assignmentKey=workspaceAuthorityKey(null,null,[],[],eligibleAssignments);
    const oldAccess=accessRef.current;
    const oldScopes=oldAccess?.workspaces.map(w=>w.id).sort().join(':');
    const newScopes=fresh.workspaces.map(w=>w.id).sort().join(':');
    if(oldAccess && (oldScopes!==newScopes || accountRef.current?.platform_role!==refreshedAccount.platform_role || assignmentAuthorityRef.current!==assignmentKey))clearAccessContext();
    try {
      const [organizations, memberships, projects] = await Promise.all([
        ids.length ? readDirectory<Row>((start,end)=>db!.from('organizations').select(ORGANIZATION_DIRECTORY_COLUMNS,{count:'exact'}).in('id',ids).order('id').range(start,end),row=>row.id,current) : Promise.resolve([] as Row[]),
        ids.length ? readDirectory<Row>((start,end)=>db!.from('organization_memberships').select('*',{count:'exact'}).eq('user_id',session.user.id).in('organization_id',ids).order('organization_id').order('user_id').range(start,end),row=>row.organization_id+':'+row.user_id,current) : Promise.resolve([] as Row[]),
        projectIds.length ? readDirectory<Row>((start,end)=>db!.from('survey_projects').select('*',{count:'exact'}).in('id',projectIds).order('id').range(start,end),row=>row.id,current) : Promise.resolve([] as Row[]),
      ]);
      if (!current()) return null;
      const allowed=contextWorkspaceIds(fresh.workspaces.map(w=>w.id),organizations,memberships,eligibleAssignments,projects,session.user.id,hasStaffWorkspaceAccess(refreshedAccount.platform_role));
      const next={...fresh,workspaces:fresh.workspaces.filter(w=>allowed.includes(w.id)),defaultScope:allowed.includes(fresh.defaultScope)?fresh.defaultScope:allowed[0]||'access'};
      const key=workspaceAuthorityKey(refreshedAccount.platform_role,refreshedAccount.status,allowed,memberships,eligibleAssignments);
      if(organizationKey.current!==key) {
        invalidateAuthority();
        organizationKey.current=key;
      } else if(reloadDirectories) invalidateDirectories();
      setOwnOrgs(organizations.filter(o=>allowed.includes(o.id)));setOwnMembers(memberships.filter(m=>allowed.includes(m.organization_id)));
      const scopedProjects=projects.filter(p=>allowed.includes('project:'+p.id));
      setProjectStaff(eligibleAssignments.filter(a=>allowed.includes('project:'+a.project_id)));setStaffProjects(scopedProjects);projectContextRef.current=scopedProjects;assignmentAuthorityRef.current=assignmentKey;
      setAccount(refreshedAccount);accountRef.current=refreshedAccount;
      return next;
    } catch(e) {
      // A failed permission-context read is not evidence of retained authority.
      if(current())clearAccessContext();
      throw e;
    }
  }
  async function ensureOrganizationDirectory() {
    if(!accessRef.current)return;
    const scope=scopeRef.current;
    const tenant=/^[0-9a-f-]{36}$/i.test(scope)?scope:scope.startsWith('project:')?projectContextRef.current.find(p=>p.id===scope.slice(8))?.organization_id:null;
    if(scope.startsWith('project:')&&!tenant)return;
    await directories.organizations.load(
      (start,end) => {
        const query=db!.from('organizations').select(ORGANIZATION_DIRECTORY_COLUMNS, {count:'exact'});
        return (tenant?query.eq('id',tenant):scope==='poem'?query:query.eq('status','active')).order('name').order('id').range(start,end);
      },
      row => row.id, setOrgs, setError,
    );
  }
  async function ensureMembershipDirectory() {
    if(!accessRef.current)return;
    const global=scopeRef.current==='poem'&&['admin','super_admin'].includes(accountRef.current?.platform_role);
    await directories.memberships.load(
      (start,end) => {
        const query=db!.from('organization_memberships').select('*', {count:'exact'});
        return (global?query:query.eq('user_id',session.user.id)).order('organization_id').order('user_id').range(start,end);
      },
      row => row.organization_id+':'+row.user_id, setMembers, setError,
    );
  }
  async function readNavigationAccess(request:number) {
    const [accountResult,fresh,staffAssignments]=await Promise.all([
      db!.from('accounts').select('*').eq('id',session.user.id).single(),
      rpc('my_workspace_access',{}) as unknown as Promise<WorkspaceAccess>,
      db!.from('project_staff_assignments').select('*').eq('user_id',session.user.id).eq('status','active'),
    ]);
    if(request!==requestId.current)return null;
    if(accountResult.error||staffAssignments.error){clearAccessContext();throw accountResult.error||staffAssignments.error;}
    if(!accountResult.data || accountResult.data.status!=='active'){
      clearAccessContext();setAccount(accountResult.data);accountRef.current=accountResult.data;return null;
    }
    return refreshOwnOrganizationContext(fresh,request,accountResult.data,(staffAssignments.data||[]) as Row[]);
  }
  async function openNotificationTarget(target: RouteTarget) {
    if(!(await requestAuthoringNavigation()) || !activeSession.current)return;
    return lifecycle.run(async()=>{
    const request = ++requestId.current;
    await flushActiveDraft();
    if(request!==requestId.current)return;
    let fresh: WorkspaceAccess | null;
    try { fresh=await readNavigationAccess(request); }
    catch(e){if(request===requestId.current)clearAccessContext();throw e;}
    if (!fresh || request !== requestId.current) return;
    const resolved = resolveWorkspace(fresh, target.scope);
    if (resolved !== target.scope) { applyAccess(fresh); throw new Error("This notification target is no longer available or your access has changed."); }
    applyAccess(fresh, target.scope, false, false);
    if (resolved !== scopeRef.current) {
      setScope(resolved);
      scopeRef.current = resolved;
      setSelected(null);
      setFocusedProject(null);
      setOrgEdit(null);
      setQuery("");
      setFilter("all");
    }
    rememberPreferredWorkspace(session.user.id, resolved);
    setPageState(target.page);
    syncRoute({...target,scope:resolved});
    setMenu(false);
    });
  }

  async function switchWorkspace(next: string, approved=false) {
    setMenu(false);
    if(!approved&&!(await requestAuthoringNavigation()))return;
    if(!activeSession.current)return;
    return lifecycle.run(async()=>{
    const request = ++requestId.current;
    try {
      await flushActiveDraft();
      if(request!==requestId.current)return;
      const fresh = await readNavigationAccess(request);
      if (!fresh || request !== requestId.current) return;
      applyAccess(fresh, next, false, false);
      const resolved = resolveWorkspace(fresh, next);
      rememberPreferredWorkspace(session.user.id, resolved);
      const home=workspaceHome(resolved);
      setPageState(home);
      syncRoute({scope:resolved,page:home});
      setMenu(false);
    } catch (e) { if(request!==requestId.current)return; reportDiagnostic("workspace",e,{operation:"switch_workspace",online:navigator.onLine}); clearAccessContext(); setError(userFacingError(e,"FieldLance could not switch workspaces. Refresh and try again.")); }
    });
  }
  async function beginOnboarding(kind: 'worker' | 'organization') {
    if(!(await requestAuthoringNavigation()))return;
    setBusy(true);
    try {
      await flushActiveDraft();
      await rpc('begin_workspace_onboarding', {p_kind:kind});
      await load();
      await switchWorkspace(kind === 'worker' ? 'personal' : 'onboarding',true);
    } catch (e) { reportDiagnostic("workspace",e,{operation:"begin_onboarding",online:navigator.onLine}); setError(userFacingError(e,"FieldLance could not start this workspace setup. Refresh and try again.")); }
    finally { setBusy(false); }
  }
  async function load(options: {forceGeographies?: boolean} = {}) {
    if(!activeSession.current)return;
    return lifecycle.run(()=>loadWorkspace(options));
  }
  async function loadWorkspace(options: {forceGeographies?: boolean} = {}) {
    const request = ++requestId.current;
    setError("");
    try {
      const [accountResult, fresh] = await Promise.all([
        db!.from("accounts").select("*").eq("id", session.user.id).single(),
        rpc("my_workspace_access", {}) as unknown as Promise<WorkspaceAccess>,
      ]);
      if (accountResult.error) throw accountResult.error;
      if (request !== requestId.current) return;
      const refreshedAccount = accountResult.data;

      if (!refreshedAccount) {
        throw new Error("Unable to refresh account.");
      }

      if (refreshedAccount.status !== "active") {
        bootstrapComplete.current=false;clearAccessContext();
        setAccount(refreshedAccount);accountRef.current=refreshedAccount;
        setProfiles([]);
        setLoading(false);
        return;
      }
      const [ownProfile, eventResult, notificationResult, staffAssignments] = await Promise.all([
        fetchOwnProfile(),
        db!.from("audit_events").select("*").order("created_at", { ascending: false }).limit(4),
        db!.from("notifications").select("*").order("created_at", { ascending: false }).limit(100),
        db!.from("project_staff_assignments").select("*").eq("user_id", session.user.id).eq("status", "active"),
      ]);
      if (request !== requestId.current) return;
      for (const result of [eventResult, notificationResult, staffAssignments]) {
        if (result.error) throw result.error;
      }
      setProfiles(ownProfile ? [ownProfile] : []);
      const next=await refreshOwnOrganizationContext(fresh, request, refreshedAccount, (staffAssignments.data || []) as Row[], true);
      if (!next || request !== requestId.current) return;
      setEvents(eventResult.data || []);eventLimitLoaded.current=4;setNotifications(notificationResult.data || []);
      applyAccess(next, scopeRef.current || readPreferredWorkspace(session.user.id), true);
      bootstrapComplete.current=true;
      setRevision((n) => n + 1);
      if (options.forceGeographies) geographiesLoaded.current = false;
      if (workspacePageNeedsGeographies(pageRef.current) || options.forceGeographies) void ensureGeographies(Boolean(options.forceGeographies));
      // Page effects own optional directory and history reads; bootstrap has a
      // terminal state even if one of those transports is slow.
    } catch (e) {
      if (request !== requestId.current) return;
      reportDiagnostic("workspace", e, { operation: "bootstrap", phase: "load", online: navigator.onLine });
      bootstrapComplete.current=false;
      clearAccessContext();
      setError(userFacingError(e, "FieldLance could not load this workspace. Check your connection and retry."));
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }
  async function refreshForeground(force = false) {
    if(!activeSession.current)return;
    if(force)forceForeground.current=true;
    return lifecycle.refresh(async()=>{
      const now=Date.now(), forced=forceForeground.current;
      forceForeground.current=false;
      if (!forced && !shouldRunForegroundRefresh(foregroundRefreshAt.current, now, document.visibilityState)) return;
      foregroundRefreshAt.current=now;
      // A narrow refresh cannot complete a failed initial profile bootstrap.
      if(!bootstrapComplete.current){await loadWorkspace();return;}
      const request=++requestId.current;
      let authorityVerified=false;
      try {
        const [accountResult,fresh,staffAssignments]=await Promise.all([
          db!.from("accounts").select("*").eq("id", session.user.id).single(),
          rpc("my_workspace_access", {}) as unknown as Promise<WorkspaceAccess>,
          db!.from("project_staff_assignments").select("*").eq("user_id", session.user.id).eq("status", "active"),
        ]);
        if(request!==requestId.current)return;
        if(accountResult.error || !accountResult.data || staffAssignments.error) {
          clearAccessContext();throw accountResult.error || staffAssignments.error || new Error('Account unavailable');
        }
        const refreshedAccount=accountResult.data;
        if(refreshedAccount.status!=='active') {
          bootstrapComplete.current=false;clearAccessContext();setAccount(refreshedAccount);accountRef.current=refreshedAccount;setProfiles([]);return;
        }
        const directoryPage=['Accounts','Memberships','Partner NGOs'].includes(pageRef.current);
        const next=await refreshOwnOrganizationContext(fresh, request, refreshedAccount, (staffAssignments.data||[]) as Row[],directoryPage);
        if(!next || request!==requestId.current)return;
        applyAccess(next,scopeRef.current || readPreferredWorkspace(session.user.id),true);
        authorityVerified=true;
        setProjectRefreshRevision(n=>n+1);
        // Access has been reconciled before ancillary refreshes. A notification
        // or activity error must never keep a revoked tenant visible.
        const eventLimit=workspacePageNeedsFullActivity(pageRef.current)?100:4;
        const [notificationResult,eventResult]=await Promise.all([
          db!.from("notifications").select("*").order("created_at",{ascending:false}).limit(100),
          db!.from("audit_events").select("*").order("created_at",{ascending:false}).limit(eventLimit),
        ]);
        if(request!==requestId.current)return;
        if(!notificationResult.error)setNotifications(notificationResult.data||[]);
        if(!eventResult.error){setEvents(eventResult.data||[]);eventLimitLoaded.current=eventLimit;}
        if(notificationResult.error || eventResult.error)throw notificationResult.error || eventResult.error;
        setError("");
      } catch(e) {
        if(request!==requestId.current)return;
        reportDiagnostic("workspace",e,{operation:"foreground_refresh",phase:"refresh",online:navigator.onLine});
        foregroundRefreshAt.current=0;
        if(!authorityVerified){bootstrapComplete.current=false;clearAccessContext();}
        setError(userFacingError(e,"FieldLance could not refresh the current workspace. Retry to verify current access."));
      }
    }).then(()=>{if(forceForeground.current&&activeSession.current)void refreshForeground();});
  }
  const latestRefresh = useRef(refreshForeground);
  latestRefresh.current = refreshForeground;
  useEffect(() => {
    activeSession.current=true;
    void load();
    const refresh = () => { void latestRefresh.current(); };
    const reconnect = () => { void latestRefresh.current(true); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', reconnect);
    return () => {
      activeSession.current=false;
      requestId.current++;
      authorityEpoch.current++;navigationEpoch.current++;
      lifecycle.reset();bootstrapComplete.current=false;forceForeground.current=false;foregroundRefreshAt.current=0;
      Object.values(directories).forEach(cache => cache.reset());
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', reconnect);
    };
  }, [session.user.id]);
  useEffect(() => {
    if (loading || !access || !validScope || !pageAllowed) return;
    if (workspacePageNeedsGeographies(page)) void ensureGeographies();
    if (workspacePageNeedsOrganizationDirectory(page)) void ensureOrganizationDirectory();
    if (workspacePageNeedsMembershipDirectory(page)) void ensureMembershipDirectory();
    if (workspacePageNeedsAccounts(page)) void ensureAccounts();
    if (workspacePageNeedsFullActivity(page)) void ensureEvents(100);
  }, [page, scope, revision, authorityRevision, directoryRevision, loading, Boolean(access)]);
  async function act(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await load();
      setNotice(message);
      return true;
    } catch (e) {
      reportDiagnostic("workspace", e, { operation: "workspace_action", online: navigator.onLine });
      setError(friendlyError(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function logout(scope: SignOutScope = 'local') {
    setMenu(false);
    if(!(await requestAuthoringNavigation()))return;
    try{await flushActiveDraft()}catch(e){setError(friendlyError(e));return;}
    try{const {deviceInventory}=await import("../features/surveys/fieldDeviceLifecycle");const copies=await deviceInventory(session.user.id);if((Object.values(copies.unsynced).some(n=>n>0))&&!window.confirm("Unsynchronized field copies remain on this device. Sign out and retain them encrypted for this account? Use Offline field → Erase my device data for explicit shared-device cleanup."))return;}catch{if(!window.confirm("Device inventory unavailable. Sign out without deleting any field copies?"))return;}
    requestId.current++;lifecycle.reset();bootstrapComplete.current=false;clearAccessContext(false);activeSession.current=false;
    lockFieldDevice();
    const { error } = await db!.auth.signOut({scope});
    if (error) {activeSession.current=true;setError(friendlyError(error));}
  }
  async function signOutOtherDevices() {
    if(!window.confirm("Sign out every other device and session for this account? They will be signed out within up to 1 hour and cannot refresh their session. This device stays signed in. Use this if a device was lost or a session may be compromised."))return;
    try{await revokeOtherSessions(db!);setNotice(OTHER_DEVICES_REVOKED_NOTICE);}
    catch(e){setError(friendlyError(e));}
  }
  const my = profiles.find((p) => p.user_id === session.user.id),
    myOrgs = ownOrgs.filter(
      (o) =>
        o.status === "active" &&
        ownMembers.some(
          (m) =>
            m.organization_id === o.id &&
            m.user_id === session.user.id &&
            m.role === "ngo_admin" &&
            m.status === "active",
        ),
    );
  const projectScope = scope.startsWith("project:");
  const projectScopeId = projectScope ? scope.slice("project:".length) : null;
  const projectScopeAssignment = projectScopeId ? projectStaff.find((item) => item.project_id === projectScopeId) : null;
  const projectScopeProject = projectScopeId ? staffProjects.find((item) => item.id === projectScopeId) : null;
  const routeProject=focusedProject?.id===browserRoute.projectId?focusedProject:null;
  const workspaceProject = projectScopeProject || (page === "Project workspace" ? routeProject : null);
  const workspaceProjectId = projectScopeId || (page === "Project workspace" ? routeProject?.id || null : null);
  const workspaceProjectOrganization = workspaceProject?.organization_id || null;
  const poem = scope === "poem" && hasStaffWorkspaceAccess(account?.platform_role);
  const validScope =
    Boolean(access && (scope === "access" || access.workspaces.some(w => w.id === scope)));
  const organizationWorkspace = !poem && !projectScope && myOrgs.some((item) => item.id === scope);
  const ownsWorkspaceProject = Boolean(workspaceProjectOrganization && myOrgs.some((item) => item.id === workspaceProjectOrganization));
  const capabilities = getCapabilityContract({
    platformRole: account?.platform_role,
    staffWorkspace: poem,
    organizationWorkspace,
    projectWorkspace: projectScope,
    projectRole: projectScopeAssignment?.role,
    ownsWorkspaceProject,
  });
  const {
    superAdmin,
    reviewFieldWorkers: volunteers,
    reviewOrganizations: ngos,
    manageSurveys: surveyManage,
    manageFinance: financeManage,
    manageMemberships,
    managePlatformOperations,
    areaFocalPerson,
    manageCases,
    manageAssistance,
    manageWorkspaceProject: canManageWorkspaceProject,
    manageWorkspaceTeam: canManageWorkspaceTeam,
    manageWorkspaceFinance: canManageWorkspaceFinance,
    manageProjectAssignments: canManageProjectAssignments,
  } = capabilities;
  const gatedCapability = gatedCapabilityForPage(page, { financeManage: Boolean(financeManage), organizationWorkspace });
  useEffect(() => {
    if (!gatedCapability) { setMfaDecision(null); return; }
    if (!db) { setMfaDecision({ decision: "allow-unavailable", message: "Supabase is not configured, so step-up cannot be enforced." }); return; }
    setMfaDecision(null);
    let live = true;
    void (async () => {
      try {
        const mfa = await loadMfaState(db as unknown as MfaClient);
        const graceStart = mfa.hasVerifiedFactor ? null : readOrStartGrace(window.localStorage, session.user.id, Date.now());
        if (live) setMfaDecision(evaluateStepUp({ capability: gatedCapability, aal: mfa.aal, hasVerifiedFactor: mfa.hasVerifiedFactor, mfaAvailable: mfa.available, graceStartMs: graceStart, nowMs: Date.now() }));
      } catch (error) {
        // Fail closed: only a hosted MFA-not-enabled error may pass as
        // allow-unavailable. Any other failure (network, 500, blocked
        // factors request) blocks the gated view with a retry, so an
        // enrolled user cannot bypass step-up by breaking the check.
        if (!live) return;
        if (isMfaUnavailableError(error as { message?: string; code?: string; status?: number })) {
          setMfaDecision({ decision: "allow-unavailable", message: "Two-factor authentication is not enabled on the hosted auth service yet, so step-up cannot be enforced. This capability remains available; enable hosted MFA to enforce it." });
        } else {
          setMfaDecision({ decision: "check-failed", message: "Two-factor status could not be checked right now, so this protected area stays locked. Check your connection and retry, or open Security (MFA)." });
        }
      }
    })();
    return () => { live = false; };
  }, [gatedCapability, session.user.id, mfaGateRevision]);
  const mfaBlocked = Boolean(gatedCapability && mfaDecision && isStepUpBlocking(mfaDecision));
  const mfaChecking = Boolean(gatedCapability && !mfaDecision);
  const onboardingWorkspace = scope === 'onboarding';
  const accessWorkspace = scope === 'access';
  const navigationKind: NavigationWorkspaceKind = onboardingWorkspace
    ? 'onboarding'
    : accessWorkspace
      ? 'access'
      : projectScope
        ? 'project'
        : organizationWorkspace
          ? 'organization'
          : poem
            ? 'staff'
            : 'personal';
  const authorizedPages = getAuthorizedNavigationPages({
    kind: navigationKind,
    capabilities,
    projectRole: projectScopeAssignment?.role,
    dev: import.meta.env.DEV,
  });
  const nav = authorizedPages.map((name) => [name, navigationIcon(name)] as const);
  const navNames = authorizedPages.join("|");
  const canOpenProjectWorkspace = hasProjectWorkspaceAccess({organizationWorkspace, projectWorkspace: projectScope, capabilities});
  const pageAllowed=authorizedPages.includes(page) || (page==='Project workspace' && Boolean(browserRoute.projectId) && canOpenProjectWorkspace);
  useEffect(()=>{
    if(!access || !isExplicitRoute(browserRoute) || !browserRoute.scopeHint) return;
    const resolved=resolveWorkspace(access,browserRoute.scopeHint);
    if(resolved!==browserRoute.scopeHint){
      const home=workspaceHome(resolved);
      if(scopeRef.current!==resolved){invalidateDirectories();navigationEpoch.current++;setScope(resolved);scopeRef.current=resolved;}
      setPageState(home);
      syncRoute({scope:resolved,page:home},true);
      return;
    }
    if(scopeRef.current!==resolved){
      invalidateDirectories();navigationEpoch.current++;setScope(resolved);scopeRef.current=resolved;setSelected(null);setFocusedProject(null);setOrgEdit(null);setQuery("");setFilter("all");
    }
    const requested=browserRoute.page || workspaceHome(resolved);
    const allowed=nav.some(([name])=>name===requested) || (requested==="Project workspace" && Boolean(browserRoute.projectId) && canOpenProjectWorkspace);
    if(allowed)setPageState(requested);
    else {const home=workspaceHome(resolved);setPageState(home);syncRoute({scope:resolved,page:home},true);}
  },[browserRoute,access,navNames]);
  useEffect(()=>{
    const projectId=browserRoute.projectId;
    if(!access || !validScope || !projectId || browserRoute.page!=="Project workspace" || scope.startsWith("project:") || (!organizationWorkspace && !surveyManage)){return;}
    const epoch=authorityEpoch.current;
    let live=true;
    const query=db!.from("survey_projects").select("*").eq("id",projectId);
    if(organizationWorkspace)query.eq('organization_id',scope);
    void query.maybeSingle().then(({data,error})=>{
      if(!live || epoch!==authorityEpoch.current || scope!==scopeRef.current || routeRef.current.projectId!==projectId || !accessRef.current)return;
      if(error || !data){setFocusedProject(null);setError(friendlyError(error, "This project is unavailable in your current workspace."));const home=workspaceHome(scope);setPageState(home);syncRoute({scope,page:home},true);return;}
      setFocusedProject(data as Row);
    });
    return()=>{live=false};
  },[browserRoute.projectId,browserRoute.page,scope,authorityRevision,revision,projectRefreshRevision,validScope,organizationWorkspace,surveyManage]);
  const change = (p: string) => {
    setMenu(false);
    if (!nav.some(([name]) => name === p)) return;
    setPage(p,()=>{setFocusedProject(null);syncRoute({scope,page:p});
    setQuery("");
    setFilter("all");
    setMenu(false);
    setSelected(null);
    setOrgEdit(null);});
  };
  const openReport = (selection:ReportSelection) => {setReportSelection(selection);change("Reports & Analytics")};
  const openProjectWorkspace = (project: Row) => {
    if (!canOpenProjectWorkspace) return;
    const navigation=++navigationEpoch.current, epoch=authorityEpoch.current;
    void requestAuthoringNavigation().then(async leave=>{
      if(!leave)return;await flushActiveDraft();
      if(navigation!==navigationEpoch.current || epoch!==authorityEpoch.current || scope!==scopeRef.current || !accessRef.current)return;
      setFocusedProject(null);
      setPageState("Project workspace");
      syncRoute({scope,page:"Project workspace",projectId:project.id,projectTab:"overview"});
      setQuery("");
      setFilter("all");
      setMenu(false);
      setSelected(null);
      setOrgEdit(null);
    }).catch((e) => setError("Could not protect device draft: " + friendlyError(e)));
  };
  const currentWorkspaceLabel = onboardingWorkspace ? 'Organization onboarding' : accessWorkspace ? 'Account access' : poem
    ? workspaceLabels.staff
    : scope === "personal"
      ? workspaceLabels.personal
      : projectScope
        ? `${projectScopeProject?.title || "Project"} · ${workspaceLabels.project}`
        : `${myOrgs.find((o) => o.id === scope)?.name || "Organization"} · ${workspaceLabels.organization}`;
  const personalWorkspace = !poem && scope === "personal";
  const displayPage = poem ? staffPageLabel(page) : organizationWorkspace ? organizationPageLabel(page) : workspacePageLabel(page, personalWorkspace);
  const unreadNotifications = notifications.filter((n) => !n.read_at).length;
  const mobileWorkspaceKind = personalWorkspace ? "personal" : organizationWorkspace ? "organization" : poem ? "staff" : null;
  const mobileNavigation = mobileWorkspaceKind ? getMobileNavigation(mobileWorkspaceKind, nav.map(([name]) => name)) : [];
  const pageEyebrow = page === "Project workspace" && workspaceProject
    ? "PROJECT OPERATIONS"
    : page === "Partner NGO application"
    ? "ORGANIZATION ONBOARDING"
    : personalWorkspace
      ? page === "Overview" ? "FIELD WORKER WORKSPACE" : "FIELD WORKER"
      : organizationWorkspace
        ? page === "Overview" ? "ORGANIZATION WORKSPACE" : "ORGANIZATION OPERATIONS"
        : poem
          ? page === "Overview" ? "FIELDLANCE STAFF OPERATIONS" : "FIELDLANCE OPERATIONS"
          : "PEOPLE AT THE HEART OF IMPACT";
  const pageTitle = page === "Project workspace"
    ? "Project workspace"
    : onboardingWorkspace && page === 'Partner NGO application' ? 'Your organization application' : accessWorkspace ? 'Choose your next step' : page === "Overview"
    ? poem
      ? "Keep the FieldLance network accountable."
      : scope === "personal"
        ? "Your next opportunity starts here."
        : projectScope
          ? projectScopeProject?.title || "Project workspace"
          : "Build the field team your project needs."
    : displayPage;
  const pageDescription = page === "Partner NGO application"
    ? "Create and submit your organization profile for FieldLance review. Worker enrollment is a separate, optional choice."
    : page === "Notifications"
      ? "Review actionable updates, open the linked workflow and manage communication preferences."
    : page === "Project workspace"
      ? "Navigate project-scoped delivery, evidence, people, impact and administration. Project identity and status remain visible inside the workspace."
    : poem
      ? "Review priority queues, govern access and coordinate trusted operations across the FieldLance network."
      : scope === "personal"
        ? "Find field work, build verified experience and grow your earnings."
        : projectScope
          ? `${human(projectScopeAssignment?.role || "project_staff")} · project-scoped operations and field delivery.`
          : "Manage projects, recruitment, field workers and delivery from one accountable organization workspace.";
  const directoryKey=`${scope}:${authorityRevision}:${revision}:${directoryRevision}`;
  const organizationsPage = useDirectoryPage(orgs, 'Organizations', directoryKey);
  const membersPage = useDirectoryPage(members, 'Memberships', directoryKey);
  const otherAccounts = useMemo(() => accounts.filter(a=>a.id!==session.user.id), [accounts,session.user.id]);
  const accountsPage = useDirectoryPage(otherAccounts, 'Accounts', directoryKey);
  if (loading)
    return (
      <div className="setup" role="status">
        Loading your workspace…
      </div>
    );
  if (!account)
    return (
      <div className="setup">
        <h2>Unable to open your account</h2>
        <p role="alert">
          {error ||
            "Account setup is incomplete. Check that database migrations have been applied."}
        </p>
        <button className="primary" onClick={() => void load()}>
          Retry
        </button>
        <button onClick={()=>void logout()}>Sign out</button>
      </div>
    );
  if (account.status === "suspended")
    return (
      <div className="setup">
        <ShieldCheck size={40} />
        <h1>Account suspended</h1>
        <p>Contact FieldLance to request a review. Data access has been disabled.</p>
        <button onClick={()=>void logout()}>Sign out</button>
      </div>
    );
  if (!access) return <div className="setup"><h2>Unable to verify workspace access</h2><p role="alert">{error || 'Reload to check your current permissions.'}</p><button onClick={() => void load()}>Retry</button><button onClick={()=>void logout()}>Sign out</button></div>;
  if (browserRoute.kind === "unknown") return (
    <main className="setup">
      <h1>Page not found</h1>
      <p>This address is invalid. Your FieldLance data is unchanged.</p>
      <a href={routePath({scope,page:workspaceHome(scope)})}>Open your workspace</a>
    </main>
  );
  if(!validScope || !pageAllowed) return <div className="setup" role="status">Updating workspace permissions… <button type="button" onClick={()=>void load()}>Retry</button></div>;
  return (
    <div className={`app ${collapsed ? "nav-collapsed" : "nav-expanded"} ${personalWorkspace ? "has-mobile-worker-nav" : ""}`} onKeyDown={e=>{if(e.key==='Escape'&&menu){setMenu(false);requestAnimationFrame(()=>document.getElementById('navigation-toggle')?.focus())}}}>
      <AuthoringNavigationGuard/>
      <a className="skip-link" href="#workspace-content">Skip to content</a>
      {menu&&<button className="nav-backdrop" aria-label="Close navigation" onClick={()=>{setMenu(false);requestAnimationFrame(()=>document.getElementById('navigation-toggle')?.focus())}}/>}
      <aside id="workspace-navigation" aria-label="Workspace navigation" className={menu ? "sidebar open" : "sidebar"}>
        <button type="button" className="drawer-close" onClick={()=>{setMenu(false);requestAnimationFrame(()=>document.getElementById('navigation-toggle')?.focus())}}>Close navigation ×</button>
        <button type="button" className="sidebar-collapse" aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} aria-expanded={!collapsed} onClick={toggleSidebar} title={collapsed?'Expand sidebar':'Collapse sidebar'}>{collapsed?<PanelLeftOpen size={20}/>:<PanelLeftClose size={20}/>}</button>
        <FieldLanceBrand variant="wordmark" />
        <div className="sidebar-compact-brand"><FieldLanceBrand variant="icon" /></div>
        <button type="button" className="rail-workspace" title={`Switch workspace: ${currentWorkspaceLabel}`} aria-label="Expand workspace selector" onClick={()=>{setCollapsed(false);saveSidebarCollapsed(false);requestAnimationFrame(()=>document.getElementById('scope')?.focus());}}><Building2 size={19}/></button>
        <div className="workspace-select">
          <label htmlFor="scope">WORKSPACE</label>
          {access.workspaces.length + (scope === 'access' ? 1 : 0) <= 1
            ? <div className="workspace-static" id="scope">{currentWorkspaceLabel}</div>
            : <select
                id="scope"
                value={scope}
                onChange={(e) => void switchWorkspace(e.target.value)}
              >
                {scope === 'access' && <option value="access">Account access</option>}
                {access.workspaces.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
              </select>}
        </div>
        <details className="workspace-actions"><summary>Add workspace</summary>
          <button disabled={busy} onClick={() => void beginOnboarding('organization')}>Register an Organization</button>
          {!access.worker && <button disabled={busy} onClick={() => void beginOnboarding('worker')}>Join as Field Worker</button>}
        </details>
        <SidebarNavigation key={scope}
          groups={getNavigationGroups(onboardingWorkspace?'onboarding':accessWorkspace?'access':poem?'staff':organizationWorkspace?'organization':projectScope?'project':'personal', nav.map(([name])=>name))}
          items={nav} page={page} unread={unreadNotifications} onNavigate={change}
          label={name=>poem ? staffPageLabel(name) : organizationWorkspace ? organizationPageLabel(name) : workspacePageLabel(name, personalWorkspace)}/>
        {!poem && <div className="trust">
          <ShieldCheck />
          <strong>A network built on trust.</strong>
          <p>Your information. Clear permissions. Accountable decisions.</p>
        </div>}
        <AccountActionsMenu
          name={account.full_name || "FieldLance member"}
          detail={account.email || currentWorkspaceLabel}
          initial={((account.full_name || account.email || "F").trim()[0] || "F").toUpperCase()}
          securityOpen={showMfaPanel}
          privacyOpen={showPrivacyPanel}
          onSecurity={()=>{setShowMfaPanel(v=>!v);if(menu){setMenu(false);requestAnimationFrame(()=>document.getElementById('navigation-toggle')?.focus());}}}
          onPrivacy={()=>{setShowPrivacyPanel(v=>!v);if(menu){setMenu(false);requestAnimationFrame(()=>document.getElementById('navigation-toggle')?.focus());}}}
          onSignOut={()=>void logout()}
          onSignOutOtherDevices={()=>void signOutOtherDevices()}
          onSignOutAllDevices={()=>{if(window.confirm("Sign out all devices, including this one?"))void logout('global');}}
        />
      </aside>
      <main id="workspace-main">
        <header className="workspace-topbar">
          <button
            className="mobile-toggle"
            id="navigation-toggle"
            aria-controls="workspace-navigation"
            aria-expanded={menu}
            aria-label="Toggle navigation"
            onClick={() => setMenu(!menu)}
          >
            <Menu />
          </button>
          <div className="header-context">
            <strong>{displayPage}</strong>
            <span>{currentWorkspaceLabel}</span>
          </div>
          <div className="header-tools">
            <button type="button" className="header-icon-button" aria-label={unreadNotifications ? `Notifications, ${unreadNotifications} unread` : "Notifications"} onClick={()=>change("Notifications")}>
              <Bell size={18}/>{unreadNotifications>0&&<span className="header-notification-count" aria-hidden="true">{unreadNotifications}</span>}
            </button>
            {access.worker && <button type="button" className="secondary header-offline-action" onClick={()=>void requestAuthoringNavigation().then(leave=>{if(leave)openField()})}>Offline field</button>}
            {access.worker && <Suspense fallback={<span role="status">Checking sync…</span>}><SurveySyncStatus userId={session.user.id} /></Suspense>}
            <span className="release">v{APP_VERSION}</span>
          </div>
        </header>
        <div className="content" data-worker={personalWorkspace} id="workspace-content" tabIndex={-1} aria-labelledby="workspace-page-title" key={`${session.user.id}:${scope}:${authorityRevision}`}>
          <PageHeader
            className="workspace-page-header"
            eyebrow={pageEyebrow}
            title={pageTitle}
            description={pageDescription}
            actions={page === "Partner NGOs" && ngos ? (
              <Button variant="primary" onClick={() => setOrgEdit({ name: "", status: "pending" })}>
                <Plus size={17} />
                Add organization
              </Button>
            ) : undefined}
          />
          {error && (
            <div className="notice error" role="alert">
              {error}
              <button onClick={() => void load()}>Reload</button>
            </div>
          )}
          {notice && (
            <div className="notice success" role="status">
              {notice}
              <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notification">
                ×
              </button>
            </div>
          )}
          {access.enrollment === 'legacy' && <div className="notice" role="status">Your existing Field Worker access has been preserved. Confirm if you want to use this workspace. <button disabled={busy} onClick={() => void beginOnboarding('worker')}>Confirm Field Worker enrollment</button></div>}
          {accessWorkspace && <section className="panel"><h2>No operational workspace is currently available</h2><p>Your membership may be inactive or your onboarding may be incomplete. Organization members need an authorized admin or project assignment for operational access.</p><button disabled={busy} onClick={() => void beginOnboarding('organization')}>Register an Organization</button><button disabled={busy} onClick={() => void beginOnboarding('worker')}>Join as Field Worker</button><button onClick={() => void load()}>Refresh access</button></section>}
          {showMfaPanel && <div id={SECURITY_PANEL_ID}><Suspense fallback={<p role="status">Loading security settings…</p>}><MfaSecurityPanel userId={session.user.id} onSatisfied={()=>setMfaGateRevision(v=>v+1)} /></Suspense></div>}
          {showPrivacyPanel && <div id={PRIVACY_PANEL_ID}><Suspense fallback={<p role="status">Loading privacy settings…</p>}><ConsentRetentionPanel userId={session.user.id} canManageRetention={Boolean(managePlatformOperations)} /></Suspense></div>}
          {gatedCapability && mfaDecision?.decision === "allow-grace" && <div className="notice" role="status">Two-factor authentication will be required for this area in {mfaDecision.graceDaysRemaining} day{mfaDecision.graceDaysRemaining === 1 ? "" : "s"}. <button type="button" className="secondary" onClick={()=>setShowMfaPanel(true)}>Enroll now</button></div>}
          {gatedCapability && mfaDecision?.decision === "allow-unavailable" && <div className="notice" role="status">{mfaDecision.message}</div>}
          {gatedCapability && mfaDecision?.decision === "check-failed" && <div className="notice error" role="alert">{mfaDecision.message} <button type="button" className="secondary" onClick={()=>setMfaGateRevision(v=>v+1)}>Retry two-factor check</button> <button type="button" className="secondary" onClick={()=>setShowMfaPanel(true)}>Security (MFA)</button></div>}
          {mfaBlocked && gatedCapability && mfaDecision?.decision !== "check-failed" && <Suspense fallback={<p role="status">Loading security settings…</p>}><MfaSecurityPanel userId={session.user.id} gatedCapability={gatedCapability} onSatisfied={()=>setMfaGateRevision(v=>v+1)} /></Suspense>}
          {mfaChecking && <p role="status">Checking two-factor status…</p>}
          {validScope && !mfaBlocked && !mfaChecking && (nav.some(([name]) => name === page) || (page==="Project workspace" && Boolean(workspaceProjectId))) && <Suspense fallback={<p role="status">Loading workspace…</p>}><>
          {page === "Reports & Analytics" && validScope && (poem||organizationWorkspace||projectScope) && <ReportsWorkspace key={`${scope}-${reportSelection?.kind}-${reportSelection?.status}`} organization={organizationWorkspace?scope:null} projectId={projectScopeId} geographies={geographies} initial={reportSelection}/>}
          {page === "Overview" && (
            <>
              {personalWorkspace ? (
                <FieldWorkerDashboard
                  userId={session.user.id}
                  profile={(my as Database['public']['Tables']['volunteer_profiles']['Row'] | null) || null}
                  unread={unreadNotifications}
                  onNavigate={change}
                  onField={openField}
                  onOpenField={projectId=>setPage("Survey projects",()=>syncRoute({scope:"personal",page:"Survey projects",projectId,projectTab:"field-work"}))}
                />
              ) : organizationWorkspace ? (
                <OrganizationDashboard
                  organization={myOrgs.find((item) => item.id === scope) as Database['public']['Tables']['organizations']['Row']}
                  unread={unreadNotifications}
                  onNavigate={change}
                onReport={openReport}
                />
              ) : poem ? (
                <FieldLanceStaffDashboard
                  platformRole={account.platform_role}
                  unread={unreadNotifications}
                  canReviewFieldWorkers={Boolean(volunteers)}
                  canReviewOrganizations={Boolean(ngos)}
                  canManageSurveys={surveyManage}
                  canManageFinance={financeManage}
                  superAdmin={Boolean(superAdmin)}
                  onNavigate={change}
                onReport={openReport}
                />
              ) : (
                <WorkflowOverview staff={false} personal={false} profileStatus={my?.status === "verified" ? "Active" : human(my?.status || "draft")} unread={unreadNotifications} allowed={nav.map(([name])=>name)} onNavigate={change} onField={openField}/>
              )}
              {/* Staff dashboard owns its audit card (metadata-only, capability-gated). */}
              {!poem && <section className="panel">
                <div className="panel-title">
                  <h2>Recent activity</h2>
                  {authorizedPages.includes("Activity") && <button className="link" onClick={() => change("Activity")}>
                    View activity
                  </button>}
                </div>
                <EventList events={events.slice(0, 4)} />
              </section>}
            </>
          )}
          {page === "My profile" && my && (
            <ProfileForm
              key={my.version}
              profile={my}
              geographies={geographies}
              busy={busy}
              saveDraft={(details, geography) =>
                act(
                  () =>
                    rpc("save_my_profile", {
                      p_details: details,
                      p_submit: false,
                      p_version: my.version,
                      p_geography: geography,
                    }),
                  "Draft saved.",
                )
              }
              publish={(details, geography) =>
                act(
                  () =>
                    rpc("publish_my_profile", {
                      p_details: details,
                      p_version: my.version,
                      p_geography: geography,
                    }),
                  my.status === "draft" ? "Profile published." : "Profile changes saved.",
                )
              }
              onPhotoChanged={refreshOwnProfile}
            />
          )}
          {page === "Volunteers" &&
            validScope &&
            (volunteers || (!poem && scope !== "personal")) && (
              <>
                <Directory
                  key={scope + page}
                  organization={poem ? null : scope}
                  geographies={geographies}
                  reviewQueue={false}
                  onSelect={setSelected}
                  revision={revision}
                />
                {selected && (
                  <section className="panel detail">
                    <div className="panel-title">
                      <h2>
                        {selected.details.full_name || "Volunteer profile"}
                      </h2>
                      <button
                        onClick={() => setSelected(null)}
                        aria-label="Close profile"
                      >
                        Close ×
                      </button>
                    </div>
                    {selectedDetailState === "loading" && <p role="status">Loading profile…</p>}
                    {selectedDetailState === "pending-db" && <p role="status">Showing the directory card only. Full-profile access activates after the pending database update is applied.</p>}
                    {selectedDetailState === "refused" && <p role="status">Showing the directory card only. Your current relationship with this volunteer does not include full-profile access.</p>}
                    {selectedDetail && selectedDetail.user_id === selected.user_id && selectedDetail.redacted && <p role="status">Recruitment view: phone, home address, references and photo are withheld until this volunteer has an accepted assignment or active membership with your organization. This profile read was audit-logged.</p>}
                    {selectedDetail && selectedDetail.user_id === selected.user_id && !selectedDetail.redacted && selected.user_id !== session.user.id && <p role="status">Full profile shown under your current relationship with this volunteer. This read was audit-logged.</p>}
                    {selectedDetail && selectedDetail.user_id === selected.user_id && !selectedDetail.redacted && (
                      <ProfilePhoto
                        userId={selected.user_id}
                        name={(selected.details as Record<string, string>).full_name || "Volunteer"}
                        photoPath={selectedDetail.photo_path || null}
                        photoUpdatedAt={selectedDetail.photo_updated_at || null}
                      />
                    )}
                    <ProfileDetailsView
                      details={((selectedDetail && selectedDetail.user_id === selected.user_id ? selectedDetail.details : null) || selected.details) as Record<string, unknown>}
                      geographies={geographies}
                    />
                    <ExperiencePanel
                      key={selected.user_id}
                      userId={selected.user_id}
                      organization={null}
                      orgs={orgs as any}
                      readonly
                    />
                    {volunteers && selected.user_id !== session.user.id && (
                      <>
                        <Documents
                          userId={selected.user_id}
                          owner={false}
                          reviewer={true}
                          onChanged={async () => {
                            await load();
                            await fetchSelectedDetail(selected.user_id);
                          }}
                        />
                      </>
                    )}
                  </section>
                )}
              </>
            )}
          {page === "Partner NGO application" && onboardingWorkspace && validScope && (
            <PartnerNgoApplication
              userId={session.user.id}
              geographies={geographies}
              accountName={account.full_name || ""}
              accountEmail={account.email || ""}
              onChanged={load}
              onOpenOrganization={(organizationId) => {
                void switchWorkspace(organizationId);
              }}
              onBackToDashboard={() => void switchWorkspace(access.defaultScope)}
            />
          )}
          {page === "NGO applications" && ngos && validScope && (
            <PartnerNgoApplicationsReview geographies={geographies} onChanged={load} />
          )}
          {page === "Partner NGOs" && (
            <>
              {orgEdit && ngos && (
                <OrgForm
                  value={orgEdit}
                  busy={busy}
                  cancel={() => setOrgEdit(null)}
                  save={async (d) => {
                    if (
                      await act(
                        () =>
                          rpc("save_organization", {
                            p_id: orgEdit.id || null,
                            p_data: d,
                          }),
                        "Organization saved.",
                      )
                    )
                      setOrgEdit(null);
                  }}
                />
              )}
              {!directories.organizations.loaded && <p role="status">Organization directory not fully loaded. <button type="button" className="secondary" onClick={()=>void ensureOrganizationDirectory()}>Retry directory</button></p>}
              {directories.organizations.loaded && organizationsPage.controls}
              <div className="org-grid">
                {directories.organizations.loaded && organizationsPage.rows.map((o) => (
                  <section className="panel org" key={o.id}>
                    <div className="org-card-heading">
                      <OrganizationLogoImage name={o.name} path={o.logo_path || null} updatedAt={o.logo_updated_at || null} size="card" />
                      <div><h2>{o.name}</h2><small>{o.registration_number || "Partner organization"}</small></div>
                    </div>
                    <Badge value={o.status} />
                    <p>{o.programs || "Programs not yet specified"}</p>
                    <dl>
                      <dt>Areas</dt>
                      <dd>{o.areas || "—"}</dd>
                      <dt>Contact</dt>
                      <dd>{o.contact_person || "—"}</dd>
                      <dt>Email</dt>
                      <dd>{o.email || "—"}</dd>
                      <dt>Registration</dt>
                      <dd>{o.registration_number || "—"}</dd>
                    </dl>
                    {ngos && (
                      <button
                        className="secondary"
                        onClick={() => setOrgEdit(o)}
                      >
                        Edit organization
                      </button>
                    )}
                    <NgoOperations
                      orgId={o.id}
                      geographies={geographies}
                      editable={Boolean(ngos)}
                    />
                  </section>
                ))}
              </div>
              {directories.organizations.loaded && !orgs.length && (
                <div className="panel empty">
                  <Building2 />
                  <h3>No organizations yet</h3>
                </div>
              )}
            </>
          )}
          {page === "Memberships" &&
            poem && manageMemberships && (
              <section className="panel detail">
                <h2>Organization memberships</h2>
                <p>
                  Assign an existing registered account to an NGO. Membership
                  does not automatically share the volunteer’s profile. To replace an Organization Admin, assign the new admin first, then remove the previous membership access below. Removal suspends the membership and keeps its history. Separate survey assignments and platform roles are unchanged.
                </p>
                {(!directories.memberships.loaded || !directories.accounts.loaded || !directories.organizations.loaded) && <p role="status">Membership directory not fully loaded. <button type="button" className="secondary" onClick={()=>void Promise.all([ensureOrganizationDirectory(),ensureMembershipDirectory(),ensureAccounts()])}>Retry directory</button></p>}
                {directories.organizations.loaded && directories.accounts.loaded && <MembershipForm
                  orgs={orgs}
                  accounts={accounts}
                  busy={busy}
                  save={(org, user, role, status) =>
                    act(
                      () =>
                        rpc("set_membership", {
                          p_org: org,
                          p_user: user,
                          p_role: role,
                          p_status: status,
                        }),
                      "Membership updated.",
                    )
                  }
                />}
                {directories.memberships.loaded && membersPage.controls}
                <div className={membershipStyles.desktopRecords}>
                  <DataTable caption="Organization memberships">
                    <thead><tr><th>Organization</th><th>Account</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
                    <tbody>{(directories.memberships.loaded && directories.accounts.loaded && directories.organizations.loaded ? membersPage.rows : []).map((m) => <tr key={m.organization_id + m.user_id}><td>{orgs.find((o) => o.id === m.organization_id)?.name}</td><td>{accounts.find((a) => a.id === m.user_id)?.email}</td><td>{human(m.role)}</td><td><Badge value={m.status} /></td><td><MembershipActions key={`${m.organization_id}:${m.user_id}:${m.role}:${m.status}`} role={m.role} status={m.status} label={`${accounts.find(a=>a.id===m.user_id)?.email||m.user_id} at ${orgs.find(o=>o.id===m.organization_id)?.name||m.organization_id}`} busy={busy} save={(role,status)=>act(()=>rpc('set_membership',{p_org:m.organization_id,p_user:m.user_id,p_role:role,p_status:status}),'Membership updated. Separate project assignments and platform roles are unchanged.')}/></td></tr>)}</tbody>
                  </DataTable>
                </div>
                <div className={membershipStyles.mobileRecords}>{(directories.memberships.loaded && directories.accounts.loaded && directories.organizations.loaded ? membersPage.rows : []).map((m) => { const orgName=orgs.find(o=>o.id===m.organization_id)?.name||m.organization_id; const email=accounts.find(a=>a.id===m.user_id)?.email||m.user_id; return <MobileRecordCard key={m.organization_id+m.user_id} title={email} status={<Badge value={m.status}/>} meta={orgName} rows={[{label:'Role',value:human(m.role)}]} action={<MembershipActions key={`${m.organization_id}:${m.user_id}:${m.role}:${m.status}:mobile`} role={m.role} status={m.status} label={`${email} at ${orgName}`} busy={busy} save={(role,status)=>act(()=>rpc('set_membership',{p_org:m.organization_id,p_user:m.user_id,p_role:role,p_status:status}),'Membership updated. Separate project assignments and platform roles are unchanged.')}/>} />; })}</div>
              </section>
            )}
          {page === "Accounts" && superAdmin && (
            <section className="panel detail">
              <h2>Platform access</h2>
              <p>
                Platform roles are separate from NGO memberships. Suspend an
                account to stop its database access immediately.
              </p>
              {!directories.accounts.loaded && <p role="status">Account directory not fully loaded. <button type="button" className="secondary" onClick={()=>void ensureAccounts()}>Retry directory</button></p>}
              {directories.accounts.loaded && accountsPage.controls}
              {(directories.accounts.loaded ? accountsPage.rows : [])
                .map((a) => (
                  <AccountAccess
                    key={a.id + a.platform_role + a.status}
                    account={a}
                    busy={busy}
                    save={(role, status) =>
                      act(
                        () =>
                          rpc("set_account_access", {
                            p_user: a.id,
                            p_role: role,
                            p_status: status,
                          }),
                        "Account access updated.",
                      )
                    }
                  />
                ))}
            </section>
          )}
          {page === "Geography" && ngos && (
            <GeographyManager rows={geographies} refresh={() => load({forceGeographies:true})} />
          )}
          {page === "Workforce payables" && !poem && scope === "personal" && validScope && <Suspense fallback={<p role="status">Loading earnings…</p>}><EarningsWorkspace key={`earnings-${session.user.id}`} userId={session.user.id} onNavigate={change}/></Suspense>}
          {page === "Workforce payables" && !poem && scope !== "personal" && !projectScope && validScope && <Suspense fallback={<p role="status">Loading payables…</p>}><PayablesWorkspace key={scope} userId={session.user.id} organization={scope}/></Suspense>}
          {page === "E-Wallets & withdrawals" && !poem && scope === "personal" && validScope && <Suspense fallback={<p role="status">Loading e-wallets and withdrawals…</p>}><EWalletWithdrawalWorkspace key={`wallet-${session.user.id}`} onNavigate={change}/></Suspense>}
          {page === "Withdrawal operations" && financeManage && validScope && <Suspense fallback={<p role="status">Loading withdrawal operations…</p>}><WithdrawalOperationsWorkspace/></Suspense>}
          {page === "E-Wallet sandbox" && import.meta.env.DEV && financeManage && validScope && <Suspense fallback={<p role="status">Loading mock e-wallet sandbox…</p>}><MockEWalletSandbox/></Suspense>}
          {page === "Project funding" && validScope && (financeManage || (!poem && scope !== "personal" && !projectScope)) && <Suspense fallback={<p role="status">Loading project funding…</p>}><ProjectFundingWorkspace userId={session.user.id} key={`funding-${scope}`} organization={financeManage?null:scope} platform={financeManage} orgs={orgs as any}/></Suspense>}
          {(page === "My Schedule" || page === "My Availability") && personalWorkspace && validScope && (
            <Suspense fallback={<p role="status">Loading schedule…</p>}>
              <WorkAvailabilitySchedule userId={session.user.id} view={page === "My Availability" ? "availability" : "schedule"} />
            </Suspense>
          )}
          {(page === "My Attendance" || page === "My Timesheets") && personalWorkspace && validScope && (
            <Suspense fallback={<p role="status">Loading attendance…</p>}>
              <AttendanceWorkspace userId={session.user.id} view={page === "My Timesheets" ? "timesheets" : "attendance"} initialAssignmentId={browserRoute.entityKind === "assignment" ? browserRoute.entityId : null} initialSessionId={browserRoute.entityKind === "attendance_session" ? browserRoute.entityId : null} />
            </Suspense>
          )}
          {page === "My Field Map" && personalWorkspace && validScope && (
            <Suspense fallback={<p role="status">Loading field map…</p>}>
              <FieldOperationsMap key={`${session.user.id}:${scope}`} viewStateStore={fieldMapViews} viewStateKey={`${session.user.id}:${scope}:personal`} geographies={geographies} onOpenSource={(row) => {
                if (!row.source_context_id) return;
                if (row.source_kind === "response") { setPageState("Survey projects"); syncRoute({scope,page:"Survey projects",projectId:row.project_id,entityKind:"response",entityId:row.source_context_id}); }
                else if (row.source_kind === "attendance") { setPageState("My Attendance"); syncRoute({scope,page:"My Attendance",entityKind:"assignment",entityId:row.source_context_id}); }
                else if (row.source_kind === "case") { setPageState("My Cases"); syncRoute({scope,page:"My Cases",entityKind:"case",entityId:row.source_context_id}); }
              }} />
            </Suspense>
          )}
          {(page === "My Cases" || page === "My Follow-ups") && personalWorkspace && validScope && (
            <Suspense fallback={<p role="status">Loading delegated case operations…</p>}>
              <DelegatedCasesWorkspace view={page === "My Follow-ups" ? "followups" : "cases"} initialCaseId={page === "My Cases" && browserRoute.entityKind === "case" ? browserRoute.entityId : null} onSelectedCaseChange={(caseId)=>{if(page!=="My Cases")setPageState("My Cases");syncRoute({scope,page:"My Cases",entityKind:caseId?"case":null,entityId:caseId});}} />
            </Suspense>
          )}
          {(["Workforce marketplace", "Available Opportunities", "My Applications", "My Assigned Surveys", "Recruitment"].includes(page)) && validScope && (surveyManage || !poem) && (
            <WorkforceMarketplace
              key={`${scope}-${page}`}
              userId={session.user.id}
              organization={poem || scope === "personal" ? null : projectScope ? (projectScopeProject?.organization_id || null) : scope}
              mode={poem ? "poem" : scope === "personal" ? "personal" : projectScope ? "project" : "ngo"}
              projectScopeId={projectScopeId}
              personalView={page === "Available Opportunities" ? "opportunities" : page === "My Applications" ? "applications" : page === "My Assigned Surveys" ? "assigned" : "all"}
              geographies={geographies}
              orgs={orgs as any}
              focusKind={browserRoute.entityKind === "application" || browserRoute.entityKind === "assignment" ? browserRoute.entityKind : null}
              focusId={browserRoute.entityId}
              onFocusChange={(kind,id)=>{const targetPage=personalWorkspace?(kind==="application"?"My Applications":"My Assigned Surveys"):page;setPageState(targetPage);syncRoute({scope,page:targetPage,entityKind:kind,entityId:id});}}
              initialOpportunityId={browserRoute.entityKind==="opportunity"?browserRoute.entityId:null}
              onOpportunityChange={id=>syncRoute({scope,page,entityKind:id?"opportunity":null,entityId:id})}
              onOpenField={personalWorkspace?(projectId)=>setPage("Survey projects",()=>syncRoute({scope:"personal",page:"Survey projects",projectId,projectTab:"field-work"})):undefined}
              onAttendance={personalWorkspace?(id)=>{setPageState("My Attendance");syncRoute({scope,page:"My Attendance",entityKind:"assignment",entityId:id});}:undefined}
            />
          )}
          {validScope && ["Overview","Invitations","Notifications","Partner NGO application","Access status"].includes(page) && <Suspense fallback={null}><OrganizationInvitationInbox userId={session.user.id} onChanged={load}/></Suspense>}
          {page === "Organization Settings" && validScope && organizationWorkspace && <OrganizationSettings key={scope} organization={scope} userId={session.user.id} geographies={geographies} onChanged={load}/>}
          {page === "Organization Settings" && validScope && ngos && <section className="panel detail"><label className="field">Organization<select value={orgEdit?.id||""} onChange={e=>setOrgEdit(orgs.find(o=>o.id===e.target.value)||null)}><option value="">Choose organization</option>{orgs.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>{orgEdit&&<OrganizationSettings key={orgEdit.id} organization={orgEdit.id} userId={session.user.id} geographies={geographies} reviewer onChanged={load}/>}</section>}
          {page === "Reputation & Certificates" && validScope && <ReputationCertificates key={scope} userId={session.user.id} organization={organizationWorkspace?scope:null} canManage={Boolean(volunteers)}/>}
          {page === "Private documents" && !poem && validScope && (
            <Documents
              userId={session.user.id}
              owner={true}
              reviewer={false}
              onChanged={load}
            />
          )}
          {page === "Work experience" && !poem && validScope && (
            <ExperiencePanel
              key={scope}
              userId={session.user.id}
              organization={scope === "personal" ? null : scope}
              orgs={orgs as any}
            />
          )}
          {page === "Invitations" && !poem && validScope && (
            <InvitationsPanel
              key={scope}
              userId={session.user.id}
              organization={scope === "personal" ? null : scope}
              orgs={orgs as any}
              geographies={geographies}
            />
          )}
          {page === "Survey templates" && validScope && (surveyManage || (!poem && scope !== "personal" && !projectScope)) && (
            <Suspense fallback={<p role="status">Loading templates…</p>}>
              <SurveyTemplates manage={surveyManage} organization={surveyManage ? null : scope} />
            </Suspense>
          )}
          {page === "Project team" && !poem && scope !== "personal" && !projectScope && validScope && (
            <ProjectTeamWorkspace
              key={`team-${scope}-${revision}`}
              userId={session.user.id}
              organization={scope}
              geographies={geographies}
              canManageTeam={true}
            />
          )}
          {page === "Project workspace" && workspaceProjectId && validScope && (
            <ProjectWorkspace
              key={`project-${workspaceProjectId}-${revision}`}
              userId={session.user.id}
              projectId={workspaceProjectId}
              organization={workspaceProjectOrganization}
              project={{
                title: workspaceProject?.title || "Project workspace",
                status: workspaceProject?.status || null,
                organizationId: workspaceProjectOrganization,
                startDate: workspaceProject?.start_date || null,
                endDate: workspaceProject?.end_date || null,
                recruitmentStatus: workspaceProject?.recruitment_status || null,
                projectClosureState: workspaceProject?.project_closure_state || null,
                collectionClosedAt: workspaceProject?.collection_closed_at || null,
                operationalCompletedAt: workspaceProject?.operational_completed_at || null,
                fullyClosedAt: workspaceProject?.fully_closed_at || null,
              }}
              projectRole={projectScopeAssignment?.role || null}
              geographies={geographies}
              orgs={orgs as any}
              canManageTeam={canManageWorkspaceTeam}
              canManageRecruitment={canManageWorkspaceProject}
              canManageProject={canManageWorkspaceProject}
              canManageFinance={canManageWorkspaceFinance}
              canManageCases={canManageWorkspaceProject}
              allowedTabs={getAuthorizedProjectTabs(capabilities)}
              platformFinance={financeManage}
              surveyManage={surveyManage}
              onNavigate={change}
              mapViewStore={fieldMapViews}
              mapViewKey={`${session.user.id}:${scope}:${workspaceProjectId}`}
              onOpenDelegatedCase={(caseId) => {
                const targetPage = scope === "personal" ? "My Cases" : "Beneficiary cases";
                setPageState(targetPage);
                syncRoute({scope,page:targetPage,entityKind:"case",entityId:caseId});
              }}
              routeTab={browserRoute.projectId===workspaceProjectId ? browserRoute.projectTab as ProjectWorkspaceTab | null : null}
              routeEntityKind={browserRoute.projectId===workspaceProjectId ? browserRoute.entityKind : null}
              routeEntityId={browserRoute.projectId===workspaceProjectId ? browserRoute.entityId : null}
              onRouteChange={(tab,entityKind=null,entityId=null)=>syncRoute({scope,page:"Project workspace",projectId:workspaceProjectId,projectTab:tab,entityKind,entityId})}
            />
          )}
          {page === "Survey projects" && validScope && (
            <Suspense fallback={<p role="status">Loading surveys…</p>}>
              <SurveyProjects
                key={scope}
                userId={session.user.id}
                organization={scope === "personal" || poem || projectScope ? null : scope}
                projectId={projectScopeId || (scope === "personal" && browserRoute.page === "Survey projects" ? browserRoute.projectId : null)}
                workspaceMode={personalWorkspace&&browserRoute.projectTab==="field-work"?"field-work":"full"}
                initialResponseId={browserRoute.page === "Survey projects" && browserRoute.entityKind === "response" ? browserRoute.entityId : null}
                manage={surveyManage}
                review={surveyManage || projectScope || (!poem && scope !== "personal")}
                manageAssignments={canManageProjectAssignments}
                orgs={orgs as any}
                geographies={geographies}
                openRecruitment={canManageProjectAssignments ? () => change(projectScope ? "Recruitment" : "Workforce marketplace") : undefined}
                openWorkspace={!projectScope && (organizationWorkspace || surveyManage) ? (project) => openProjectWorkspace(project as unknown as Row) : undefined}
                onBackToWorkspace={projectScope ? () => change("Project workspace") : undefined}
              />
            </Suspense>
          )}
          {page==="Survey review"&&validScope&&surveyManage&&<Suspense fallback={<p role="status">Loading survey review…</p>}><SurveyReviewQueue onOpen={(projectId,responseId)=>setPage("Project workspace",()=>{setFocusedProject(null);syncRoute({scope,page:"Project workspace",projectId,projectTab:"responses",entityKind:"response",entityId:responseId})})}/></Suspense>}
          {page === "Verification" && validScope && <Suspense fallback={<p>Loading verification…</p>}><VerificationWorkspace key={session.user.id+scope} userId={session.user.id} managers={{organization:Boolean(ngos),volunteer:Boolean(volunteers),beneficiary:surveyManage}}/></Suspense>}
          {page === "Project governance" && validScope && (surveyManage || (!poem && scope !== "personal")) && <Suspense fallback={<p>Loading governance…</p>}><ProjectGovernance key={scope} manage={surveyManage} organization={poem?null:scope}/></Suspense>}
          {page === "Canonical registry" && validScope && surveyManage && (
            <Suspense fallback={<p>Loading canonical registry…</p>}><CanonicalWorkbench /></Suspense>
          )}
          {page === "Beneficiary cases" && validScope && areaFocalPerson && (
            <Suspense fallback={<p role="status">Loading delegated project cases…</p>}>
              <DelegatedCasesWorkspace key={`delegated-cases-${projectScopeId}`} view="cases" projectId={projectScopeId} initialCaseId={browserRoute.entityKind==="case"?browserRoute.entityId:null} onSelectedCaseChange={(caseId)=>syncRoute({scope,page:"Beneficiary cases",entityKind:caseId?"case":null,entityId:caseId})}/>
            </Suspense>
          )}
          {page === "Beneficiary cases" && validScope && manageCases && (
            <Suspense fallback={<p role="status">Loading beneficiary cases…</p>}><BeneficiaryCasesWorkspace key={`cases-${scope}-${projectScopeId||"all"}`} organization={poem||projectScope?null:scope} projectId={projectScopeId} initialCaseId={browserRoute.entityKind==="case"?browserRoute.entityId:null} onSelectedCaseChange={(caseId)=>syncRoute({scope,page:"Beneficiary cases",entityKind:caseId?"case":null,entityId:caseId})}/></Suspense>
          )}
          {page === "Assistance ledger" && validScope && manageAssistance && (
            <Suspense fallback={<p role="status">Loading assistance ledger…</p>}><AssistanceLedgerWorkspace key={`assistance-ledger-${scope}-${projectScopeId||"all"}`} organization={poem||projectScope?null:scope} projectId={projectScopeId}/></Suspense>
          )}
          {page === "Data sharing" && validScope && (surveyManage || (!poem && scope !== "personal")) && (
            <DataSharingWorkspace
              key={scope}
              organization={poem || scope === "personal" ? null : scope}
              manage={surveyManage}
              orgs={orgs as any}
            />
          )}
          {page === "Task Center" && validScope && (
            <TaskCenter
              key={`tasks-${scope}`}
              mode={projectScope ? "project" : organizationWorkspace ? "organization" : poem ? "staff" : "personal"}
              organizationId={organizationWorkspace ? scope : null}
              projectId={projectScopeId}
              canCreate={Boolean(organizationWorkspace || (projectScope && canManageProjectAssignments) || managePlatformOperations)}
              allowedPages={authorizedPages}
              currentUserId={session.user.id}
              readOnlyUnlessOwn={Boolean(poem && account.platform_role === "auditor")}
              onNavigate={change}
              initialTaskId={browserRoute.entityKind === "task" ? browserRoute.entityId : null}
            />
          )}
          {page === "Notifications" && (
            <Notifications
              rows={notifications}
              refresh={refreshNotifications}
              onOpenTarget={openNotificationTarget}
              currentScope={scope}
              mode={projectScope ? "project" : organizationWorkspace ? "organization" : poem ? "staff" : "personal"}
              organizationId={organizationWorkspace ? scope : null}
              projectId={projectScopeId}
              canBroadcast={Boolean(managePlatformOperations || organizationWorkspace || (projectScope && canManageProjectAssignments))}
            />
          )}
          {page === "Activity" && (
            <section className="panel">
              <div className="panel-title">
                <h2>Audit history</h2>
                <span>Latest 100 authorized events</span>
              </div>
              <EventList events={events} accounts={accounts} />
            </section>
          )}
          </></Suspense>}
          <footer>
            <span>FieldLance · Field work marketplace</span>
            <span>FieldLance {APP_VERSION} · Field workforce & operations platform</span>
          </footer>
        </div>
        {mobileNavigation.length > 0 && <nav className={`workspace-mobile-nav${personalWorkspace ? " field-worker-bottom-nav" : ""}`} aria-label={`${currentWorkspaceLabel} primary navigation`}>
          {mobileNavigation.map((item) => {
            const active = item.activePages.includes(page);
            const Icon = mobileNavigationIcon(item.target);
            return <button key={item.target} type="button" className={active ? "active" : ""} aria-current={active ? "page" : undefined} onClick={() => change(item.target)}>
              <Icon size={20}/><span>{item.label}</span>
            </button>;
          })}
        </nav>}
      </main>
    </div>
  );
}
