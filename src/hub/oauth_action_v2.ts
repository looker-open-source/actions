import {Action, RouteBuilder} from "./action"
import { ActionRequest } from "./action_request"
import {EncryptedPayload} from "./encrypted_payload"
import { TokenPayload } from "./token_payload"

export abstract class OAuthActionV2 extends Action {

  /**
   * Indicates whether this OAuth action utilizes double-submit cookie/nonce
   * validation for enhanced CSRF protection. Enabled by default for every OAuth
   * action; when enabled, the state passed to oauthUrl is "<nonce>.<state>"
   * (use stripCsrfNonce before decrypting it).
   */
  usesCsrfProtection = true

  abstract oauthCheck(request: ActionRequest): Promise<boolean>
  abstract oauthUrl(redirectUri: string, encryptedState: string): Promise<string>
  abstract oauthHandleRedirect(urlParams: { [key: string]: string }, redirectUri: string): Promise<string>
  abstract oauthFetchAccessToken(request: ActionRequest): Promise<EncryptedPayload | TokenPayload>

  asJson(router: RouteBuilder, request: ActionRequest): any {
    const json = super.asJson(router, request)
    json.uses_oauth = true
    json.token_url = router.tokenUrl(this)
    return json
  }
}

export function isOauthActionV2(action: Action): boolean {
  return action instanceof OAuthActionV2
}
