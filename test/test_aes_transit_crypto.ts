import * as b64 from "base64-url"
import * as chai from "chai"

import { AESTransitCrypto, STATE_CONTEXT, TOKEN_CONTEXT } from "../src/crypto/aes_transit_crypto"

const expect = chai.expect

async function rejects(p: Promise<any>): Promise<Error> {
  try {
    await p
  } catch (e: any) {
    return e
  }
  throw new Error("expected promise to reject")
}

describe("AESTransitCrypto", () => {
  const crypto = new AESTransitCrypto()

  beforeEach(() => {
    process.env.CIPHER_MASTER = "a1".repeat(32)
    delete process.env.ACTION_HUB_TOKEN_ENCRYPTION_V2
  })

  afterEach(() => {
    delete process.env.CIPHER_MASTER
    delete process.env.ACTION_HUB_TOKEN_ENCRYPTION_V2
  })

  it("round-trips version 2 ciphertexts and uses a fresh IV each time", async () => {
    const a = await crypto.encrypt("{\"stateUrl\":\"https://looker.test/x\"}")
    const b = await crypto.encrypt("{\"stateUrl\":\"https://looker.test/x\"}")
    expect(a.startsWith("2")).to.equal(true)
    expect(a).to.not.equal(b)
    expect(a).to.not.include(".")
    expect(await crypto.decrypt(a)).to.equal("{\"stateUrl\":\"https://looker.test/x\"}")
  })

  it("rejects a modified version 2 ciphertext", async () => {
    const ct = await crypto.encrypt("{\"tokens\":{\"access_token\":\"secret\"}}")
    const raw = Buffer.from(b64.unescape(ct.substring(1)), "base64")
    raw[raw.length - 1] = (raw[raw.length - 1] + 1) % 256 // change one ciphertext byte
    const tampered = "2" + b64.escape(raw.toString("base64"))
    await rejects(crypto.decrypt(tampered))
  })

  it("does not decrypt a ciphertext in a different context", async () => {
    process.env.ACTION_HUB_TOKEN_ENCRYPTION_V2 = "true"
    const tokenCt = await crypto.encrypt("{\"tokens\":{}}", TOKEN_CONTEXT)
    expect(tokenCt.startsWith("2")).to.equal(true)
    await rejects(crypto.decrypt(tokenCt, undefined, STATE_CONTEXT))
    expect(await crypto.decrypt(tokenCt, undefined, TOKEN_CONTEXT)).to.equal("{\"tokens\":{}}")
  })

  it("rejects legacy version 1 ciphertexts as OAuth state", async () => {
    const legacy = await crypto.encryptLegacy("{\"stateUrl\":\"https://attacker.test/\"}")
    expect(legacy.startsWith("1")).to.equal(true)
    const err = await rejects(crypto.decrypt(legacy))
    expect(err.message).to.include("Legacy unauthenticated ciphertext")
  })

  it("still decrypts legacy version 1 token payloads", async () => {
    const legacy = await crypto.encryptLegacy("{\"tokens\":{\"access_token\":\"a\"}}")
    expect(await crypto.decryptTokenPayload(legacy)).to.equal("{\"tokens\":{\"access_token\":\"a\"}}")
  })

  it("writes legacy token payloads unless ACTION_HUB_TOKEN_ENCRYPTION_V2 is enabled", async () => {
    const legacy = await crypto.encryptTokenPayload("{\"t\":1}")
    expect(legacy.startsWith("1")).to.equal(true)
    expect(await crypto.decryptTokenPayload(legacy)).to.equal("{\"t\":1}")

    process.env.ACTION_HUB_TOKEN_ENCRYPTION_V2 = "true"
    const v2 = await crypto.encryptTokenPayload("{\"t\":2}")
    expect(v2.startsWith("2")).to.equal(true)
    expect(await crypto.decryptTokenPayload(v2)).to.equal("{\"t\":2}")
    await rejects(crypto.decrypt(v2)) // a token payload is never accepted as OAuth state
  })

  it("rejects unknown versions and empty input", async () => {
    await rejects(crypto.decrypt("9abc"))
    await rejects(crypto.decrypt(""))
  })

  it("requires CIPHER_MASTER", async () => {
    delete process.env.CIPHER_MASTER
    await rejects(crypto.encrypt("x"))
  })
})
