import { CryptoProvider } from "./crypto_base";
/** Context (AES-GCM associated data) for OAuth `state` parameters and other short-lived values. */
export declare const STATE_CONTEXT = "looker-action-hub:oauth-state";
/** Context for token payloads stored in Looker user state (EncryptedPayload). */
export declare const TOKEN_CONTEXT = "looker-action-hub:token-payload";
/**
 * Transit encryption keyed by CIPHER_MASTER.
 *
 * - Version "2" (current): AES-256-GCM with a key derived from CIPHER_MASTER (HKDF-SHA256) and the
 *   caller's context bound as associated data. Ciphertexts are authenticated, so they cannot be modified,
 *   and a ciphertext produced for one context (e.g. a token payload) cannot be decrypted in another
 *   (e.g. as an OAuth state).
 * - Version "1" (legacy): unauthenticated AES-256-CTR. It is only accepted when decrypting in
 *   TOKEN_CONTEXT, so token payloads already stored in Looker keep working. It is never accepted for OAuth
 *   state or other default-context values.
 */
export declare class AESTransitCrypto implements CryptoProvider {
    ALGORITHM: string;
    AEAD_ALGORITHM: string;
    HASH_ALGORITHM: string;
    VERSION: number;
    /**
     * Encrypts with AES-256-GCM (version 2), binding `context` as associated data.
     * Exception: in TOKEN_CONTEXT, legacy version 1 is written unless ACTION_HUB_TOKEN_ENCRYPTION_V2=true,
     * so consumers that only read version 1 token payloads (e.g. migration tooling) keep working.
     */
    encrypt(plaintext: string, context?: string): Promise<string>;
    /**
     * Decrypts a version 2 ciphertext produced for `context`. Legacy version 1 ciphertexts are only accepted
     * in TOKEN_CONTEXT.
     */
    decrypt(ciphertext: string, _cipherId?: string, context?: string): Promise<string>;
    /** Encrypts a token payload in TOKEN_CONTEXT (see encrypt for the version used). */
    encryptTokenPayload(plaintext: string): Promise<string>;
    /** Decrypts a token payload (version 2 bound to TOKEN_CONTEXT, or legacy version 1). */
    decryptTokenPayload(ciphertext: string): Promise<string>;
    /** Legacy version 1 (AES-256-CTR) encryption. Only used for token payloads; see encryptTokenPayload. */
    encryptLegacy(plaintext: string): Promise<string>;
    cipherId(): string;
    private decryptAead;
    private decryptLegacy;
    private masterKey;
    private aeadKey;
}
