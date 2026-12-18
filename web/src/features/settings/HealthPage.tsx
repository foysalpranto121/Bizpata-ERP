import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Boxes, Clock, Inbox, Power, PowerOff } from 'lucide-react'
import { useState } from 'react'
import { platformApi } from '@/api/endpoints'
import type { ModuleHealth } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { Card } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { ErrorCard } from '@/components/ErrorCard'
import { ReasonDialog } from '@/components/ReasonDialog'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { Note, Stack, Sub } from '../common/ui'

const KEY = ['health'] as const

/**
 * Every module and background worker, working, down or switched off (FR-PLT-09). A switched-off
 * module answers MODULE_OFF while the rest keep working; switching needs a reason (FR-PLT-05).
 */
export function HealthPage() {
  const { t, tk, has, fmt } = useI18n()
  const { can } = useAuth()
  const toast = useToast()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: KEY, queryFn: platformApi.health, refetchInterval: 30_000 })
  const [switching, setSwitching] = useState<ModuleHealth | null>(null)
  const canSwitch = can(PERM.switchModules)

  const name = (h: ModuleHealth) => (has(`hlth.name.${h.key}`) ? tk(`hlth.name.${h.key}`) : h.key)
  const what = (h: ModuleHealth) => (has(`hlth.what.${h.key}`) ? tk(`hlth.what.${h.key}`) : '')
  const rows = query.data ?? []
  const modules = rows.filter((h) => h.kind === 'module')
  const workers = rows.filter((h) => h.kind === 'worker')
  const down = rows.filter((h) => h.status === 'down')
  const off = rows.filter((h) => h.status === 'off')
  const waiting = workers.reduce((sum, w) => sum + (w.queue ?? 0), 0)
  const working = (list: ModuleHealth[]) => list.filter((h) => h.status === 'working').length
  const turnOn = switching?.status === 'off'

  const nameCell = (h: ModuleHealth) => (
    <>
      <span className="font-semibold">{name(h)}</span>
      <Sub>{what(h)}</Sub>
    </>
  )
  const statusCell = (h: ModuleHealth) => <StatusBadge status={h.status} />
  const sinceCell = (h: ModuleHealth) => <span className="tabular">{fmt.dateTime(h.since)}</span>
  const noteCell = (h: ModuleHealth) => (h.note ? <span className="text-ink-2">{h.note}</span> : <span className="text-ink-3">—</span>)

  const moduleColumns: Column<ModuleHealth>[] = [
    { key: 'name', header: t('hlth.module'), cell: nameCell },
    { key: 'status', header: t('f.status'), cell: statusCell, nowrap: true },
    { key: 'since', header: t('hlth.since'), cell: sinceCell, nowrap: true },
    { key: 'note', header: t('f.note'), cell: noteCell },
  ]
  if (canSwitch) {
    moduleColumns.push({
      key: 'switch',
      header: <span className="sr-only">{t('hlth.switch')}</span>,
      align: 'right',
      nowrap: true,
      cell: (h) =>
        h.key === 'platform' ? (
          <span className="text-[11px] text-ink-3">{t('hlth.alwaysOn')}</span>
        ) : h.status === 'off' ? (
          <Button size="sm" onClick={() => setSwitching(h)}>
            <Power aria-hidden className="size-3.5" />
            {t('hlth.switchOn')}
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setSwitching(h)}>
            <PowerOff aria-hidden className="size-3.5" />
            {t('hlth.switchOff')}
          </Button>
        ),
    })
  }
  const workerColumns: Column<ModuleHealth>[] = [
    { key: 'name', header: t('hlth.worker'), cell: nameCell },
    { key: 'status', header: t('f.status'), cell: statusCell, nowrap: true },
    { key: 'since', header: t('hlth.since'), cell: sinceCell, nowrap: true },
    { key: 'queue', header: t('hlth.queue'), align: 'right', nowrap: true, cell: (h) => (h.queue === null ? <span className="text-ink-3">—</span> : <span className="tabular">{fmt.number(h.queue)}</span>) },
    { key: 'note', header: t('f.note'), cell: noteCell },
  ]

  if (query.isError && !query.data) return <ErrorCard error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />

  return (
    <Stack>
      <StatGrid>
        <Stat icon={Boxes} label={t('hlth.modulesWorking')} value={query.data ? t('hlth.ofTotal', { n: working(modules), total: modules.length }) : '…'} hint={off.length > 0 ? t('hlth.offCount', { count: off.length }) : undefined} tone={modules.some((h) => h.status === 'down') ? 'bad' : 'good'} />
        <Stat icon={Activity} label={t('hlth.workersWorking')} value={query.data ? t('hlth.ofTotal', { n: working(workers), total: workers.length }) : '…'} tone={workers.some((h) => h.status === 'down') ? 'bad' : 'good'} />
        <Stat icon={Inbox} label={t('hlth.waiting')} value={query.data ? fmt.number(waiting) : '…'} hint={t('hlth.waitingHint')} tone={waiting > 0 ? 'warm' : 'plain'} />
        <Stat icon={Clock} label={t('hlth.checked')} value={query.dataUpdatedAt ? fmt.time(new Date(query.dataUpdatedAt)) : '…'} hint={t('hlth.checkedHint')} />
      </StatGrid>

      {query.data && (down.length > 0 || off.length > 0) ? (
        <div className="flex flex-col gap-2">
          {down.map((h) => (
            <Note key={h.key} tone="bad">
              <span className="font-semibold">{t('hlth.downNote', { name: name(h), time: fmt.dateTime(h.since) })}</span> {h.note}
            </Note>
          ))}
          {off.map((h) => (
            <Note key={h.key} tone="warn">
              <span className="font-semibold">{t('hlth.offNote', { name: name(h), time: fmt.dateTime(h.since) })}</span> {h.note}
            </Note>
          ))}
          <p className="text-[11px] text-ink-3">{t('hlth.alerted')}</p>
        </div>
      ) : (
        query.data && <Note tone="good">{t('hlth.allWorking')}</Note>
      )}

      <Card title={t('hlth.modules')} description={t('hlth.modulesHint')}>
        <DataTable label={t('hlth.modules')} columns={moduleColumns} rows={query.data ? modules : undefined} rowKey={(h) => h.key} loading={query.isPending} minWidth={820} />
      </Card>
      <Card title={t('hlth.workers')} description={t('hlth.workersHint')}>
        <DataTable label={t('hlth.workers')} columns={workerColumns} rows={query.data ? workers : undefined} rowKey={(h) => h.key} loading={query.isPending} minWidth={820} />
      </Card>

      <ReasonDialog
        open={switching !== null}
        onClose={() => setSwitching(null)}
        title={switching ? t(turnOn ? 'hlth.onTitle' : 'hlth.offTitle', { name: name(switching) }) : ''}
        description={turnOn ? t('hlth.onHint') : t('hlth.offHint')}
        confirmLabel={turnOn ? t('hlth.switchOn') : t('hlth.switchOff')}
        variant={turnOn ? 'primary' : 'danger'}
        onConfirm={async (reason) => {
          if (!switching) return
          const result = await platformApi.switchModule(switching.key, turnOn, reason)
          queryClient.setQueryData(KEY, result)
          void queryClient.invalidateQueries({ queryKey: ['changes'] })
          toast.success(t(turnOn ? 'hlth.switchedOn' : 'hlth.switchedOff', { name: name(switching) }))
        }}
      />
    </Stack>
  )
}
