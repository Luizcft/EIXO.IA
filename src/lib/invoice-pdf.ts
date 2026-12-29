import type { Invoice } from '@shared/types'
import { formatNumber } from './utils'

const PDF_STATUS: Record<string, string> = { pending: 'PENDENTE', paid: 'PAGA', cancelled: 'CANCELADA' }

/** Gera e baixa o PDF da fatura (layout do app original: fatura-<numero>.pdf). */
export async function downloadInvoicePdf(invoice: Invoice, customer: { name: string; email: string }): Promise<void> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const amount = Number(invoice.amount)
  const money = (value: number) =>
    value.toLocaleString('pt-BR', { style: 'currency', currency: invoice.currency || 'BRL' })
  const date = (value: string | null | undefined) =>
    value ? new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleDateString('pt-BR') : '—'

  doc.setFillColor(20, 18, 16)
  doc.rect(0, 0, 210, 38, 'F')
  doc.setTextColor(255, 153, 26)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(22)
  doc.text('Eixo.IA', 18, 22)
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(12)
  doc.text(`FATURA #${invoice.number}`, 192, 18, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text(PDF_STATUS[invoice.status] ?? invoice.status, 192, 26, { align: 'right' })

  doc.setFontSize(9)
  doc.setTextColor(120, 120, 120)
  doc.text('CLIENTE', 18, 54)
  doc.text('DATAS', 120, 54)
  doc.setTextColor(30, 30, 30)
  doc.setFontSize(11)
  doc.text(customer.name || '—', 18, 61)
  doc.setFontSize(10)
  doc.text(customer.email || '', 18, 67)
  doc.text(`Emissão: ${date(invoice.created_at)}`, 120, 61)
  doc.text(`Vencimento: ${date(invoice.due_date)}`, 120, 67)
  if (invoice.paid_at) doc.text(`Pagamento: ${date(invoice.paid_at)}`, 120, 73)

  doc.setFillColor(242, 240, 236)
  doc.rect(18, 86, 174, 9, 'F')
  doc.setFontSize(9)
  doc.setTextColor(90, 90, 90)
  doc.text('DESCRIÇÃO', 22, 92)
  doc.text('QTD.', 130, 92)
  doc.text('VALOR', 188, 92, { align: 'right' })
  doc.setFontSize(10)
  doc.setTextColor(30, 30, 30)
  doc.text('Créditos Eixo.IA', 22, 103)
  if (invoice.note) {
    doc.setFontSize(8)
    doc.setTextColor(120, 120, 120)
    doc.text(invoice.note.slice(0, 70), 22, 108)
    doc.setFontSize(10)
    doc.setTextColor(30, 30, 30)
  }
  doc.text(formatNumber(invoice.credits), 130, 103)
  doc.text(money(amount), 188, 103, { align: 'right' })
  doc.setDrawColor(220, 220, 220)
  doc.line(18, 114, 192, 114)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text('Total', 130, 124)
  doc.text(money(amount), 188, 124, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(140, 140, 140)
  doc.text('Os créditos são adicionados à conta após a confirmação do pagamento.', 18, 280)
  doc.save(`fatura-${invoice.number}.pdf`)
}
