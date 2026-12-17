/**
 * Maskeert tokens in tekst die ooit in een log of foutmelding kan belanden.
 * "Bearer hwa_abc123" -> "Bearer hwa_***", "hwr_xyz" -> "hwr_***".
 */
const TOKEN_PATTERN = /\b(hw[ar]_)[^\s"'&,;)}\]]+/g

export function maskTokens(text: string): string {
  return text.replace(TOKEN_PATTERN, '$1***')
}
