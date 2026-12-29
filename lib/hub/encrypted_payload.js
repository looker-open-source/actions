"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EncryptedPayload = void 0;
const aes_transit_crypto_1 = require("../crypto/aes_transit_crypto");
const winston = require("winston");
class EncryptedPayload {
    static get crypto() {
        return EncryptedPayload.actionCrypto;
    }
    static get currentCipherId() {
        return this.crypto.cipherId();
    }
    static async encrypt(tokenPayload, webhookId) {
        const jsonPayload = JSON.stringify(tokenPayload.asJson());
        const encrypted = await this.crypto.encryptTokenPayload(jsonPayload).catch((err) => {
            winston.error("Encryption not correctly configured", { webhookId });
            throw err;
        });
        return new EncryptedPayload(this.currentCipherId, encrypted);
    }
    constructor(cid, payload) {
        this.cid = cid;
        this.payload = payload;
    }
    async decrypt(webhookId) {
        const jsonPayload = await EncryptedPayload.crypto.decryptTokenPayload(this.payload).catch((err) => {
            winston.error("Failed to decrypt state_json", { webhookId });
            throw err;
        });
        let tokenPayload;
        try {
            tokenPayload = JSON.parse(jsonPayload);
        }
        catch (_a) {
            throw new Error("Decrypted payload is not valid JSON");
        }
        if (typeof tokenPayload !== "object" || tokenPayload === null) {
            throw new Error("Decrypted payload must be a JSON object");
        }
        return tokenPayload;
    }
    asJson() {
        return {
            cid: this.cid,
            payload: this.payload,
        };
    }
}
exports.EncryptedPayload = EncryptedPayload;
EncryptedPayload.actionCrypto = new aes_transit_crypto_1.AESTransitCrypto();
