import clsx from 'clsx'
import { ChevronRight, MapPin, Plus, UserCog } from 'lucide-react'
import { useMemo, useState } from 'react'
import { mastersApi } from '@/api/endpoints'
import type { Area, AreaLevel, WarehouseLocation } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { FormGrid, SelectField, TextField } from '@/components/form'
import { StatusBadge } from '@/components/StatusBadge'
import { Tabs } from '@/components/Tabs'
import { SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { FormModal } from '../common/FormModal'
import { useTabParam } from '../common/hooks'
import { useAreas, useLocations, useStaffOptions } from '../common/lookups'
import { Code, Note } from '../common/ui'

const TABS = ['areas', 'locations'] as const
const LEVELS: AreaLevel[] = ['division', 'district', 'area', 'territory', 'beat']

/** Sales areas from division down to beat, territory officers, and store locations (FR-MST-03, 05). */
export function AreasPage() {
  const { t } = useI18n()
  const [tab, setTab] = useTabParam(TABS, 'areas')
  return (
    <section className="card p-4">
      <Tabs label={t('nav.settings.areas')} value={tab} onChange={setTab} tabs={[{ id: 'areas', label: t('area.areas') }, { id: 'locations', label: t('area.locations') }]}>
        {tab === 'areas' ? <AreaTree /> : <LocationsTab />}
      </Tabs>
    </section>
  )
}

function AreaTree() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const { data, error, refetch } = useAreas()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState<{ level: AreaLevel; parent: Area | null } | null>(null)
  const [assigning, setAssigning] = useState<Area | null>(null)
  const editable = can(PERM.editMasters)

  const { kids, byId } = useMemo(() => {
    const kids = new Map<string | null, Area[]>()
    const byId = new Map<string, Area>()
    for (const a of data ?? []) {
      byId.set(a.id, a)
      kids.set(a.parentId, [...(kids.get(a.parentId) ?? []), a])
    }
    for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name))
    return { kids, byId }
  }, [data])

  const path = (a: Area) => {
    const parts: string[] = []
    let p = a.parentId ? byId.get(a.parentId) : undefined
    while (p) {
      parts.unshift(p.name)
      p = p.parentId ? byId.get(p.parentId) : undefined
    }
    return parts.join(' › ')
  }
  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const row = (a: Area, depth: number, showPath = false) => {
    const children = kids.get(a.id) ?? []
    const open = expanded.has(a.id)
    const childLevel = LEVELS[LEVELS.indexOf(a.level) + 1]
    return (
      <li key={a.id}>
        <div className="flex flex-wrap items-center gap-2 border-t border-divider py-1.5 pr-1" style={{ paddingLeft: showPath ? 4 : 4 + depth * 22 }}>
          {children.length > 0 && !showPath ? (
            <button type="button" onClick={() => toggle(a.id)} aria-expanded={open} aria-label={a.name} className="grid size-6 place-items-center rounded-full text-ink-2 hover:bg-inset">
              <ChevronRight aria-hidden className={clsx('size-4 transition-transform', open && 'rotate-90')} />
            </button>
          ) : (
            <span aria-hidden className="grid size-6 place-items-center text-ink-3"><MapPin className="size-3.5" /></span>
          )}
          <span className="min-w-0">
            <span className="font-semibold">{a.name}</span>
            {showPath && <span className="block text-[11px] text-ink-3">{path(a)}</span>}
          </span>
          <span className="rounded-full bg-inset px-2 py-0.5 text-[10px] font-semibold text-ink-2 uppercase">{tk(`enum.areaLevel.${a.level}`)}</span>
          <span className="text-xs text-ink-3">{t('area.customers', { count: fmt.digits(a.customers) })}</span>
          {a.level === 'territory' && <span className="text-xs text-ink-2">{t('f.officer')}: <span className="font-semibold">{a.officer?.name ?? t('area.noOfficer')}</span></span>}
          {editable && (
            <span className="ml-auto flex gap-1">
              {a.level === 'territory' && <Button size="sm" variant="ghost" onClick={() => setAssigning(a)}><UserCog aria-hidden className="size-3.5" />{t('area.assign')}</Button>}
              {childLevel && <Button size="sm" variant="ghost" onClick={() => setAdding({ level: childLevel, parent: a })}><Plus aria-hidden className="size-3.5" />{tk(`enum.areaLevel.${childLevel}`)}</Button>}
            </span>
          )}
        </div>
        {open && children.length > 0 && <ul>{children.map((c) => row(c, depth + 1))}</ul>}
      </li>
    )
  }

  const matches = q.trim() ? (data ?? []).filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60) : null
  const territories = (data ?? []).filter((a) => a.level === 'territory')
  const unassigned = territories.filter((a) => !a.officer).length

  return (
    <>
      <Toolbar className="mb-3">
        <SearchBox value={q} onChange={setQ} placeholder={t('area.search')} />
        <div className="ml-auto flex gap-2">
          <Button variant="outline" onClick={() => setExpanded(new Set((data ?? []).filter((a) => a.level === 'division').map((a) => a.id)))}>{t('area.expand')}</Button>
          {editable && <Button onClick={() => setAdding({ level: 'division', parent: null })}><Plus aria-hidden className="size-4" />{t('enum.areaLevel.division')}</Button>}
        </div>
      </Toolbar>
      {unassigned > 0 && <Note tone="warn" className="mb-3">{t('area.unassigned', { count: fmt.digits(unassigned) })}</Note>}
      {error ? (
        <Note tone="bad">{t('error.generic')} <button className="underline" onClick={() => void refetch()}>{t('common.retry')}</button></Note>
      ) : !data ? (
        <p className="text-sm text-ink-3">{t('common.loading')}</p>
      ) : (
        <ul aria-label={t('area.areas')} className="text-[13px]">
          {matches ? (matches.length ? matches.map((a) => row(a, 0, true)) : <li className="py-6 text-center text-ink-3">{t('common.noMatches')}</li>) : (kids.get(null) ?? []).map((a) => row(a, 0))}
        </ul>
      )}
      {adding && <AreaForm level={adding.level} parent={adding.parent} onClose={() => setAdding(null)} onDone={(a) => a.parentId && setExpanded((p) => new Set(p).add(a.parentId!))} />}
      {assigning && <OfficerForm area={assigning} onClose={() => setAssigning(null)} />}
    </>
  )
}

function AreaForm({ level, parent, onClose, onDone }: { level: AreaLevel; parent: Area | null; onClose: () => void; onDone: (a: Area) => void }) {
  const { t, tk } = useI18n()
  const [name, setName] = useState('')
  const [nameBn, setNameBn] = useState('')
  return (
    <FormModal
      onClose={onClose}
      size="sm"
      title={t('area.addTitle', { level: tk(`enum.areaLevel.${level}`) })}
      description={parent ? t('area.under', { name: parent.name }) : undefined}
      submitLabel={t('common.add')}
      onSubmit={() => mastersApi.addArea({ level, name: name.trim(), nameBn: nameBn.trim(), parentId: parent?.id ?? null })}
      success={t('common.saved')}
      invalidate={[['areas']]}
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          <TextField label="English" value={name} onChange={setName} error={errors.name} required autoFocus />
          <TextField label="বাংলা" value={nameBn} onChange={setNameBn} error={errors.nameBn} />
          {errors.parentId && <Note tone="bad">{errors.parentId}</Note>}
        </>
      )}
    </FormModal>
  )
}

function OfficerForm({ area, onClose }: { area: Area; onClose: () => void }) {
  const { t } = useI18n()
  const staff = useStaffOptions()
  const [officerId, setOfficerId] = useState(area.officer?.id ?? '')
  return (
    <FormModal onClose={onClose} size="sm" title={t('area.assign')} description={area.name} submitLabel={t('common.save')} onSubmit={() => mastersApi.assignTerritory(area.id, officerId || null)} success={t('common.saved')} invalidate={[['areas'], ['customers']]}>
      {() => (
        <>
          <SelectField label={t('f.officer')} value={officerId} onChange={setOfficerId} options={staff} placeholder={t('area.noOfficer')} />
          <Note>{t('area.assignNote')}</Note>
        </>
      )}
    </FormModal>
  )
}

function LocationsTab() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const query = useLocations()
  const [adding, setAdding] = useState(false)
  const columns: Column<WarehouseLocation>[] = [
    { key: 'code', header: t('f.code'), cell: (l) => <Code>{l.code}</Code> },
    { key: 'name', header: t('f.name'), cell: (l) => <span className="font-semibold">{l.name}</span> },
    { key: 'kind', header: t('f.type'), cell: (l) => tk(`area.kind.${l.kind}`) },
    { key: 'bags', header: t('f.bags'), align: 'right', cell: (l) => fmt.number(l.bags) },
    { key: 'kg', header: t('f.kg'), align: 'right', cell: (l) => fmt.kg(l.kg) },
    { key: 'active', header: t('f.status'), cell: (l) => <StatusBadge status={l.active ? 'active' : 'off'} /> },
  ]
  return (
    <>
      {can(PERM.editMasters) && (
        <Toolbar className="mb-3 justify-end">
          <Button onClick={() => setAdding(true)}><Plus aria-hidden className="size-4" />{t('area.addLocation')}</Button>
        </Toolbar>
      )}
      <DataTable label={t('area.locations')} columns={columns} rows={query.data} rowKey={(l) => l.id} loading={query.isFetching} error={query.error} minWidth={560} />
      {adding && <LocationForm onClose={() => setAdding(false)} />}
    </>
  )
}

function LocationForm({ onClose }: { onClose: () => void }) {
  const { t, tk } = useI18n()
  const [f, setF] = useState({ code: '', name: '', kind: 'rack' as WarehouseLocation['kind'] })
  return (
    <FormModal onClose={onClose} size="sm" title={t('area.addLocation')} submitLabel={t('common.add')} onSubmit={() => mastersApi.addLocation({ code: f.code.trim().toUpperCase(), name: f.name.trim(), kind: f.kind })} success={t('common.saved')} invalidate={[['locations']]}>
      {({ errors }) => (
        <FormGrid>
          <TextField label={t('f.code')} value={f.code} onChange={(code) => setF({ ...f, code })} error={errors.code} required placeholder="R-07" />
          <SelectField label={t('f.type')} value={f.kind} onChange={(kind) => setF({ ...f, kind: kind as WarehouseLocation['kind'] })} options={(['rack', 'room', 'cold'] as const).map((k) => ({ value: k, label: tk(`area.kind.${k}`) }))} />
          <TextField label={t('f.name')} value={f.name} onChange={(name) => setF({ ...f, name })} error={errors.name} required className="sm:col-span-2" />
        </FormGrid>
      )}
    </FormModal>
  )
}
