"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AESTransitCrypto = exports.TOKEN_CONTEXT = exports.STATE_CONTEXT = void 0;
const b64 = require("base64-url");
const crypto = require("crypto");
/** Context (AES-GCM associated data) for OAuth `state` parameters and other short-lived values. */
exports.STATE_CONTEXT = "looker-action-hub:oauth-state";
/** Context for token payloads stored in Looker user state (EncryptedPayload). */
exports.TOKEN_CONTEXT = "looker-action-hub:token-payload";
const LEGACY_VERSION = "1";
const AEAD_VERSION = "2";
const AEAD_IV_BYTES = 12;
const AEAD_TAG_BYTES = 16;
const HKDF_INFO = "looker-action-hub/aes-256-gcm/v2";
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
class AESTransitCrypto {
    constructor() {
        this.ALGORITHM = "aes-256-ctr";
        this.AEAD_ALGORITHM = "aes-256-gcm";
        this.HASH_ALGORITHM = "sha-256";
        this.VERSION = 1;
    }
    /**
     * Encrypts with AES-256-GCM (version 2), binding `context` as associated data.
     * Exception: in TOKEN_CONTEXT, legacy version 1 is written unless ACTION_HUB_TOKEN_ENCRYPTION_V2=true,
     * so consumers that only read version 1 token payloads (e.g. migration tooling) keep working.
     */
    async encrypt(plaintext, context = exports.STATE_CONTEXT) {
        if (context === exports.TOKEN_CONTEXT && process.env.ACTION_HUB_TOKEN_ENCRYPTION_V2 !== "true") {
            return this.encryptLegacy(plaintext);
        }
        const key = this.aeadKey();
        const iv = crypto.randomBytes(AEAD_IV_BYTES);
        const cipher = crypto.createCipheriv(this.AEAD_ALGORITHM, key, iv);
        cipher.setAAD(Buffer.from(context, "utf8"));
        const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
        const tag = cipher.getAuthTag();
        /*
        * Url Safe Encryption Payload (version 2)
        * [ 1      , any size                               ]
        * [ Version, base64url(iv(12) | tag(16) | ciphertext) ]
        * */
        return AEAD_VERSION + b64.escape(Buffer.concat([iv, tag, ciphertext]).toString("base64"));
    }
    /**
     * Decrypts a version 2 ciphertext produced for `context`. Legacy version 1 ciphertexts are only accepted
     * in TOKEN_CONTEXT.
     */
    async decrypt(ciphertext, _cipherId, context = exports.STATE_CONTEXT) {
        if (!ciphertext) {
            throw new Error("Invalid ciphertext");
        }
        const version = ciphertext.substring(0, 1);
        if (version === AEAD_VERSION) {
            return this.decryptAead(ciphertext.substring(1), context);
        }
        if (version === LEGACY_VERSION) {
            if (context !== exports.TOKEN_CONTEXT) {
                throw new Error("Legacy unauthenticated ciphertext is not accepted in this context");
            }
            return this.decryptLegacy(ciphertext);
        }
        throw new Error("Unsupported ciphertext version");
    }
    /** Encrypts a token payload in TOKEN_CONTEXT (see encrypt for the version used). */
    async encryptTokenPayload(plaintext) {
        return this.encrypt(plaintext, exports.TOKEN_CONTEXT);
    }
    /** Decrypts a token payload (version 2 bound to TOKEN_CONTEXT, or legacy version 1). */
    async decryptTokenPayload(ciphertext) {
        return this.decrypt(ciphertext, undefined, exports.TOKEN_CONTEXT);
    }
    /** Legacy version 1 (AES-256-CTR) encryption. Only used for token payloads; see encryptTokenPayload. */
    async encryptLegacy(plaintext) {
        const masterbuffer = this.masterKey();
        const dataKey = crypto.randomBytes(32);
        const iv = crypto.randomBytes(16);
        const cipher = crypto.createCipheriv(this.ALGORITHM, dataKey, iv);
        let cipherText = cipher.update(plaintext, "utf8", "base64");
        cipherText += cipher.final("base64");
        cipherText = b64.escape(cipherText);
        const masterCipher = crypto.createCipheriv(this.ALGORITHM, masterbuffer, iv);
        let encDataKey = masterCipher.update(dataKey.toString("binary"), "binary", "base64");
        encDataKey += masterCipher.final("base64");
        encDataKey = b64.escape(encDataKey);
        let keysize = ("000" + encDataKey.length);
        keysize = keysize.substring(keysize.length - 3);
        const encdodediv = b64.escape(iv.toString("base64"));
        let ivSize = ("000" + encdodediv.length);
        ivSize = ivSize.substring(ivSize.length - 3);
        /*
        * Url Safe Encryption Payload (legacy version 1)
        * [ 1       , 3     , 3     , ivsize    , keysize                       , any size                 ]
        * [ Version, keysize, ivsize, base64(iv), base64(enc(dataKey,masterKey)), base64(enc(data,dataKey))]
        * */
        return this.VERSION + keysize + ivSize + encdodediv + encDataKey + cipherText;
    }
    cipherId() {
        const masterBuffer = this.masterKey();
        const hash = crypto.createHash(this.HASH_ALGORITHM);
        hash.update(masterBuffer);
        return hash.digest("hex");
    }
    decryptAead(body, context) {
        const raw = Buffer.from(b64.unescape(body), "base64");
        if (raw.length < AEAD_IV_BYTES + AEAD_TAG_BYTES) {
            throw new Error("Invalid ciphertext");
        }
        const iv = raw.subarray(0, AEAD_IV_BYTES);
        const tag = raw.subarray(AEAD_IV_BYTES, AEAD_IV_BYTES + AEAD_TAG_BYTES);
        const data = raw.subarray(AEAD_IV_BYTES + AEAD_TAG_BYTES);
        const decipher = crypto.createDecipheriv(this.AEAD_ALGORITHM, this.aeadKey(), iv);
        decipher.setAAD(Buffer.from(context, "utf8"));
        decipher.setAuthTag(tag);
        // final() throws if the tag does not verify (modified ciphertext or wrong context).
        return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    }
    decryptLegacy(ciphertext) {
        const masterBuffer = this.masterKey();
        const keySize = Number(ciphertext.substring(1, 4));
        const ivSize = Number(ciphertext.substring(4, 7));
        const iv = Buffer.from(b64.unescape(ciphertext.substring(7, 7 + ivSize)), "base64");
        const offset = keySize + ivSize + 7;
        const encDataKey = b64.unescape(ciphertext.substring(7 + ivSize, offset));
        const masterCipher = crypto.createDecipheriv(this.ALGORITHM, masterBuffer, iv);
        // Decrypt dataKey and reassign to a Buffer to decrypt the data
        let dataKey = masterCipher.update(encDataKey, "base64", "binary");
        dataKey += masterCipher.final("binary");
        const byteKey = Buffer.from(dataKey, "binary");
        const cipher = crypto.createDecipheriv(this.ALGORITHM, byteKey, iv);
        let cipherText = cipher.update(b64.unescape(ciphertext.substring(offset)), "base64", "utf8");
        cipherText += cipher.final("utf8");
        return cipherText;
    }
    masterKey() {
        if (process.env.CIPHER_MASTER === undefined) {
            throw new Error("CIPHER_MASTER environment variable not set");
        }
        return Buffer.from(process.env.CIPHER_MASTER, "hex");
    }
    aeadKey() {
        const derived = crypto.hkdfSync("sha256", this.masterKey(), Buffer.alloc(0), Buffer.from(HKDF_INFO, "utf8"), 32);
        return Buffer.from(derived);
    }
}
exports.AESTransitCrypto = AESTransitCrypto;
