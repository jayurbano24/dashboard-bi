'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { APP_AREAS } from '@/lib/auth-areas';
import { displayLoginIdentifier, isInternalAuthEmail } from '@/lib/internal-auth-email';

type RoleRow = {
  user_id: string;
  email: string;
  role: string | null;
  status: 'active' | 'invited';
  created_at: string;
  first_name: string | null;
  last_name: string | null;
};

const ROLE_LABELS: Record<string, { label: string; color: string }> = {
  admin:      { label: 'Administrador', color: 'bg-purple-100 text-purple-800 border-purple-300' },
  supervisor: { label: 'Supervisor',    color: 'bg-blue-100 text-blue-800 border-blue-300' },
  despacho:   { label: 'Despacho',      color: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  viewer:     { label: 'Solo lectura',  color: 'bg-slate-100 text-slate-700 border-slate-300' },
};

const ALL_ROLES = ['admin', 'supervisor', 'despacho', 'viewer'] as const;
const ALL_AREAS = APP_AREAS;

const CREATE_ROLE_OPTIONS: {
  id: (typeof ALL_ROLES)[number];
  title: string;
  desc: string;
  accent: string;
}[] = [
  { id: 'admin', title: 'Administrador', desc: 'Acceso total al sistema', accent: 'border-pink-500/60 hover:border-pink-400 text-pink-500' },
  { id: 'supervisor', title: 'Supervisor', desc: 'Supervisión y áreas operativas', accent: 'border-violet-500/60 hover:border-violet-400 text-violet-500' },
  { id: 'despacho', title: 'Despacho', desc: 'Recepción, despacho y envíos', accent: 'border-cyan-500/60 hover:border-cyan-400 text-cyan-500' },
  { id: 'viewer', title: 'Solo lectura', desc: 'Consulta del dashboard', accent: 'border-amber-500/60 hover:border-amber-400 text-amber-500' },
];

function splitFullName(full: string) {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

type AccessRow = {
  id: string;
  role: string;
  area: string;
  created_at: string;
};

type TabId = 'users' | 'onboard' | 'areas';
type PanelMode = 'name' | 'password' | 'role';

const PAGE_SIZE = 8;

function displayName(row: RoleRow) {
  const name = `${row.first_name ?? ''} ${row.last_name ?? ''}`.trim();
  return name || 'Sin nombre';
}

function initials(row: RoleRow) {
  const name = displayName(row);
  if (name === 'Sin nombre') return '?';
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export default function AdminUsersClient({
  currentUserId,
  initialUsers,
}: {
  currentUserId: string;
  initialUsers: RoleRow[];
}) {
  const router = useRouter();
  const supabase = createClient();

  const [roles, setRoles] = useState<RoleRow[]>(initialUsers);
  const [tab, setTab] = useState<TabId>('users');
  const [userQuery, setUserQuery] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [onboardMode, setOnboardMode] = useState<'invite' | 'create'>('create');
  const [areasFocusRole, setAreasFocusRole] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<string>('viewer');
  const [createEmail, setCreateEmail] = useState('');
  const [createRole, setCreateRole] = useState<string>('viewer');
  const [createFirstName, setCreateFirstName] = useState('');
  const [createLastName, setCreateLastName] = useState('');

  const [loading, setLoading] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [access, setAccess] = useState<AccessRow[]>([]);
  const [savingRole, setSavingRole] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState<string | null>(null);
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [expandedMode, setExpandedMode] = useState<PanelMode | null>(null);
  const [roleDraft, setRoleDraft] = useState<string>('viewer');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [modalFullName, setModalFullName] = useState('');
  const [modalEmail, setModalEmail] = useState('');
  const [modalUsername, setModalUsername] = useState('');
  const [modalPassword, setModalPassword] = useState('');
  const [modalSinCorreo, setModalSinCorreo] = useState(false);
  const [showModalPassword, setShowModalPassword] = useState(false);
  const [modalRole, setModalRole] = useState<string>('viewer');

  const accessByRole = useMemo(() => {
    return ALL_ROLES.reduce<Record<string, string[]>>((acc, role) => {
      acc[role] = access.filter((row) => row.role === role).map((row) => row.area);
      return acc;
    }, {});
  }, [access]);

  const filteredRoles = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    const sorted = [...roles].sort((a, b) => displayName(a).localeCompare(displayName(b), 'es'));
    if (!q) return sorted;
    return sorted.filter((row) => {
      const hay = `${displayName(row)} ${row.email} ${row.role ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [roles, userQuery]);

  const pageCount = Math.max(1, Math.ceil(filteredRoles.length / PAGE_SIZE));

  const paginatedRoles = useMemo(() => {
    const safePage = Math.min(userPage, pageCount);
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRoles.slice(start, start + PAGE_SIZE);
  }, [filteredRoles, userPage, pageCount]);

  useEffect(() => {
    setUserPage(1);
  }, [userQuery]);

  useEffect(() => {
    if (userPage > pageCount) setUserPage(pageCount);
  }, [userPage, pageCount]);

  useEffect(() => {
    let cancelled = false;
    const loadAccess = async () => {
      const res = await fetch('/api/admin/areas', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      if (cancelled) return;
      setAccess(Array.isArray(json.access) ? json.access : []);
    };

    loadAccess();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (tab !== 'areas' || !areasFocusRole) return;
    const el = document.getElementById(`role-areas-${areasFocusRole}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [tab, areasFocusRole]);

  function openPanel(userId: string, mode: PanelMode) {
    const row = roles.find((r) => r.user_id === userId);
    setExpandedUserId(userId);
    setExpandedMode(mode);
    if (mode === 'password') setPasswordDraft('');
    if (mode === 'role') setRoleDraft(row?.role || 'viewer');
  }

  function closePanel() {
    setExpandedUserId(null);
    setExpandedMode(null);
    setPasswordDraft('');
  }

  async function handleRoleChange(userId: string, newRole: string) {
    setLoading(userId);
    const res = await fetch('/api/admin/users/role', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, role: newRole }),
    });
    const json = await res.json();
    if (res.ok) {
      setRoles((prev) => prev.map((r) => r.user_id === userId ? { ...r, role: newRole } : r));
      setMessage({ type: 'ok', text: 'Rol actualizado.' });
    } else {
      setMessage({ type: 'err', text: json.error ?? 'Error al actualizar rol.' });
    }
    setLoading(null);
    setTimeout(() => setMessage(null), 3000);
  }

  async function saveRoleFromPanel(userId: string) {
    if (!roleDraft) {
      await handleRemoveUser(userId);
      return;
    }
    await handleRoleChange(userId, roleDraft);
    closePanel();
  }

  async function handleResendInvite(userId: string, email: string) {
    if (!confirm(`¿Reenviar correo de activación a ${email}?`)) return;
    setLoading(`resend-${userId}`);
    const res = await fetch('/api/admin/users/resend-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId }),
    });
    const json = await res.json();
    if (res.ok) {
      setMessage({ type: 'ok', text: `Correo reenviado a ${email}.` });
    } else {
      setMessage({ type: 'err', text: json.error ?? 'No se pudo reenviar.' });
    }
    setLoading(null);
    setTimeout(() => setMessage(null), 4000);
  }

  function goToRoleAreas(role: string) {
    setAreasFocusRole(role);
    setTab('areas');
    closePanel();
  }

  async function handleRemoveUser(userId: string) {
    if (userId === currentUserId) {
      setMessage({ type: 'err', text: 'No puedes quitarte el acceso a ti mismo.' });
      return;
    }
    if (!confirm('¿Eliminar acceso de este usuario?')) return;
    setLoading('del-' + userId);
    const res = await fetch('/api/admin/users/role', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId }),
    });
    if (res.ok) {
      setRoles((prev) => prev.map((r) => r.user_id === userId ? { ...r, role: '' } : r));
      setMessage({ type: 'ok', text: 'Acceso removido.' });
      if (expandedUserId === userId) closePanel();
    } else {
      setMessage({ type: 'err', text: 'Error al eliminar usuario.' });
    }
    setLoading(null);
    setTimeout(() => setMessage(null), 3000);
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setLoading('invite');
    const res = await fetch('/api/admin/users/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
    });
    const json = await res.json();
    if (res.ok) {
      setMessage({ type: 'ok', text: `Invitación enviada a ${inviteEmail}.` });
      setInviteEmail('');
      setTab('users');
      router.refresh();
    } else {
      setMessage({ type: 'err', text: json.error ?? 'Error al invitar usuario.' });
    }
    setLoading(null);
    setTimeout(() => setMessage(null), 4000);
  }

  function openCreateModal() {
    setModalFullName('');
    setModalEmail('');
    setModalUsername('');
    setModalPassword('');
    setModalSinCorreo(false);
    setShowModalPassword(false);
    setModalRole('viewer');
    setCreateModalOpen(true);
  }

  function generarPasswordModal() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
    let out = '';
    for (let i = 0; i < 12; i++) out += chars[Math.floor(Math.random() * chars.length)];
    setModalPassword(out);
    setShowModalPassword(true);
  }

  async function submitCreateUser(payload: {
    email?: string;
    username?: string;
    password?: string;
    sin_correo?: boolean;
    role: string;
    first_name: string;
    last_name: string;
  }): Promise<boolean> {
    setLoading('create');

    const res = await fetch('/api/admin/users/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const json = await res.json();
    if (res.ok) {
      const jsonExtras = json as { login_username?: string };
      setMessage({
        type: 'ok',
        text: payload.sin_correo
          ? `Usuario «${jsonExtras.login_username ?? payload.username}» creado. Puede ingresar en /login con ese usuario y la contraseña asignada.`
          : `Correo de activación enviado a ${payload.email}.`,
      });
      const createdUser = json?.user as RoleRow | undefined;
      if (createdUser?.user_id) {
        setRoles((prev) => {
          const exists = prev.some((row) => row.user_id === createdUser.user_id);
          if (exists) {
            return prev.map((row) => (row.user_id === createdUser.user_id ? { ...row, ...createdUser } : row));
          }
          return [createdUser, ...prev];
        });
      } else {
        router.refresh();
      }
      setCreateModalOpen(false);
      setTab('users');
    } else {
      setMessage({ type: 'err', text: json.error ?? 'No se pudo crear el usuario.' });
    }

    setLoading(null);
    setTimeout(() => setMessage(null), 4000);
    return res.ok;
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    const ok = await submitCreateUser({
      email: createEmail.trim(),
      role: createRole,
      first_name: createFirstName.trim(),
      last_name: createLastName.trim(),
    });
    if (ok) {
      setCreateEmail('');
      setCreateRole('viewer');
      setCreateFirstName('');
      setCreateLastName('');
    }
  }

  async function handleCreateFromModal(e: React.FormEvent) {
    e.preventDefault();
    const names = splitFullName(modalFullName);
    if (!names) {
      setMessage({ type: 'err', text: 'Indique nombre y apellido (mínimo dos palabras).' });
      setTimeout(() => setMessage(null), 3000);
      return;
    }
    if (modalSinCorreo) {
      await submitCreateUser({
        sin_correo: true,
        username: modalUsername.trim(),
        password: modalPassword,
        role: modalRole,
        first_name: names.firstName,
        last_name: names.lastName,
      });
      return;
    }
    await submitCreateUser({
      email: modalEmail.trim(),
      role: modalRole,
      first_name: names.firstName,
      last_name: names.lastName,
    });
  }

  async function handleSetPassword(userId: string) {
    const trimmed = passwordDraft.trim();
    if (trimmed.length < 8) {
      setMessage({ type: 'err', text: 'Mínimo 8 caracteres.' });
      setTimeout(() => setMessage(null), 3000);
      return;
    }

    setLoading(`pwd-${userId}`);
    const res = await fetch('/api/admin/users/password', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, new_password: trimmed }),
    });

    const json = await res.json();
    if (res.ok) {
      setMessage({ type: 'ok', text: 'Contraseña actualizada.' });
      closePanel();
    } else {
      setMessage({ type: 'err', text: json.error ?? 'No se pudo actualizar la contraseña.' });
    }

    setLoading(null);
    setTimeout(() => setMessage(null), 3500);
  }

  function updateProfileField(userId: string, field: 'first_name' | 'last_name', value: string) {
    setRoles((prev) => prev.map((row) => row.user_id === userId ? { ...row, [field]: value } : row));
  }

  async function saveProfileName(userId: string) {
    const target = roles.find((row) => row.user_id === userId);
    if (!target) return;

    const firstName = (target.first_name ?? '').trim();
    const lastName = (target.last_name ?? '').trim();

    if (!firstName || !lastName) {
      setMessage({ type: 'err', text: 'Nombre y apellido obligatorios.' });
      setTimeout(() => setMessage(null), 3000);
      return;
    }

    setSavingProfile(userId);
    const res = await fetch('/api/admin/users/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, first_name: firstName, last_name: lastName }),
    });

    const json = await res.json();
    if (res.ok) {
      setMessage({ type: 'ok', text: 'Nombre guardado.' });
      closePanel();
    } else {
      setMessage({ type: 'err', text: json.error ?? 'No se pudo guardar.' });
    }

    setSavingProfile(null);
    setTimeout(() => setMessage(null), 3000);
  }

  function toggleArea(role: string, area: string) {
    if (role === 'admin') return;

    const current = accessByRole[role] ?? [];
    const next = current.includes(area)
      ? current.filter((item) => item !== area)
      : [...current, area];

    setAccess((prev) => {
      const preserved = prev.filter((row) => row.role !== role);
      return [
        ...preserved,
        ...next.map((item) => ({
          id: `${role}:${item}`,
          role,
          area: item,
          created_at: new Date().toISOString(),
        })),
      ];
    });
  }

  async function saveRoleAreas(role: string) {
    if (role === 'admin') {
      setMessage({ type: 'ok', text: 'Admin tiene acceso total.' });
      return;
    }

    setSavingRole(role);
    const res = await fetch('/api/admin/areas', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, areas: accessByRole[role] ?? [] }),
    });

    const json = await res.json();
    if (res.ok) {
      setAccess((prev) => {
        const preserved = prev.filter((row) => row.role !== role);
        const areas = Array.isArray(json.areas) ? json.areas : [];
        return [
          ...preserved,
          ...areas.map((area: string) => ({
            id: `${role}:${area}`,
            role,
            area,
            created_at: new Date().toISOString(),
          })),
        ];
      });
      setMessage({ type: 'ok', text: `Áreas de ${ROLE_LABELS[role]?.label ?? role} guardadas.` });
    } else {
      setMessage({ type: 'err', text: json.error ?? 'Error al guardar áreas.' });
    }
    setSavingRole(null);
    setTimeout(() => setMessage(null), 3000);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace('/login');
  }

  const inputClass =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500';
  const selectClass =
    'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50';

  const tabs: { id: TabId; label: string }[] = [
    { id: 'users', label: `Usuarios (${roles.length})` },
    { id: 'onboard', label: 'Alta de usuario' },
    { id: 'areas', label: 'Áreas por rol' },
  ];

  const mobileActionBtn =
    'inline-flex items-center justify-center p-2.5 min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50';

  function renderUserPanelContent(row: RoleRow) {
    if (expandedMode === 'role') {
      return (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-500">Rol:</span>
            <select
              value={roleDraft}
              onChange={(e) => setRoleDraft(e.target.value)}
              className={`${selectClass} min-w-[9rem] w-full sm:w-auto`}
            >
              <option value="">Sin rol (quitar acceso)</option>
              <option value="admin">Administrador</option>
              <option value="supervisor">Supervisor</option>
              <option value="despacho">Despacho</option>
              <option value="viewer">Solo lectura</option>
            </select>
            <button
              type="button"
              onClick={() => saveRoleFromPanel(row.user_id)}
              disabled={loading === row.user_id}
              className="rounded-lg bg-indigo-600 px-3 py-2 min-h-[42px] text-xs font-semibold hover:bg-indigo-500 disabled:opacity-50"
            >
              {loading === row.user_id ? 'Guardando…' : 'Guardar rol'}
            </button>
            <button type="button" onClick={closePanel} className="text-xs text-gray-500 hover:text-gray-700 py-2">
              Cancelar
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_ROLES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setRoleDraft(r);
                  void handleRoleChange(row.user_id, r);
                  closePanel();
                }}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${ROLE_LABELS[r].color} ${
                  row.role === r ? 'ring-1 ring-slate-400/40' : 'opacity-80 hover:opacity-100'
                }`}
              >
                {ROLE_LABELS[r].label}
              </button>
            ))}
          </div>
          {roleDraft && roleDraft !== 'admin' && (
            <button
              type="button"
              onClick={() => goToRoleAreas(roleDraft)}
              className="text-[11px] text-blue-600 hover:text-blue-800"
            >
              → Configurar áreas del rol «{ROLE_LABELS[roleDraft]?.label ?? roleDraft}»
            </button>
          )}
        </div>
      );
    }
    if (expandedMode === 'name') {
      return (
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={row.first_name ?? ''}
            onChange={(e) => updateProfileField(row.user_id, 'first_name', e.target.value)}
            placeholder="Nombre"
            className={`${inputClass} w-full sm:w-36 text-xs`}
          />
          <input
            type="text"
            value={row.last_name ?? ''}
            onChange={(e) => updateProfileField(row.user_id, 'last_name', e.target.value)}
            placeholder="Apellido"
            className={`${inputClass} w-full sm:w-36 text-xs`}
          />
          <button
            type="button"
            onClick={() => saveProfileName(row.user_id)}
            disabled={savingProfile === row.user_id}
            className="rounded-lg bg-blue-600 px-3 py-2 min-h-[42px] text-xs font-semibold hover:bg-blue-500 disabled:opacity-50"
          >
            {savingProfile === row.user_id ? 'Guardando…' : 'Guardar'}
          </button>
          <button type="button" onClick={closePanel} className="text-xs text-gray-500 hover:text-gray-700 py-2">
            Cancelar
          </button>
        </div>
      );
    }
    return (
      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
        <input
          type="password"
          value={passwordDraft}
          onChange={(e) => setPasswordDraft(e.target.value)}
          placeholder="Nueva contraseña (mín. 8)"
          className={`${inputClass} w-full sm:w-52 text-xs`}
        />
        <button
          type="button"
          onClick={() => handleSetPassword(row.user_id)}
          disabled={loading === `pwd-${row.user_id}`}
          className="rounded-lg bg-amber-600/90 px-3 py-2 min-h-[42px] text-xs font-semibold hover:bg-amber-500 disabled:opacity-50"
        >
          {loading === `pwd-${row.user_id}` ? 'Guardando…' : 'Guardar contraseña'}
        </button>
        <button type="button" onClick={closePanel} className="text-xs text-gray-500 hover:text-gray-700 py-2">
          Cancelar
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <div className="border-b border-slate-200 bg-white shadow-sm">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 text-sm">
            <a href="/" className="text-slate-600 hover:text-blue-600 shrink-0">← Dashboard</a>
            <span className="text-slate-300">/</span>
            <span className="font-semibold truncate text-slate-900">Usuarios y roles</span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="text-slate-600 hover:text-red-600 text-sm shrink-0"
          >
            Cerrar sesión
          </button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-5 pb-8">
        <h1 className="text-xl font-bold text-slate-900 mb-1">Usuarios y Roles</h1>
        <p className="text-slate-600 text-sm mb-4">Accesos, roles y áreas visibles en el dashboard.</p>

        {message && (
          <div
            className={`mb-4 px-3 py-2 rounded-lg border text-sm ${
              message.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {message.text}
          </div>
        )}

        <div className="flex gap-1 p-1 rounded-xl bg-white border border-slate-200 mb-4 w-full sm:w-auto sm:inline-flex shadow-sm">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === t.id ? 'bg-slate-900 text-white shadow' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'users' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between bg-slate-50">
              <input
                type="search"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Buscar por nombre, correo o rol…"
                className={`${inputClass} sm:max-w-xs text-xs py-2`}
              />
              <button
                type="button"
                onClick={openCreateModal}
                className="w-full sm:w-auto text-xs font-semibold text-emerald-700 hover:text-emerald-900 bg-emerald-50 border border-emerald-200 px-3 py-2.5 min-h-[42px] rounded-lg"
              >
                + Nuevo usuario
              </button>
            </div>

            {filteredRoles.length === 0 ? (
              <div className="px-4 py-10 text-center text-gray-500 text-sm">
                {roles.length === 0 ? 'No hay usuarios.' : 'Sin resultados para la búsqueda.'}
              </div>
            ) : (
              <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm min-w-[640px]">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 bg-slate-50">
                      <th className="px-4 py-2 font-medium">Usuario</th>
                      <th className="px-3 py-2 font-medium w-[8.5rem]">Rol</th>
                      <th className="px-3 py-2 font-medium min-w-[11rem] text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {paginatedRoles.map((row) => {
                      const isMe = row.user_id === currentUserId;
                      const expanded = expandedUserId === row.user_id && expandedMode;
                      const roleStyle = row.role ? ROLE_LABELS[row.role]?.color : 'border-slate-300 text-slate-600 bg-slate-50';

                      return (
                        <Fragment key={row.user_id}>
                          <tr className="hover:bg-slate-50">
                            <td className="px-4 py-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[11px] font-bold text-slate-700 border border-slate-200">
                                  {initials(row)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-medium text-slate-900 truncate max-w-[14rem] sm:max-w-none">
                                      {displayName(row)}
                                    </span>
                                    <span
                                      className={`text-[10px] px-1.5 py-0 rounded border ${
                                        row.status === 'active'
                                          ? 'text-emerald-400 border-emerald-500/30'
                                          : 'text-amber-400 border-amber-500/30'
                                      }`}
                                    >
                                      {row.status === 'active' ? 'Activo' : 'Invitado'}
                                    </span>
                                    {isMe && (
                                      <span className="text-[10px] text-blue-400 border border-blue-500/30 px-1.5 rounded">
                                        Tú
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-gray-500 truncate">
                                    {isInternalAuthEmail(row.email)
                                      ? `Usuario: ${displayLoginIdentifier(row.email)}`
                                      : row.email}
                                    {' · '}
                                    {new Date(row.created_at).toLocaleDateString('es-ES', {
                                      day: '2-digit',
                                      month: 'short',
                                      year: 'numeric',
                                    })}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2 align-middle">
                              <button
                                type="button"
                                title="Asignar o cambiar rol"
                                onClick={() =>
                                  expandedUserId === row.user_id && expandedMode === 'role'
                                    ? closePanel()
                                    : openPanel(row.user_id, 'role')
                                }
                                className={`inline-flex max-w-[8.5rem] w-full items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium ${roleStyle} hover:brightness-110`}
                              >
                                <span className="truncate">
                                  {row.role ? ROLE_LABELS[row.role]?.label ?? row.role : 'Sin rol'}
                                </span>
                                <svg className="w-3 h-3 shrink-0 opacity-70" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                </svg>
                              </button>
                            </td>
                            <td className="px-3 py-2 align-middle">
                              <div className="flex items-center justify-end gap-0.5 flex-wrap">
                                <button
                                  type="button"
                                  title="Asignar rol"
                                  onClick={() =>
                                    expandedUserId === row.user_id && expandedMode === 'role'
                                      ? closePanel()
                                      : openPanel(row.user_id, 'role')
                                  }
                                  className="p-1.5 rounded-lg text-indigo-400 hover:text-indigo-200 hover:bg-slate-100"
                                >
                                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                                  </svg>
                                </button>
                                {(row.status === 'invited' || !row.role) && (
                                  <button
                                    type="button"
                                    title="Reenviar enlace para crear contraseña"
                                    onClick={() => handleResendInvite(row.user_id, row.email)}
                                    disabled={loading === `resend-${row.user_id}`}
                                    className="p-1.5 rounded-lg text-sky-400 hover:text-sky-200 hover:bg-slate-100 disabled:opacity-50"
                                  >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                                    </svg>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Editar nombre"
                                  onClick={() =>
                                    expandedUserId === row.user_id && expandedMode === 'name'
                                      ? closePanel()
                                      : openPanel(row.user_id, 'name')
                                  }
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-slate-100"
                                >
                                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  title="Cambiar contraseña"
                                  onClick={() =>
                                    expandedUserId === row.user_id && expandedMode === 'password'
                                      ? closePanel()
                                      : openPanel(row.user_id, 'password')
                                  }
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-amber-300 hover:bg-slate-100"
                                >
                                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                                  </svg>
                                </button>
                                {!isMe && (
                                  <button
                                    type="button"
                                    title="Quitar acceso"
                                    onClick={() => handleRemoveUser(row.user_id)}
                                    disabled={loading === 'del-' + row.user_id}
                                    className="p-1.5 rounded-lg text-gray-500 hover:text-red-400 hover:bg-slate-100 disabled:opacity-50"
                                  >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {expanded && (
                            <tr className="bg-slate-50">
                              <td colSpan={3} className="px-4 py-2">
                                {renderUserPanelContent(row)}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-slate-200">
                {paginatedRoles.map((row) => {
                  const isMe = row.user_id === currentUserId;
                  const expanded = expandedUserId === row.user_id && expandedMode;
                  const roleStyle = row.role ? ROLE_LABELS[row.role]?.color : 'border-slate-300 text-slate-600 bg-slate-50';

                  return (
                    <div key={row.user_id} className="p-3 space-y-3 bg-white">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-700 border border-slate-200">
                          {initials(row)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-slate-900 break-words">{displayName(row)}</span>
                            <span
                              className={`text-[10px] px-1.5 py-0 rounded border ${
                                row.status === 'active'
                                  ? 'text-emerald-600 border-emerald-400/50'
                                  : 'text-amber-600 border-amber-400/50'
                              }`}
                            >
                              {row.status === 'active' ? 'Activo' : 'Invitado'}
                            </span>
                            {isMe && (
                              <span className="text-[10px] text-blue-600 border border-blue-400/40 px-1.5 rounded">Tú</span>
                            )}
                          </div>
                          <p className="text-[11px] text-gray-500 break-all">
                            {isInternalAuthEmail(row.email)
                              ? `Usuario: ${displayLoginIdentifier(row.email)}`
                              : row.email}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          expandedUserId === row.user_id && expandedMode === 'role' ? closePanel() : openPanel(row.user_id, 'role')
                        }
                        className={`w-full inline-flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 min-h-[44px] text-xs font-medium ${roleStyle}`}
                      >
                        <span className="truncate">{row.role ? ROLE_LABELS[row.role]?.label : 'Sin rol — asignar'}</span>
                        <span className="text-slate-400">▼</span>
                      </button>

                      <div className="flex flex-wrap gap-2">
                        {(row.status === 'invited' || !row.role) && (
                          <button
                            type="button"
                            title="Reenviar invitación"
                            onClick={() => handleResendInvite(row.user_id, row.email)}
                            disabled={loading === `resend-${row.user_id}`}
                            className={mobileActionBtn}
                          >
                            ✉
                          </button>
                        )}
                        <button
                          type="button"
                          title="Editar nombre"
                          onClick={() =>
                            expandedUserId === row.user_id && expandedMode === 'name' ? closePanel() : openPanel(row.user_id, 'name')
                          }
                          className={mobileActionBtn}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          title="Cambiar contraseña"
                          onClick={() =>
                            expandedUserId === row.user_id && expandedMode === 'password'
                              ? closePanel()
                              : openPanel(row.user_id, 'password')
                          }
                          className={mobileActionBtn}
                        >
                          🔑
                        </button>
                        {!isMe && (
                          <button
                            type="button"
                            title="Quitar acceso"
                            onClick={() => handleRemoveUser(row.user_id)}
                            disabled={loading === 'del-' + row.user_id}
                            className={`${mobileActionBtn} text-red-600 border-red-200`}
                          >
                            🗑
                          </button>
                        )}
                      </div>

                      {expanded && <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">{renderUserPanelContent(row)}</div>}
                    </div>
                  );
                })}
              </div>

              <div className="px-3 sm:px-4 py-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600 bg-slate-50">
                <span>
                  {(Math.min(userPage, pageCount) - 1) * PAGE_SIZE + 1}–
                  {Math.min(Math.min(userPage, pageCount) * PAGE_SIZE, filteredRoles.length)} de {filteredRoles.length}
                </span>
                <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={userPage <= 1}
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                    className="flex-1 sm:flex-none rounded-lg border border-slate-300 px-3 py-2.5 min-h-[42px] disabled:opacity-40 hover:bg-white bg-white"
                  >
                    Anterior
                  </button>
                  <span className="shrink-0">
                    Pág. {Math.min(userPage, pageCount)} / {pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={userPage >= pageCount}
                    onClick={() => setUserPage((p) => Math.min(pageCount, p + 1))}
                    className="flex-1 sm:flex-none rounded-lg border border-slate-300 px-3 py-2.5 min-h-[42px] disabled:opacity-40 hover:bg-white bg-white"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
              </>
            )}
          </div>
        )}

        {tab === 'onboard' && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 max-w-xl shadow-sm">
            <div className="flex gap-2 mb-4">
              <button
                type="button"
                onClick={() => setOnboardMode('create')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                  onboardMode === 'create' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Crear con nombre
              </button>
              <button
                type="button"
                onClick={() => setOnboardMode('invite')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                  onboardMode === 'invite' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Solo invitar
              </button>
            </div>

            {onboardMode === 'invite' ? (
              <form onSubmit={handleInvite} className="space-y-3">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="correo@empresa.com"
                  className={inputClass}
                />
                <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className={inputClass}>
                  <option value="admin">Administrador</option>
                  <option value="supervisor">Supervisor</option>
                  <option value="despacho">Despacho</option>
                  <option value="viewer">Solo lectura</option>
                </select>
                <button
                  type="submit"
                  disabled={loading === 'invite'}
                  className="w-full py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-lg text-sm font-semibold"
                >
                  {loading === 'invite' ? 'Enviando…' : 'Enviar invitación'}
                </button>
                <p className="text-[11px] text-gray-500">El usuario define su contraseña desde el correo.</p>
              </form>
            ) : (
              <form onSubmit={handleCreateUser} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={createFirstName}
                    onChange={(e) => setCreateFirstName(e.target.value)}
                    placeholder="Nombre"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    required
                    value={createLastName}
                    onChange={(e) => setCreateLastName(e.target.value)}
                    placeholder="Apellido"
                    className={inputClass}
                  />
                </div>
                <input
                  type="email"
                  required
                  value={createEmail}
                  onChange={(e) => setCreateEmail(e.target.value)}
                  placeholder="correo@empresa.com"
                  className={inputClass}
                />
                <select value={createRole} onChange={(e) => setCreateRole(e.target.value)} className={inputClass}>
                  <option value="admin">Administrador</option>
                  <option value="supervisor">Supervisor</option>
                  <option value="despacho">Despacho</option>
                  <option value="viewer">Solo lectura</option>
                </select>
                <button
                  type="submit"
                  disabled={loading === 'create'}
                  className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 rounded-lg text-sm font-semibold"
                >
                  {loading === 'create' ? 'Enviando correo…' : 'Crear y enviar correo'}
                </button>
                <p className="text-[11px] text-gray-500">Sin contraseña temporal; activación por correo.</p>
              </form>
            )}
          </div>
        )}

        {tab === 'areas' && (
          <div className="space-y-4">
            {ALL_ROLES.map((role) => (
              <RoleAreasBlock
                key={role}
                role={role}
                highlighted={areasFocusRole === role}
                accessByRole={accessByRole}
                savingRole={savingRole}
                onToggle={toggleArea}
                onSave={saveRoleAreas}
              />
            ))}
          </div>
        )}
      </div>

      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => setCreateModalOpen(false)}
          role="presentation"
        >
          <Card onClose={() => setCreateModalOpen(false)} />
        </div>
      )}
    </div>
  );

  function Card({ onClose }: { onClose: () => void }) {
    return (
      <div
        className="w-full max-w-lg max-h-[min(92dvh,720px)] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-slate-700 bg-slate-900 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="create-user-title"
      >
        <CreateUserModalHeader onClose={onClose} />
        <form onSubmit={handleCreateFromModal} className="space-y-5 p-4 sm:p-6 pt-2">
          <div className="flex rounded-xl border border-slate-700 p-1 bg-slate-950">
            <button
              type="button"
              onClick={() => setModalSinCorreo(false)}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${!modalSinCorreo ? 'bg-slate-800 text-white' : 'text-slate-400'}`}
            >
              Con correo
            </button>
            <button
              type="button"
              onClick={() => setModalSinCorreo(true)}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${modalSinCorreo ? 'bg-emerald-800 text-white' : 'text-slate-400'}`}
            >
              Sin correo
            </button>
          </div>
          <label className="block">
            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Nombre completo <span className="text-red-400">*</span>
            </span>
            <input
              type="text"
              required
              value={modalFullName}
              onChange={(e) => setModalFullName(e.target.value)}
              placeholder="Ej. Santiago Pérez López"
              className="mt-1.5 w-full rounded-xl border border-slate-600 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </label>
          {modalSinCorreo ? (
            <>
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Usuario de acceso <span className="text-red-400">*</span>
                </span>
                <input
                  type="text"
                  required
                  value={modalUsername}
                  onChange={(e) => setModalUsername(e.target.value.toLowerCase())}
                  placeholder="ej. santiago.perez"
                  autoComplete="off"
                  className="mt-1.5 w-full rounded-xl border border-emerald-500/50 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">Entrará en /login con este usuario (sin @) y la contraseña.</p>
              </label>
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Contraseña temporal <span className="text-red-400">*</span>
                </span>
                <div className="mt-1.5 flex flex-col sm:flex-row gap-2">
                  <input
                    type={showModalPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={modalPassword}
                    onChange={(e) => setModalPassword(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-600 bg-slate-950 px-4 py-2.5 min-h-[42px] text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowModalPassword((v) => !v)}
                      className="flex-1 sm:flex-none rounded-xl border border-slate-600 px-3 py-2.5 min-h-[42px] text-xs text-slate-300"
                    >
                      {showModalPassword ? 'Ocultar' : 'Ver'}
                    </button>
                    <button
                      type="button"
                      onClick={generarPasswordModal}
                      className="flex-1 sm:flex-none rounded-xl border border-emerald-600 bg-emerald-900/40 px-3 py-2.5 min-h-[42px] text-xs font-bold text-emerald-300"
                    >
                      Generar
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-[10px] uppercase tracking-wide text-slate-500">
                  El usuario debe cambiar esta contraseña en el primer acceso (recomendado).
                </p>
              </label>
            </>
          ) : (
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Correo electrónico <span className="text-red-400">*</span>
              </span>
              <input
                type="email"
                required
                value={modalEmail}
                onChange={(e) => setModalEmail(e.target.value)}
                placeholder="usuario@empresa.com"
                className="mt-1.5 w-full rounded-xl border border-emerald-500/50 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">Se envía correo para que defina su contraseña.</p>
            </label>
          )}
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-2">
              Rol del usuario <span className="text-red-400">*</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              {CREATE_ROLE_OPTIONS.map((opt) => {
                const selected = modalRole === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setModalRole(opt.id)}
                    className={`rounded-xl border bg-slate-950 p-3 text-left transition-all ${
                      selected ? `${opt.accent} ring-1 ring-emerald-500/40` : 'border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <span className={`block text-xs font-bold uppercase ${selected ? opt.accent.split(' ').pop() : 'text-slate-300'}`}>
                      {opt.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-slate-500">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto text-sm font-semibold text-slate-400 hover:text-white py-2.5 min-h-[42px]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading === 'create'}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 min-h-[44px] text-sm font-bold uppercase tracking-wide text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {loading === 'create' ? 'Enviando…' : 'Crear usuario'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  function CreateUserModalHeader({ onClose }: { onClose: () => void }) {
    return (
      <div className="flex items-start justify-between gap-4 p-6 pb-2">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-lg text-emerald-400">
            👤+
          </span>
          <div>
            <h2 id="create-user-title" className="text-lg font-bold text-white">
              Nuevo usuario
            </h2>
            <p className="text-xs text-slate-400">Crear cuenta de empleado en Dashboard BI</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-500 hover:text-white text-xl leading-none"
          aria-label="Cerrar"
        >
          ×
        </button>
      </div>
    );
  }
}

function RoleAreasBlock({
  role,
  highlighted,
  accessByRole,
  savingRole,
  onToggle,
  onSave,
}: {
  role: (typeof ALL_ROLES)[number];
  highlighted?: boolean;
  accessByRole: Record<string, string[]>;
  savingRole: string | null;
  onToggle: (role: string, area: string) => void;
  onSave: (role: string) => void;
}) {
  const meta = ROLE_LABELS[role];
  return (
    <div
      id={`role-areas-${role}`}
      className={`bg-white border rounded-xl p-3 sm:p-4 shadow-sm ${highlighted ? 'border-blue-500 ring-1 ring-blue-200' : 'border-slate-200'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{meta.label}</h3>
          <p className="text-[11px] text-slate-500">
            {role === 'admin' ? 'Acceso total.' : 'Marca las áreas visibles para este rol.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSave(role)}
          disabled={savingRole === role || role === 'admin'}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold hover:bg-blue-500 disabled:opacity-50"
        >
          {role === 'admin' ? 'Total' : savingRole === role ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
        {ALL_AREAS.map((area) => {
          const active = role === 'admin' || (accessByRole[role] ?? []).includes(area);
          return (
            <label
              key={area}
              className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 cursor-pointer text-xs ${
                active ? 'border-blue-400 bg-blue-50 text-blue-900' : 'border-slate-200 text-slate-600 hover:border-slate-300'
              }`}
            >
              <input
                type="checkbox"
                checked={active}
                disabled={role === 'admin'}
                onChange={() => onToggle(role, area)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span className="truncate">{area}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}