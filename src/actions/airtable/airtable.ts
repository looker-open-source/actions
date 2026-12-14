import * as Hub from "../../hub"

import * as crypto from "crypto"
import * as gaxios from "gaxios"
import * as qs from "qs"
import * as winston from "winston"
import { ActionResponse, ActionState } from "../../hub"
import { AirtableTokens } from "./airtable_tokens"

const airtable: any = require("airtable")

export class AirtableAction extends Hub.OAuthAction {

  name = "airtable"
  label = "Airtable"
  iconName = "airtable/airtable.png"
  description = "Add records to an Airtable table."
  params = []
  supportedActionTypes = [Hub.ActionType.Query]
  supportedFormats = [Hub.ActionFormat.JsonDetail]
  supportedFormattings = [Hub.ActionFormatting.Unformatted]
  supportedVisualizationFormattings = [Hub.ActionVisualizationFormatting.Noapply]

  SCOPE = "data.records:write schema.bases:read schema.bases:write"

  async execute(request: Hub.ActionRequest) {
    if (!(request.attachment && request.attachment.dataJSON)) {
      throw "No attached json."
    }

    if (!(request.formParams.base && request.formParams.table)) {
      throw "Missing Airtable base or table."
    }

    const qr = request.attachment.dataJSON
    if (!qr.fields || !qr.data) {
      throw "Request payload is an invalid format."
    }

    const fields: any[] = [].concat(...Object.keys(qr.fields).map((k) => qr.fields[k]))
    const fieldMap: any = {}
    for (const field of fields) {
      fieldMap[field.name] = field.label_short || field.label || field.name
    }
    const records = qr.data.map((row: any) => {
      const record: any = {}
      for (const field of fields) {
        record[fieldMap[field.name]] = row[field.name].value
      }
      return record
    })

    const response = new ActionResponse({ success: true })
    const state = new ActionState()
    try {
      let accessToken: string | undefined
      let tokens: AirtableTokens | undefined
      if (request.params.state_json) {
        if (request.params.state_json === "reset") {
          winston.info("State is reset, ignoring tokens", { webhookId: request.webhookId })
        } else {
          const parsedState = JSON.parse(request.params.state_json)
          if (parsedState.cid && parsedState.payload) {
            const stateJson = await this.oauthExtractTokensFromStateJson(request.params.state_json, request.webhookId)
            tokens = AirtableTokens.fromJson(stateJson)
            accessToken = tokens.access_token
            const encrypted = await this.oauthMaybeEncryptTokens(new AirtableTokens(
              tokens.refresh_token,
              accessToken,
              tokens.redirectUri,
            ), request.webhookId)
            state.data = typeof encrypted === "string" ? encrypted : JSON.stringify(encrypted)
          } else {
            // Keeping the literal old code to ensure no regressions for unencrypted payloads
            tokens = AirtableTokens.fromJson(parsedState)
            accessToken = tokens.access_token
            state.data = JSON.stringify({
              tokens: {
                refresh_token: tokens.refresh_token,
                access_token: accessToken,
              },
            })
          }
        }
      }

      try {
        if (!accessToken) {
          throw new Error("Missing access token")
        }
        await this.executeAirtable(request, records, accessToken)
      } catch {
        if (request.params.state_json && tokens) {
          const stateJson = await this.oauthExtractTokensFromStateJson(request.params.state_json, request.webhookId)
          const refreshResponse = await this.refreshTokens(stateJson.tokens.refresh_token)
          const refreshData = refreshResponse.data as Record<string, string>
          if (Object.keys(refreshData).length !== 0) {
            accessToken = refreshData.access_token
            const encrypted = await this.oauthMaybeEncryptTokens(new AirtableTokens(
              refreshData.refresh_token,
              accessToken,
              tokens.redirectUri,
            ), request.webhookId)
            state.data = typeof encrypted === "string" ? encrypted : JSON.stringify(encrypted)
          } else {
            delete state.data
          }
        }
        if (!accessToken) {
          throw new Error("Missing access token after refresh")
        }
        // Try again one more time
        await this.executeAirtable(request, records, accessToken)
      }
    } catch (e: any) {
      response.success = false
      response.message = e.message
    }
    response.state = state
    return new Hub.ActionResponse(response)
  }

  async checkBaseList(token: string) {
    return gaxios.request({
      method: "GET",
      url: "https://api.airtable.com/v0/meta/bases",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }).catch((_err) => {
      throw "Error listing bases, oauth credentials most likely expired."
    })
  }

  async form(request: Hub.ActionRequest) {
    // The form function handles the Airtable configuration form.
    // It attempts to list the user's bases using the existing tokens in request.params.state_json.
    // If listing succeeds, we return the base/table fields directly.
    // if listing fails (e.g., token expired), we try to auto-refresh the token.
    // If no tokens exist or refresh fails, it catches the error (in the outer catch block)
    // and generates an OAuth link with a PKCE code_verifier to allow the user to re-authenticate.
    const form = new Hub.ActionForm()
    try {
      let accessToken: string | undefined
      let tokens: AirtableTokens | undefined
      let isEncrypted = false
      if (request.params.state_json) {
        if (request.params.state_json === "reset") {
          winston.info("State is reset, ignoring tokens", { webhookId: request.webhookId })
        } else {
          const parsedState = JSON.parse(request.params.state_json)
          if (parsedState.cid && parsedState.payload) {
            isEncrypted = true
            const stateJson = await this.oauthExtractTokensFromStateJson(request.params.state_json, request.webhookId)
            tokens = AirtableTokens.fromJson(stateJson)
            accessToken = tokens.access_token
          } else {
            // Keeping the literal old code to ensure no regressions for unencrypted payloads
            tokens = AirtableTokens.fromJson(parsedState)
            accessToken = tokens.access_token
          }
        }
      }
      try {
        if (!accessToken) {
          throw new Error("Missing access token")
        }
        await this.checkBaseList(accessToken)
        if (form.state === undefined) {
          form.state = new ActionState()
          if (isEncrypted && tokens) {
            const encrypted = await this.oauthMaybeEncryptTokens(tokens, request.webhookId)
            const encryptedStr = typeof encrypted === "string" ? encrypted : JSON.stringify(encrypted)
            request.params.state_json = encryptedStr
            form.state.data = encryptedStr
          } else {
            // Keeping the literal old code to ensure no regressions for unencrypted payloads
            form.state.data = request.params.state_json
          }
        }
      } catch {
        // Assume the failure is due to Oauth failure,
        // refresh token and retry once.
        if (request.params.state_json && tokens) {
          const stateJson = await this.oauthExtractTokensFromStateJson(request.params.state_json, request.webhookId)
          const refreshResponse = await this.refreshTokens(stateJson.tokens.refresh_token)
          const refreshData = refreshResponse.data as Record<string, string>
          if (Object.keys(refreshData).length !== 0) {
            form.state = new ActionState()
            accessToken = refreshData.access_token
            const encrypted = await this.oauthMaybeEncryptTokens(new AirtableTokens(
              refreshData.refresh_token,
              accessToken,
              tokens.redirectUri,
            ), request.webhookId)
            form.state.data = typeof encrypted === "string" ? encrypted : JSON.stringify(encrypted)
          }
        }
        if (!accessToken) {
          throw new Error("Missing access token after refresh")
        }
        await this.checkBaseList(accessToken)
      }
      form.fields = [{
        label: "Airtable Base",
        name: "base",
        required: true,
        type: "string",
      }, {
        label: "Airtable Table",
        name: "table",
        required: true,
        type: "string",
      }]
    } catch (e) {
      // If no valid tokens exist (or refresh fail), we generate an OAuth link fallback.
      // We create a code_verifier (PKCE) and encrypt it in the state payload to secure the exchange.
      const codeVerifier = crypto.randomBytes(96).toString("base64url") // 128 characters

      const actionCrypto = new Hub.ActionCrypto()
      const jsonString = JSON.stringify({ stateurl: request.params.state_url, verifier: codeVerifier })
      const ciphertextBlob = await actionCrypto.encrypt(jsonString).catch((err: string) => {
        winston.error("Encryption not correctly configured")
        throw err
      })

      form.fields = [{
        label: "Login",
        name: "oauth",
        type: "oauth_link",
        oauth_url: `${process.env.ACTION_HUB_BASE_URL}/actions/${this.name}/oauth?state=${ciphertextBlob}`,
      }]
    }
    return form
  }

  // oauthCheck determines if the user is authenticated by verifying that request.params.state_json
  // contains valid (encrypted or unencrypted) token state.
  async oauthCheck(request: Hub.ActionRequest) {
    if (request.params.state_json) {
      if (request.params.state_json === "reset") {
        winston.info("State is reset, ignoring tokens", { webhookId: request.webhookId })
        return false
      }
      const parsedState = JSON.parse(request.params.state_json)
      if (parsedState.cid && parsedState.payload) {
        const stateJson = await this.oauthExtractTokensFromStateJson(request.params.state_json, request.webhookId)
        return !!stateJson
      } else {
        // Keeping the literal old code to ensure no regressions for unencrypted payloads
        const tokens = AirtableTokens.fromJson(parsedState)
        return !!tokens.access_token
      }
    }
    return false
  }

  async oauthFetchInfo(urlParams: { [p: string]: string }, redirectUri: string) {
    // oauthFetchInfo exchanges the authorization code for access and refresh tokens from Airtable.
    // We decrypt the state to retrieve the stateurl and code_verifier.
    const actionCrypto = new Hub.ActionCrypto()
    const plaintext = await actionCrypto.decrypt(urlParams.state).catch((err: string) => {
      winston.error("Encryption not correctly configured" + err)
      throw err
    })
    const payload = JSON.parse(plaintext)

    const dataString = qs.stringify({
      clientId: process.env.AIRTABLE_CLIENT_ID,
      grant_type: "authorization_code",
      code_verifier: payload.verifier,
      redirect_uri: redirectUri,
      code: urlParams.code,
    })
    const encodedCreds = Buffer.from(`${process.env.AIRTABLE_CLIENT_ID}:${process.env.AIRTABLE_CLIENT_SECRET}`)
      .toString("base64")
    const response = await gaxios.request({
      method: "POST",
      url: "https://www.airtable.com/oauth2/v1/token",
      headers: {
        "Authorization": `Basic ${encodedCreds}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      data: dataString,
    })
    // Pass back context to Looker
    if (response.status === 200) {
      const data: any = response.data
      // Successful token exchange. Return tokens to Looker via the stateurl callback.
      const tokenPayload = new AirtableTokens(data.refresh_token, data.access_token, redirectUri)
      // In this case we expect this function to return an encrypted token because AirTable is "enabled" for encryption.
      const payloadWithEncryptedToken = await this.oauthMaybeEncryptTokens(tokenPayload, undefined)
      await gaxios.request({
        url: payload.stateurl,
        method: "POST",
        data: payloadWithEncryptedToken,
      }).catch((_err) => { winston.error(_err.toString()) })
    } else {
      winston.warn("Oauth for Airtable unsuccessful")
      throw "OAuth did not work"
    }
  }

  async oauthUrl(redirectUri: string, encryptedState: string) {
    // oauthUrl constructs the authorization URL to redirect the user to Airtable's auth page.
    const clientId = process.env.AIRTABLE_CLIENT_ID ? process.env.AIRTABLE_CLIENT_ID : "must exist"

    const actionCrypto = new Hub.ActionCrypto()
    const plaintext = await actionCrypto.decrypt(Hub.stripCsrfNonce(encryptedState)).catch((err: string) => {
      winston.error("Encryption not correctly configured" + err)
      throw err
    })
    const payload = JSON.parse(plaintext)

    // prevents others from impersonating you
    const codeVerifier = payload.verifier// 128 characters
    const codeChallengeMethod = "S256"
    const codeChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier) // hash the code verifier with the sha256 algorithm
      .digest("base64") // base64 encode, needs to be transformed to base64url
      .replace(/=/g, "") // remove =
      .replace(/\+/g, "-") // replace + with -
      .replace(/\//g, "_") // replace / with _ now base64url encoded
    // build the authorization URL
    const authorizationUrl = new URL(`https://www.airtable.com/oauth2/v1/authorize`)
    authorizationUrl.searchParams.set("code_challenge", codeChallenge)
    authorizationUrl.searchParams.set("code_challenge_method", codeChallengeMethod)
    authorizationUrl.searchParams.set("state", encryptedState)
    authorizationUrl.searchParams.set("client_id", clientId)
    authorizationUrl.searchParams.set("redirect_uri", redirectUri)
    authorizationUrl.searchParams.set("response_type", "code")
    // your OAuth integration register with these scopes in the management page
    authorizationUrl.searchParams.set("scope", this.SCOPE)

    return authorizationUrl.toString()
  }

  private async airtableClientFromRequest(token: string) {
    return new airtable({ apiKey: token })
  }

  private async refreshTokens(refreshToken: string) {
    try {
      const dataString = qs.stringify({
        client_id: process.env.AIRTABLE_CLIENT_ID,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      })

      const encodedCreds = Buffer.from(`${process.env.AIRTABLE_CLIENT_ID}:${process.env.AIRTABLE_CLIENT_SECRET}`)
        .toString("base64")
      return await gaxios.request({
        method: "POST",
        url: "https://www.airtable.com/oauth2/v1/token",
        headers: {
          "Authorization": `Basic ${encodedCreds}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        data: dataString,
      })
    } catch (e) {
      let errorMessage = `Error with Airtable Access Token Refresh`
      if (e instanceof gaxios.GaxiosError) {
        errorMessage = errorMessage + ` returning http code ${e.code}`
      }
      winston.warn(errorMessage)
      return { data: {} }
    }
  }

  private async executeAirtable(request: Hub.ActionRequest, records: any, accessToken: string) {
    const airtableClient = await this.airtableClientFromRequest(accessToken)
    const base = airtableClient.base(request.formParams.base)
    const table = base(request.formParams.table)

    await Promise.all(records.map(async (record: any) => {
      return new Promise<void>((resolve, reject) => {
        table.create(record, (err: { message: string } | null, rec: any) => {
          if (err) {
            reject(err)
          } else {
            resolve(rec)
          }
        })
      })
    }))
  }

}

if (process.env.AIRTABLE_CLIENT_ID && process.env.AIRTABLE_CLIENT_SECRET) {
  Hub.addAction(new AirtableAction())
}
