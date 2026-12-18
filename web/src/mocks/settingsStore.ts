/** Settings, print defaults, message templates and module health for the demo (FR-PLT-09, 10, FR-MSG-02). */
import type { CustomerCategory, MessageTemplate, ModuleHealth, PrintTicks, Settings } from '@/api/types'
import { daysAgo, isoAt } from './db'

export const settings: Settings = {
  advanceGoodHistory: 20000,
  advanceWeakMinimum: 200000,
  advanceTiers: [
    { above: 2000000, minimum: 500000 },
    { above: 5000000, minimum: 1000000 },
  ],
  staleDraftDays: 3,
  unlinkedAdvanceDays: 7,
  otpMinutes: 5,
  visitRadiusM: 150,
  invoiceLinkBase: 'https://erp.bizpata.local/i/',
  paymentLinks: {
    bkash: 'https://shop.bkash.com/bizpata',
    nagad: 'https://nagad.link/bizpata',
    sslcommerz: 'https://pay.bizpata.com/ssl',
    banglaQr: 'https://pay.bizpata.com/qr',
  },
  companyName: 'Bizpata Seeds Ltd.',
  companyAddress: 'House 12, Road 4, Kalyanpur, Dhaka 1207',
  invoiceFooter: 'Thank you for trusting Bizpata. Sow on time; call 09611-000000 for advice.',
}

const ticks = (code: boolean, description: boolean, batch: boolean, header: boolean, footer: boolean): PrintTicks => ({ code, description, batch, header, footer })

export const printDefaults: Record<CustomerCategory, PrintTicks> = {
  dealer: ticks(true, true, true, true, true),
  retailer: ticks(false, true, true, true, true),
  agent: ticks(true, true, false, true, false),
  farmer: ticks(false, true, false, true, true),
}

export const templates: MessageTemplate[] = [
  { id: 'tpl-1', key: 'invoice_sms', name: 'Invoice by SMS', channel: 'sms', lang: 'bn', body: 'প্রিয় {customer_name}, আপনার ইনভয়েস {invoice_number}: ৳{amount}। বাকি ৳{due}। দেখুন: {invoice_link}', variables: ['customer_name', 'invoice_number', 'amount', 'due', 'invoice_link'], updatedBy: 'Nasrin Akter', updatedAt: isoAt(daysAgo(12), 11) },
  { id: 'tpl-2', key: 'payment_sms', name: 'Payment received', channel: 'sms', lang: 'bn', body: '{customer_name}, ৳{amount} পেয়েছি। নতুন বাকি ৳{due}। ইনভয়েস: {invoice_link} — বীজপাতা', variables: ['customer_name', 'amount', 'due', 'invoice_link'], updatedBy: 'Nasrin Akter', updatedAt: isoAt(daysAgo(30), 15) },
  { id: 'tpl-3', key: 'payment_link', name: 'Payment links', channel: 'whatsapp', lang: 'bn', body: 'আসসালামু আলাইকুম {customer_name}। ইনভয়েস {invoice_number} এর জন্য পরিশোধ করুন: বিকাশ {bkash_link} · নগদ {nagad_link}', variables: ['customer_name', 'invoice_number', 'bkash_link', 'nagad_link'], updatedBy: 'Rafiq Hasan', updatedAt: isoAt(daysAgo(5), 10) },
  { id: 'tpl-4', key: 'due_reminder', name: 'Due reminder', channel: 'sms', lang: 'bn', body: '{customer_name}, ইনভয়েস {invoice_number} এর ৳{due} বাকি {due_date} তারিখে পরিশোধ করুন। — বীজপাতা', variables: ['customer_name', 'invoice_number', 'due', 'due_date'], updatedBy: 'Mahmuda Khatun', updatedAt: isoAt(daysAgo(40), 12) },
  { id: 'tpl-5', key: 'invoice_email', name: 'Invoice by email', channel: 'email', lang: 'en', body: 'Dear {customer_name},\n\nPlease find invoice {invoice_number} for BDT {amount}. You can view and pay it here: {invoice_link}\n\nBizpata Seeds', variables: ['customer_name', 'invoice_number', 'amount', 'invoice_link'], updatedBy: 'Nasrin Akter', updatedAt: isoAt(daysAgo(60), 9) },
  { id: 'tpl-6', key: 'otp_deposit', name: 'Deposit OTP', channel: 'sms', lang: 'bn', body: 'বীজপাতা: আপনার {amount} টাকা জমার কোড {otp}। কোডটি শুধু অফিসারকে বলুন। মেয়াদ {minutes} মিনিট।', variables: ['amount', 'otp', 'minutes'], updatedBy: 'Tariqul Islam', updatedAt: isoAt(daysAgo(90), 9) },
]

const M = (key: string, kind: 'module' | 'worker', status: ModuleHealth['status'], since: number, note = '', queue: number | null = null): ModuleHealth => ({
  key, kind, status, since: isoAt(daysAgo(since), 8), note, queue,
})

export const health: ModuleHealth[] = [
  M('platform', 'module', 'working', 40), M('masters', 'module', 'working', 40), M('stock', 'module', 'working', 40),
  M('availability', 'module', 'working', 40), M('purchasing', 'module', 'working', 40), M('sales', 'module', 'working', 40),
  M('dispatch', 'module', 'working', 40), M('accounts', 'module', 'working', 40), M('crm', 'module', 'working', 40),
  M('tasks', 'module', 'working', 40), M('hr', 'module', 'working', 40), M('insights', 'module', 'working', 12),
  M('sms', 'worker', 'down', 0, 'SMS gateway not answering since 08:10; 14 messages wait and retry', 14), M('courier', 'worker', 'working', 2, '', 1), M('payments', 'worker', 'working', 9, '', 0),
  M('phone', 'worker', 'working', 20, '', null), M('ai', 'worker', 'working', 12, '', 0), M('imports', 'worker', 'working', 3, '', 0),
]
