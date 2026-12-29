export declare function truncateString(s: string, limit: number, split?: string): string;
export declare function formatToFileExtension(format: string): string;
/**
 * With CSRF protection enabled, the hub prefixes the OAuth state passed to
 * oauthUrl with "<nonce>.". Encrypted states never contain ".", so everything
 * after the first "." is the original state. States without a prefix are
 * returned unchanged.
 */
export declare function stripCsrfNonce(state: string): string;
