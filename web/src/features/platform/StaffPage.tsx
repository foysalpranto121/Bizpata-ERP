import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, Pencil, Plus, Power, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { LIST, platformApi } from '@/api/endpoints'
import type { Assignment, Role, StaffMember, Team } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { CheckboxField, FormGrid, SelectField, TextAreaField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { ReasonDialog } from '@/components/ReasonDialog'
import { StatusBadge } from '@/components/StatusBadge'
import { Tabs } from '@/components/Tabs'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList, useTabParam } from '../common/hooks'
import { useAreas, useStaffOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Note, Stack, Sub } from '../common/ui'

const TABS = ['staff', 'roles', 'teams'] as const

/** Logins, role and team assignments that start and end, roles and teams (FR-PLT-01, 02, 03). */
export function StaffPage() {
  const { t } = useI18n()
  const [tab, setTab] = useTabParam(TABS, 'staff')
  return (
    <section className="card p-4">
      <Tabs label={t('nav.settings.staff')} value={tab} onChange={setTab} tabs={[{ id: 'staff', label: t('staff.people') }, { id: 'roles', label: t('staff.roles') }, { id: 'teams', label: t('staff.teams') }]}>
        {tab === 'staff' && <PeopleTab />}
        {tab === 'roles' && <RolesTab />}
        {tab === 'teams' && <TeamsTab />}
      </Tabs>
    </section>
  )
}

const useRoles = () => useQuery({ queryKey: ['roles'], queryFn: platformApi.roles, staleTime: 60_000 })
const useTeams = () => useQuery({ queryKey: ['teams'], queryFn: platformApi.teams, staleTime: 60_000 })

function PeopleTab() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList('staff', platformApi.staff)
  const roles = useRoles()
  const teams = useTeams()
  const [open, setOpen] = useOpenParam()
  const [adding, setAdding] = useState(false)
  const current = (s: StaffMember, kind: Assignment['kind']) => s.assignments.filter((a) => a.current && a.kind === kind).map((a) => a.ref.name).join(', ') || '—'
  const columns: Column<StaffMember>[] = [
    { key: 'name', header: t('f.name'), cell: (s) => (<><span className="font-semibold">{s.name}</span><Sub>{s.post}</Sub></>) },
    { key: 'login', header: t('f.login'), cell: (s) => <Code>{s.login}</Code> },
    { key: 'phone', header: t('f.phone'), cell: (s) => <span className="tabular">{fmt.digits(s.phone)}</span>, nowrap: true },
    { key: 'roles', header: t('f.role'), cell: (s) => current(s, 'role') },
    { key: 'teams', header: t('f.team'), cell: (s) => current(s, 'team') },
    { key: 'perms', header: t('f.permissions'), align: 'right', cell: (s) => (s.permissions.includes('*') ? t('staff.all') : fmt.number(s.permissions.length)) },
    { key: 'active', header: t('f.status'), cell: (s) => <StatusBadge status={s.active ? 'active' : 'off'} /> },
  ]
  return (
    <Stack>
      <Toolbar>
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} />
        <FilterSelect label={t('f.role')} value={params.get('roleId')} onChange={(roleId) => params.set({ roleId })} allLabel="" options={(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))} />
        <FilterSelect label={t('f.team')} value={params.get('teamId')} onChange={(teamId) => params.set({ teamId })} allLabel="" options={(teams.data ?? []).map((r) => ({ value: r.id, label: r.name }))} />
        <FilterSelect label={t('f.status')} value={params.get('active')} onChange={(active) => params.set({ active })} allLabel="" options={[{ value: '1', label: t('status.active') }, { value: '0', label: t('status.off') }]} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.staff} fileName="staff" query={params.query} />
          {can(PERM.manageStaff) && <Button onClick={() => setAdding(true)}><UserPlus aria-hidden className="size-4" />{t('staff.add')}</Button>}
        </div>
      </Toolbar>
      <div>
        <DataTable label={t('staff.people')} columns={columns} rows={query.data?.items} rowKey={(s) => s.id} loading={query.isFetching} error={query.error} onRetry={() => void query.refetch()} onRowClick={(s) => setOpen(s.id)} minWidth={900} />
        <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      </div>
      {open && <PersonDrawer person={query.data?.items.find((s) => s.id === open)} onClose={() => setOpen(null)} />}
      {adding && <PersonForm onClose={() => setAdding(false)} onDone={(s) => setOpen(s.id)} />}
    </Stack>
  )
}

function PersonDrawer({ person, onClose }: { person: StaffMember | undefined; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [assigning, setAssigning] = useState(false)
  const [ending, setEnding] = useState<Assignment | null>(null)
  const [switching, setSwitching] = useState(false)
  const manage = can(PERM.manageStaff)
  if (!person) return <Modal open side onClose={onClose} title={t('common.loading')}><p className="text-sm text-ink-3">{t('common.loading')}</p></Modal>
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['staff'] })
  const assignments = [...person.assignments].sort((a, b) => Number(b.current) - Number(a.current) || b.from.localeCompare(a.from))
  return (
    <Modal open side onClose={onClose} title={person.name} description={`${person.post} · ${person.login}`}>
      <div className="flex flex-col gap-4">
        <DetailList
          items={[
            { label: t('f.login'), value: <Code>{person.login}</Code> },
            { label: t('f.phone'), value: fmt.digits(person.phone) },
            { label: t('staff.riseNova'), value: <Code>{person.riseNovaId}</Code> },
            { label: t('f.status'), value: <StatusBadge status={person.active ? 'active' : 'off'} /> },
          ]}
        />
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('staff.assignments')}</h3>
            {manage && <Button size="sm" variant="outline" onClick={() => setAssigning(true)}><Plus aria-hidden className="size-3.5" />{t('staff.assign')}</Button>}
          </div>
          <ul className="divide-y divide-divider rounded-xl border border-line text-[13px]">
            {assignments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="rounded-full bg-inset px-2 py-0.5 text-[10px] font-semibold text-ink-2 uppercase">{tk(`staff.kind.${a.kind}`)}</span>
                <span className="font-semibold">{a.ref.name}</span>
                {a.area && <span className="text-xs text-ink-2">· {a.area.name}</span>}
                <span className="text-xs text-ink-3">{fmt.date(a.from)} – {a.to ? fmt.date(a.to) : t('staff.now')}</span>
                {a.current ? <StatusBadge status="active" /> : <StatusBadge status="closed" />}
                {manage && a.current && <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setEnding(a)}>{t('staff.end')}</Button>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-ink-3">{t('staff.historyNote')}</p>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('f.permissions')}</h3>
          {person.permissions.includes('*') ? (
            <Note tone="good">{t('staff.ownerAll')}</Note>
          ) : (
            <ul className="flex flex-wrap gap-1">
              {person.permissions.map((p) => <li key={p}><Code>{p}</Code></li>)}
            </ul>
          )}
        </div>
        {manage && (
          <div>
            <Button variant={person.active ? 'danger' : 'primary'} onClick={() => setSwitching(true)}>
              <Power aria-hidden className="size-4" />
              {person.active ? t('staff.switchOff') : t('staff.switchOn')}
            </Button>
          </div>
        )}
      </div>
      {assigning && <AssignForm person={person} onClose={() => setAssigning(false)} />}
      <ReasonDialog
        open={!!ending}
        onClose={() => setEnding(null)}
        title={t('staff.endTitle', { name: ending?.ref.name ?? '' })}
        description={t('staff.endNote')}
        confirmLabel={t('staff.end')}
        variant="danger"
        onConfirm={async (reason) => {
          await platformApi.endAssignment(person.id, ending!.id, reason)
          toast.success(t('common.saved'))
          refresh()
        }}
      />
      <ReasonDialog
        open={switching}
        onClose={() => setSwitching(false)}
        title={person.active ? t('staff.switchOff') : t('staff.switchOn')}
        description={person.active ? t('staff.switchOffNote') : undefined}
        confirmLabel={person.active ? t('staff.switchOff') : t('staff.switchOn')}
        variant={person.active ? 'danger' : 'primary'}
        onConfirm={async (reason) => {
          await platformApi.setActive(person.id, !person.active, reason)
          toast.success(t('common.saved'))
          refresh()
        }}
      />
    </Modal>
  )
}

function PersonForm({ onClose, onDone }: { onClose: () => void; onDone: (s: StaffMember) => void }) {
  const { t } = useI18n()
  const [f, setF] = useState({ name: '', login: '', phone: '', riseNovaId: '', post: '' })
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }))
  return (
    <FormModal onClose={onClose} title={t('staff.add')} description={t('staff.addNote')} submitLabel={t('common.add')} onSubmit={() => platformApi.addStaff(f)} success={t('common.saved')} invalidate={[['staff'], ['staff-options']]} onDone={onDone}>
      {({ errors }) => (
        <FormGrid>
          <TextField label={t('f.name')} value={f.name} onChange={(name) => set({ name })} error={errors.name} required autoFocus />
          <TextField label={t('staff.post')} value={f.post} onChange={(post) => set({ post })} error={errors.post} required />
          <TextField label={t('f.login')} value={f.login} onChange={(login) => set({ login: login.toLowerCase() })} error={errors.login} required autoComplete="off" />
          <TextField label={t('f.phone')} type="tel" inputMode="tel" value={f.phone} onChange={(phone) => set({ phone })} error={errors.phone} required />
          <TextField label={t('staff.riseNova')} value={f.riseNovaId} onChange={(riseNovaId) => set({ riseNovaId })} error={errors.riseNovaId} required hint={t('staff.riseNovaHint')} />
        </FormGrid>
      )}
    </FormModal>
  )
}

function AssignForm({ person, onClose }: { person: StaffMember; onClose: () => void }) {
  const { t, tk } = useI18n()
  const roles = useRoles()
  const teams = useTeams()
  const areas = useAreas()
  const [f, setF] = useState({ kind: 'role' as Assignment['kind'], refId: '', areaId: '', from: todayInDhaka(), to: '' })
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }))
  const refs = (f.kind === 'role' ? roles.data : teams.data) ?? []
  return (
    <FormModal
      onClose={onClose}
      title={t('staff.assign')}
      description={person.name}
      submitLabel={t('staff.assign')}
      onSubmit={() => platformApi.addAssignment(person.id, { kind: f.kind, refId: f.refId, areaId: f.areaId || undefined, from: f.from, to: f.to || undefined })}
      success={t('common.saved')}
      invalidate={[['staff']]}
    >
      {({ errors }) => (
        <FormGrid>
          <SelectField label={t('f.type')} value={f.kind} onChange={(kind) => set({ kind: kind as Assignment['kind'], refId: '' })} options={(['role', 'team'] as const).map((k) => ({ value: k, label: tk(`staff.kind.${k}`) }))} />
          <SelectField label={f.kind === 'role' ? t('f.role') : t('f.team')} value={f.refId} onChange={(refId) => set({ refId })} options={refs.map((r) => ({ value: r.id, label: r.name }))} placeholder={t('common.choose')} error={errors.refId} required />
          <SelectField label={t('staff.areaLimit')} value={f.areaId} onChange={(areaId) => set({ areaId })} options={(areas.data ?? []).filter((a) => a.level === 'division' || a.level === 'district').map((a) => ({ value: a.id, label: `${a.name} · ${tk(`enum.areaLevel.${a.level}`)}` }))} placeholder={t('staff.allAreas')} error={errors.areaId} className="sm:col-span-2" />
          <TextField label={t('common.from')} type="date" value={f.from} onChange={(from) => set({ from })} error={errors.from} required />
          <TextField label={t('common.to')} type="date" value={f.to} onChange={(to) => set({ to })} error={errors.to} hint={t('staff.toHint')} />
        </FormGrid>
      )}
    </FormModal>
  )
}

function RolesTab() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const roles = useRoles()
  const [editing, setEditing] = useState<Role | 'new' | null>(null)
  const columns: Column<Role>[] = [
    { key: 'name', header: t('f.role'), cell: (r) => <span className="font-semibold">{r.name}</span> },
    { key: 'perms', header: t('f.permissions'), cell: (r) => (r.permissions.includes('*') ? t('staff.all') : <span className="text-xs text-ink-2">{r.permissions.slice(0, 6).join(', ')}{r.permissions.length > 6 ? ` +${fmt.digits(r.permissions.length - 6)}` : ''}</span>) },
    { key: 'people', header: t('staff.people'), align: 'right', cell: (r) => fmt.number(r.people) },
    ...(can(PERM.manageStaff) ? [{ key: 'edit', header: '', align: 'right' as const, cell: (r: Role) => !r.permissions.includes('*') && <Button size="sm" variant="ghost" onClick={() => setEditing(r)}><Pencil aria-hidden className="size-3.5" />{t('common.edit')}</Button> }] : []),
  ]
  return (
    <>
      {can(PERM.manageStaff) && <Toolbar className="mb-3 justify-end"><Button onClick={() => setEditing('new')}><KeyRound aria-hidden className="size-4" />{t('staff.addRole')}</Button></Toolbar>}
      <Note className="mb-3">{t('staff.rolesNote')}</Note>
      <DataTable label={t('staff.roles')} columns={columns} rows={roles.data} rowKey={(r) => r.id} loading={roles.isFetching} error={roles.error} minWidth={640} />
      {editing && <RoleForm role={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function RoleForm({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const { t } = useI18n()
  const catalog = useQuery({ queryKey: ['permission-catalog'], queryFn: platformApi.permissionCatalog, staleTime: Infinity })
  const [name, setName] = useState(role?.name ?? '')
  const [perms, setPerms] = useState(new Set(role?.permissions ?? []))
  const [reason, setReason] = useState('')
  const toggle = (p: string) => setPerms((prev) => { const next = new Set(prev); if (next.has(p)) next.delete(p); else next.add(p); return next })
  return (
    <FormModal onClose={onClose} size="lg" title={role ? t('staff.editRole', { name: role.name }) : t('staff.addRole')} submitLabel={t('common.save')} onSubmit={() => platformApi.saveRole({ id: role?.id, name: name.trim(), permissions: [...perms], reason: reason.trim() })} success={t('common.saved')} invalidate={[['roles'], ['staff']]}>
      {({ errors }) => (
        <>
          <TextField label={t('f.name')} value={name} onChange={setName} error={errors.name} required />
          <div className="grid gap-3 sm:grid-cols-2">
            {(catalog.data ?? []).map((m) => (
              <fieldset key={m.module} className="rounded-xl border border-line p-3">
                <legend className="px-1 text-xs font-semibold text-ink-2">{m.module}</legend>
                <div className="flex flex-col gap-1.5">
                  {m.actions.map((a) => {
                    const p = `${m.module}.${a}`
                    return <CheckboxField key={p} label={<Code>{p}</Code>} checked={perms.has(p)} onChange={() => toggle(p)} />
                  })}
                </div>
              </fieldset>
            ))}
          </div>
          <TextAreaField label={t('f.reason')} value={reason} onChange={setReason} error={errors.reason} required rows={2} hint={t('common.reasonHint')} />
        </>
      )}
    </FormModal>
  )
}

function TeamsTab() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const teams = useTeams()
  const [editing, setEditing] = useState<Team | 'new' | null>(null)
  const rows = (teams.data ?? []).map((team) => {
    let depth = 0
    for (let p = team.parentId; p; p = teams.data!.find((x) => x.id === p)?.parentId ?? null) depth++
    return { team, depth }
  })
  // Parents before children, in a readable tree order.
  const ordered: typeof rows = []
  const place = (parentId: string | null) => rows.filter((r) => r.team.parentId === parentId).forEach((r) => { ordered.push(r); place(r.team.id) })
  place(null)
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'name', header: t('f.team'), cell: ({ team, depth }) => <span className="font-semibold" style={{ paddingLeft: depth * 18 }}>{depth > 0 && <span aria-hidden className="text-ink-3">└ </span>}{team.name}</span> },
    { key: 'head', header: t('f.head'), cell: ({ team }) => team.head?.name ?? '—' },
    { key: 'members', header: t('staff.members'), align: 'right', cell: ({ team }) => fmt.number(team.members) },
    ...(can(PERM.manageStaff) ? [{ key: 'edit', header: '', align: 'right' as const, cell: ({ team }: (typeof rows)[number]) => <Button size="sm" variant="ghost" onClick={() => setEditing(team)}><Pencil aria-hidden className="size-3.5" />{t('common.edit')}</Button> }] : []),
  ]
  return (
    <>
      {can(PERM.manageStaff) && <Toolbar className="mb-3 justify-end"><Button onClick={() => setEditing('new')}><Plus aria-hidden className="size-4" />{t('staff.addTeam')}</Button></Toolbar>}
      <Note className="mb-3">{t('staff.teamsNote')}</Note>
      <DataTable label={t('staff.teams')} columns={columns} rows={teams.data && ordered} rowKey={({ team }) => team.id} loading={teams.isFetching} error={teams.error} minWidth={560} />
      {editing && <TeamForm team={editing === 'new' ? null : editing} teams={teams.data ?? []} onClose={() => setEditing(null)} />}
    </>
  )
}

function TeamForm({ team, teams, onClose }: { team: Team | null; teams: Team[]; onClose: () => void }) {
  const { t } = useI18n()
  const staff = useStaffOptions()
  const [f, setF] = useState({ name: team?.name ?? '', parentId: team?.parentId ?? '', headId: team?.head?.id ?? '', reason: '' })
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }))
  return (
    <FormModal onClose={onClose} title={team ? t('staff.editTeam', { name: team.name }) : t('staff.addTeam')} submitLabel={t('common.save')} onSubmit={() => platformApi.saveTeam({ id: team?.id, name: f.name.trim(), parentId: f.parentId || null, headId: f.headId || null, reason: f.reason.trim() })} success={t('common.saved')} invalidate={[['teams']]}>
      {({ errors }) => (
        <>
          <FormGrid>
            <TextField label={t('f.name')} value={f.name} onChange={(name) => set({ name })} error={errors.name} required />
            <SelectField label={t('f.parent')} value={f.parentId} onChange={(parentId) => set({ parentId })} options={teams.filter((x) => x.id !== team?.id).map((x) => ({ value: x.id, label: x.name }))} placeholder={t('staff.topTeam')} />
            <SelectField label={t('f.head')} value={f.headId} onChange={(headId) => set({ headId })} options={staff} placeholder={t('common.none')} className="sm:col-span-2" />
          </FormGrid>
          <TextAreaField label={t('f.reason')} value={f.reason} onChange={(reason) => set({ reason })} error={errors.reason} required rows={2} hint={t('common.reasonHint')} />
        </>
      )}
    </FormModal>
  )
}
