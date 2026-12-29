export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random'

export const PIX_KEY_TYPES: { id: PixKeyType; label: string; placeholder: string }[] = [
  { id: 'cpf', label: 'CPF', placeholder: '000.000.000-00' },
  { id: 'cnpj', label: 'CNPJ', placeholder: '00.000.000/0000-00' },
  { id: 'email', label: 'E-mail', placeholder: 'pagamentos@seudominio.com.br' },
  { id: 'phone', label: 'Celular', placeholder: '(11) 91234-5678' },
  { id: 'random', label: 'Chave aleatória', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' },
]

const digitsOnly = (value: string) => value.replace(/\D/g, '')

function isValidCpf(cpf: string): boolean {
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false
  for (const size of [9, 10]) {
    let sum = 0
    for (let i = 0; i < size; i++) sum += Number(cpf[i]) * (size + 1 - i)
    if (((sum * 10) % 11) % 10 !== Number(cpf[size])) return false
  }
  return true
}

function isValidCnpj(cnpj: string): boolean {
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false
  for (const size of [12, 13]) {
    const weights =
      size === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    let sum = 0
    for (let i = 0; i < size; i++) sum += Number(cnpj[i]) * weights[i]
    const rest = sum % 11
    if ((rest < 2 ? 0 : 11 - rest) !== Number(cnpj[size])) return false
  }
  return true
}

export type PixValidation = { ok: true; value: string } | { ok: false; error: string }

export function validatePixKey(type: PixKeyType | string, raw: string): PixValidation {
  const value = raw.trim()
  if (!value) return { ok: false, error: 'Informe a chave Pix.' }
  switch (type) {
    case 'cpf': {
      const digits = digitsOnly(value)
      return isValidCpf(digits) ? { ok: true, value: digits } : { ok: false, error: 'CPF inválido.' }
    }
    case 'cnpj': {
      const digits = digitsOnly(value)
      return isValidCnpj(digits) ? { ok: true, value: digits } : { ok: false, error: 'CNPJ inválido.' }
    }
    case 'email': {
      const email = value.toLowerCase()
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 77
        ? { ok: true, value: email }
        : { ok: false, error: 'E-mail inválido.' }
    }
    case 'phone': {
      let digits = digitsOnly(value)
      if (digits.startsWith('55') && digits.length >= 12) digits = digits.slice(2)
      return /^[1-9]{2}9\d{8}$/.test(digits)
        ? { ok: true, value: `+55${digits}` }
        : { ok: false, error: 'Celular inválido. Use DDD + 9 dígitos.' }
    }
    case 'random': {
      const key = value.toLowerCase()
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key)
        ? { ok: true, value: key }
        : { ok: false, error: 'Chave aleatória inválida (formato UUID).' }
    }
    default:
      return { ok: false, error: 'Tipo de chave inválido.' }
  }
}

/** Formata a chave Pix para exibição de acordo com o tipo. */
export function formatPixKey(type: PixKeyType | string, value: string | null | undefined): string {
  if (!value) return ''
  if (type === 'cpf' && value.length === 11) return value.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (type === 'cnpj' && value.length === 14) return value.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  if (type === 'phone') return value.replace(/^\+55(\d{2})(\d{5})(\d{4})$/, '+55 ($1) $2-$3')
  return value
}

export const PIX_MIN_CREDITS = 100
export const PIX_MAX_CREDITS = 1_000_000
export const PIX_MAX_PENDING = 3
export const PIX_DEFAULT_PRICE_CENTS_PER_1000 = 500
export const PIX_PRESET_CREDITS = [500, 1000, 5000, 10000]

export const IMAGE_PRICE_DEFAULT = 500

/** Preço em centavos de uma recarga de `credits` créditos. */
export function pixPriceCents(credits: number, pricePer1000: number): number {
  return Math.round((credits * pricePer1000) / 1000)
}

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}
