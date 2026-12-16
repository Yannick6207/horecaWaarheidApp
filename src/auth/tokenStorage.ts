/**
 * Opslag van de app-tokens.
 *
 * De rest van de app praat alleen met deze interface. Voor de native builds
 * komt er later een eigen implementatie (Capacitor: Keychain/Keystore via een
 * secure-storage-plugin, Tauri: OS-keychain/stronghold) zonder dat api.ts of
 * AuthContext hoeven te veranderen. Daarom is de interface async: veilige
 * opslag op die platforms is dat ook.
 */
export interface StoredTokens {
  /** hwa_..., kort geldig (15 min). */
  accessToken: string | null
  /** hwr_..., 30 dagen geldig, roteert bij elke refresh. */
  refreshToken: string | null
}

export interface TokenStorage {
  get(): Promise<StoredTokens>
  set(tokens: StoredTokens): Promise<void>
  clear(): Promise<void>
}

const REFRESH_TOKEN_KEY = 'hw.refresh_token'

/**
 * ALLEEN VOOR DE BROWSERVERSIE.
 *
 * - Het access token staat alleen in het geheugen (weg na herladen; dan wordt
 *   het met het refresh token opnieuw opgehaald).
 * - Het refresh token staat in localStorage, zodat de sessie een herstart van
 *   de browser overleeft. localStorage is leesbaar voor elk script op deze
 *   origin (XSS-risico); dat is een bewuste afweging voor de webversie.
 *
 * De native builds (Capacitor/Tauri) krijgen een eigen TokenStorage met
 * veilige opslag van het besturingssysteem. Gebruik deze klasse daar niet.
 */
export class WebTokenStorage implements TokenStorage {
  private accessToken: string | null = null
  private readonly storage: Storage | null

  constructor(storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage) {
    this.storage = storage
  }

  async get(): Promise<StoredTokens> {
    return {
      accessToken: this.accessToken,
      refreshToken: this.readRefreshToken(),
    }
  }

  async set(tokens: StoredTokens): Promise<void> {
    this.accessToken = tokens.accessToken
    try {
      if (tokens.refreshToken) {
        this.storage?.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken)
      } else {
        this.storage?.removeItem(REFRESH_TOKEN_KEY)
      }
    } catch {
      // localStorage kan geblokkeerd zijn (privémodus); dan alleen in het geheugen.
    }
  }

  async clear(): Promise<void> {
    this.accessToken = null
    try {
      this.storage?.removeItem(REFRESH_TOKEN_KEY)
    } catch {
      // negeren
    }
  }

  private readRefreshToken(): string | null {
    try {
      return this.storage?.getItem(REFRESH_TOKEN_KEY) ?? null
    } catch {
      return null
    }
  }
}

/** Eenvoudige geheugenopslag, handig voor tests. */
export class MemoryTokenStorage implements TokenStorage {
  private tokens: StoredTokens = { accessToken: null, refreshToken: null }

  constructor(initial?: Partial<StoredTokens>) {
    if (initial) this.tokens = { accessToken: null, refreshToken: null, ...initial }
  }

  async get(): Promise<StoredTokens> {
    return { ...this.tokens }
  }

  async set(tokens: StoredTokens): Promise<void> {
    this.tokens = { ...tokens }
  }

  async clear(): Promise<void> {
    this.tokens = { accessToken: null, refreshToken: null }
  }
}
