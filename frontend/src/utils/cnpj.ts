/** CNPJ pela regra da Receita: 14 dígitos e os dois dígitos verificadores (pesos 5 a 2 e 9 a 2; 6 a 2 e 9 a 2). */
export function cnpjValido(cnpj: string): boolean {
  const digits = cnpj.replace(/\D/g, '')
  if (digits.length !== 14) return false
  if (/^(\d)\1{13}$/.test(digits)) return false
  const calc = (pesos: number[]): number => {
    const sum = pesos.reduce((total, peso, j) => total + parseInt(digits.charAt(j), 10) * peso, 0)
    const rest = sum % 11
    return rest < 2 ? 0 : 11 - rest
  }
  const first = calc([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
  const second = calc([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
  return parseInt(digits.charAt(12), 10) === first && parseInt(digits.charAt(13), 10) === second
}
