import type { ApprovalKind, ChannelKey, LotStatus, SeasonKey } from '@/api/types'
import type { MessageKey } from '@/i18n/messages'

/** Maps API codes to their screen words in messages.ts. */
export const seasonLabel = (season: SeasonKey): MessageKey => `season.${season}`
export const lotStatusLabel = (status: LotStatus): MessageKey => `lot.${status}`
export const channelLabel = (channel: ChannelKey): MessageKey => `channel.${channel}`
export const approvalKindLabel = (kind: ApprovalKind): MessageKey => `approval.kind.${kind}`
