import * as b64 from "base64-url"
import { expect } from "chai"
import * as gaxios from "gaxios"
import { google } from "googleapis"
import * as sinon from "sinon"
import * as Hub from "../../../hub"
import { GoogleOAuthHelper } from "../common/oauth_helper"
import { GoogleAdsCustomerMatch } from "./customer_match"

const testOAuthClientId = "test_oauth_client_id"
const testOAuthClientSecret = "test_oauth_client_secret"
const testAdsDeveloperToken = "test_ads_developer_token"
const testClientCid = "test_client_cid"

const action = new GoogleAdsCustomerMatch(
  testOAuthClientId,
  testOAuthClientSecret,
  testAdsDeveloperToken,
)

describe(`${action.constructor.name} class`, () => {
  // Use a sandbox to avoid interaction with other test files
  const adsSinonSandbox = sinon.createSandbox()

  beforeEach(() => {
    adsSinonSandbox.stub(Hub.ActionCrypto.prototype, "encrypt").callsFake( async (s: string) => b64.encode(s) )
    adsSinonSandbox.stub(Hub.ActionCrypto.prototype, "decrypt").callsFake( async (s: string) => b64.decode(s) )
  })

  afterEach(() => {
    adsSinonSandbox.reset()
    adsSinonSandbox.restore()
  })

  describe("action properties", () => {
    it("hasForm", () => {
      expect(action.hasForm).to.be.true
    })

    it("name", () => {
      expect(action.name).to.equal("google_ads_customer_match")
    })

    it("label", () => {
      expect(action.label).to.equal("Google Ads Customer Match")
    })

    it("iconName", () => {
      expect(action.iconName).to.equal("google/ads/google_ads_icon.svg")
    })

    it("description", () => {
      expect(action.description).to.equal("Upload data to Google Ads Customer Match.")
    })

    it("supportedActionTypes", () => {
      expect(action.supportedActionTypes).to.deep.equal(["query"])
    })

    it("supportedFormats", () => {
      expect(action.supportedFormats).to.deep.equal(["json_label"])
    })

    it("supportedFormattings", () => {
      expect(action.supportedFormattings).to.deep.equal(["unformatted"])
    })

    it("supportedVisualizationFormattings", () => {
      expect(action.supportedVisualizationFormattings).to.deep.equal(["noapply"])
    })

    it("supportedDownloadSettings", () => {
      expect(action.supportedDownloadSettings).to.deep.equal(["url"])
    })

    it("usesStreaming", () => {
      expect(action.usesStreaming).to.be.true
    })

    it("requiredFields", () => {
      expect(action.requiredFields).to.be.empty
    })

    it("params", () => {
      expect(action.params).to.be.empty
    })

    it("redirectURI", () => {
      const url = `${process.env.ACTION_HUB_BASE_URL}/actions/google_ads_customer_match/oauth_redirect`
      expect(action.redirectUri).to.equal(url)
    })

    it("developerToken", () => {
      expect(action.developerToken).to.equal(testAdsDeveloperToken)
    })

    it("oauthClientId", () => {
      expect(action.oauthClientId).to.equal(testOAuthClientId)
    })

    it("oauthClientSecret", () => {
      expect(action.oauthClientSecret).to.equal(testOAuthClientSecret)
    })

    it("oauthScopes", () => {
      expect(action.oauthScopes).to.deep.equal(["https://www.googleapis.com/auth/adwords"])
    })

    it("oauthHelper", () => {
      expect(action.oauthHelper).to.be.an.instanceOf(GoogleOAuthHelper)
    })
  })

  describe("execute endpoint", () => {
    describe("oauth token checks", () => {

      const tests = [
        {name: "no user state"},
        {name: "no tokens", state: {redirect: "redirect is present"}},
        {name: "no redirect", state: {tokens: {access_token: "access", refresh_token: "refresh"}}},
      ]

      for (const test of tests) {
        it(`returns an error response if there is ${test.name}`, async () => {
          const request = makeBaseRequest()
          if (!test.state) {
            delete request.params.state_json
          } else {
            request.params.state_json = JSON.stringify(test.state)
          }

          const expectedResponse = makeErrorResponse({
            message: "MissingAuthError: User state was missing or did not contain oauth tokens & redirect",
          })

          const actualResponse = await action.validateAndExecute(request)
          expect(actualResponse).to.deep.equal(expectedResponse)
        })
      }
    })

    describe("Google Ads API error handling", () => {
      let gaxiosStub: sinon.SinonStub

      beforeEach(() => {
        gaxiosStub = adsSinonSandbox.stub(gaxios, "request")
      })

      it("customizes the error message for EU_POLITICAL_ADVERTISING_DECLARATION_REQUIRED", async () => {
        const request = makeBaseRequest()
        const state = JSON.parse(request.params.state_json!)
        state.tokens.expiry_date = Date.now() + 24 * 60 * 60 * 1000
        request.params.state_json = JSON.stringify(state)
        request.formParams.loginCid = "123456789"
        request.formParams.createOrAppend = "create"
        request.formParams.newListName = "Test List"

        const euPoliticalAdError = new Error("Request failed with status code 400") as any
        euPoliticalAdError.response = {
          status: 400,
          data: {
            error: {
              code: 400,
              message: "Request contains an invalid argument.",
              details: [
                {
                  errors: [
                    {
                      errorCode: {
                        mutateError: "EU_POLITICAL_ADVERTISING_DECLARATION_REQUIRED",
                      },
                      message: "EU political advertising declaration is required.",
                    },
                  ],
                },
              ],
            },
          },
        }

        gaxiosStub.rejects(euPoliticalAdError)

        const expectedMessage = "Action required: To use Customer Match for EU political advertising, " +
          "you must first complete the identity verification and " +
          "declare your intent in the Google Ads UI. " +
          "See: https://developers.google.com/google-ads/api/docs/api-policy/eu-par"

        const response = await action.validateAndExecute(request)
        expect(response.success).to.be.false
        expect(response.message).to.include(expectedMessage)
      })
    })
  })

  describe("oauth interface", () => {
    describe("oauthUrl", () => {
      it("generates the correct Google login URL", async () => {
        const expectedUrl =
          "https://accounts.google.com/o/oauth2/v2/auth" +
          "?access_type=offline" +
          "&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fadwords" +
          "&prompt=consent" +
          "&state=not-actually-encrypted-payload-used-for-test" +
          "&response_type=code" +
          "&client_id=test_oauth_client_id" +
          `&redirect_uri=https%3A%2F%2Faction-hub.looker.test%2Factions%2F${action.name}%2Foauth_redirect`

        const actualUrl = await action.oauthUrl(
          `https://action-hub.looker.test/actions/${action.name}/oauth_redirect`,
          "not-actually-encrypted-payload-used-for-test",
        )

        expect(actualUrl).to.equal(expectedUrl)
      })
    })

    describe("oauthFetchInfo", () => {
      let oauthClientStub: sinon.SinonStub
      let gaxiosStub: sinon.SinonStub

      beforeEach(() => {
        oauthClientStub = adsSinonSandbox.stub(google.auth, "OAuth2")
        gaxiosStub = adsSinonSandbox.stub(gaxios, "request")
      })

      it("correctly handles redirect from authorization server", async () => {
        const stateUrl = "https://a-looker-instance.looker.test/action_hub_state/asdfasdfasdfasdf"
        const encryptedPayload = b64.encode(JSON.stringify({stateUrl})) // based on how we stubbed ActionCrypto.encrypt

        const redirectUri = `https://action-hub.looker.test/actions/${action.name}/oauth_redirect`
        const oauthCode = "stringLikeAnOAuthCodeThatWouldBeSentByGoogle"
        const stubTokens = {
          access_token: "anAccessTokenWooh",
          refresh_token: "theRefreshTokenYeah",
        }

        const getTokenStub = sinon.fake.resolves({tokens: stubTokens})

        oauthClientStub.returns({getToken: getTokenStub})
        gaxiosStub.resolves("<action doesn't do anything with this post response>")

        const expectedPostArgs = {
          method: "POST",
          url: stateUrl,
          data: { tokens: stubTokens, redirect: redirectUri },
        }

        await action.oauthFetchInfo({code: oauthCode, state: encryptedPayload}, redirectUri)

        expect(oauthClientStub.calledOnce).to.be.true
        expect(oauthClientStub.getCall(0).args).to.deep.equal([
          "test_oauth_client_id",
          "test_oauth_client_secret",
          redirectUri,
        ])

        expect(getTokenStub.calledOnce).to.be.true
        expect(getTokenStub.getCall(0).args[0]).to.equal(oauthCode)

        expect(gaxiosStub.calledOnce).to.be.true
        expect(gaxiosStub.getCall(0).args[0]).to.deep.equal(expectedPostArgs)
      })

      it("does not send state to Looker when the token response has no refresh token", async () => {
        const stateUrl = "https://a-looker-instance.looker.test/action_hub_state/asdfasdfasdfasdf"
        const encryptedPayload = b64.encode(JSON.stringify({stateUrl})) // based on how we stubbed ActionCrypto.encrypt
        const redirectUri = `https://action-hub.looker.test/actions/${action.name}/oauth_redirect`

        // A silent (prompt=none) grant returns an access token but no refresh token.
        const getTokenStub = sinon.fake.resolves({tokens: {access_token: "silentlyIssuedAccessToken"}})
        oauthClientStub.returns({getToken: getTokenStub})
        gaxiosStub.resolves("<unused>")

        let caught: any
        try {
          await action.oauthFetchInfo({code: "code", state: encryptedPayload}, redirectUri)
        } catch (e) {
          caught = e
        }
        expect(caught).to.be.instanceOf(Error)
        expect(caught.message).to.equal("OAuth response is missing a refresh token")
        expect(gaxiosStub.called).to.be.false
      })

      // TODO: test for Looker's whacky HTTP response codes
    })

    describe("oauthCheck", () => {
      it("returns false if there is no state_json in the request", async () => {
        const request = new Hub.ActionRequest()
        request.params = {}
        const result = await action.oauthCheck(request)
        expect(result).to.be.false
      })
    })
    describe("state_url parsing bug reproduction", () => {
      it("fails to pass stateUrl into payload if state_url is mapped to the root of JSON request", async () => {
        // Looker Action API states state_url is generated per form request and sent inside the body root
        const jsonPayload = {
          type: "form",
          webhookId: "test_webhook_id",
          state_url: "https://looker.example.com/state_url_endpoint",
          data: {
             clientCid: testClientCid,
          },
        } as any

        // This simulates action_request.ts mapping the JSON data
        const request = Hub.ActionRequest.fromJSON(jsonPayload)

        // This simulates the OAuthHelper generating the login form payload
        const form = await action.oauthHelper.makeLoginForm(request)
        const authUrl = (form.fields[0] as any).oauth_url

        // The URL looks like BASE_URL/actions/action_name/oauth?state=ENCRYPTED_PAYLOAD
        const urlParams = new URLSearchParams(authUrl.split("?")[1])
        const encrypted = urlParams.get("state")!

        // Inside actionCrypto, our test mock encodes as base64 instead of actual encrypt
        const decrypted = b64.decode(encrypted)
        const payload = JSON.parse(decrypted)

        expect(payload.stateUrl).to.equal("https://looker.example.com/state_url_endpoint")
      })
    })

    describe("form generation with empty search stream results", () => {
      let gaxiosStub: sinon.SinonStub

      beforeEach(() => {
        gaxiosStub = adsSinonSandbox.stub(gaxios, "request")
      })

      it("handles undefined results array when searching client customers in getTargetCidOptions", async () => {
        const request = makeBaseRequest()
        const state = JSON.parse(request.params.state_json!)
        state.tokens.expiry_date = Date.now() + 24 * 60 * 60 * 1000
        request.params.state_json = JSON.stringify(state)
        request.formParams = {
          loginCid: "123456789",
        }

        gaxiosStub.callsFake(async (options: any) => {
          if (options.url === "customers:listAccessibleCustomers") {
            return {
              data: [
                {
                  resourceNames: ["customers/123456789"],
                },
              ],
            }
          }
          if (options.url.includes("customers/123456789/googleAds:searchStream")) {
            // Simulate response with no results array (undefined)
            return {
              data: [{}],
            }
          }
          return { data: [] }
        })

        const form = await action.form(request)
        expect(form).to.be.an.instanceOf(Hub.ActionForm)
        expect(form.fields).to.be.an("array")
      })

      it("handles undefined results array when searching open user lists in getUserListOptions", async () => {
        const request = makeBaseRequest()
        const state = JSON.parse(request.params.state_json!)
        state.tokens.expiry_date = Date.now() + 24 * 60 * 60 * 1000
        request.params.state_json = JSON.stringify(state)
        request.formParams = {
          loginCid: "123456789",
          createOrAppend: "append",
          mobileDevice: "no",
        }

        gaxiosStub.callsFake(async (options: any) => {
          if (options.url === "customers:listAccessibleCustomers") {
            return {
              data: [
                {
                  resourceNames: ["customers/123456789"],
                },
              ],
            }
          }
          if (options.url.includes("customers/123456789/googleAds:searchStream")) {
            // Search client customers query
            if (options.data && options.data.query && options.data.query.includes("FROM customer_client")) {
              return {
                data: [
                  {
                    results: [
                      {
                        customerClient: {
                          id: "123456789",
                          descriptiveName: "Test Customer Account",
                          manager: false,
                        },
                      },
                    ],
                  },
                ],
              }
            }
            // Search user list query with no results array (undefined)
            if (options.data && options.data.query && options.data.query.includes("FROM user_list")) {
              return {
                data: [{}],
              }
            }
          }
          return { data: [] }
        })

        const form = await action.form(request)
        expect(form).to.be.an.instanceOf(Hub.ActionForm)
        const lastField = form.fields[form.fields.length - 1]
        expect(lastField.name).to.equal("noAvalaibleLists")
      })
    })
  })
})

function makeBaseRequest(optsArg?: any) {
  const defaultOpts = {
    createNewList: false,
    doHashing: true,
  }
  const opts = Object.assign(defaultOpts, optsArg)
  const baseReq = new Hub.ActionRequest()
  baseReq.type = Hub.ActionType.Query

  if (opts.createNewList) {
    baseReq.formParams = {
      userListResourceName: "Create new list...",
      newListName: "New List Name from test suite",
      newListDescription: "New List Description from test suite",
    }
  } else {
    baseReq.formParams = {
      userListResourceName: "existingListNameForTest",
    }
  }

  baseReq.formParams.doHashing = opts.doHashing ? "yes" : "no"

  const lookerData = [
    {"User Email": "aaa@example.com"},
    {"User Email": "bbb@example.com"},
    {"User Email": "ccc@example.com"},
  ]
  const attachmentData = Buffer.from(JSON.stringify(lookerData))

  baseReq.attachment = {dataBuffer: attachmentData, fileExtension: "json_label"}

  baseReq.params = {
    clientCid: testClientCid,
    state_url: "https://action-hub.looker.test/action_hub_state/asdfasdfasdfasdf",
    state_json: JSON.stringify({
      tokens: {access_token: "accesstoken", refresh_token: "refreshtoken"},
      redirect: "redirecturl",
    }),
  }

  return baseReq
}

function makeErrorResponse(optsArg?: {withReset?: boolean, message?: string}) {
  const defaultOpts = {
    withReset: true,
  }
  const opts = Object.assign(defaultOpts, optsArg)

  const resp = new Hub.ActionResponse()
  resp.success = false

  if (opts.withReset) {
    resp.state = new Hub.ActionState()
    resp.state.data = "reset"
  }

  if (opts.message) {
    resp.message = opts.message
  }

  return resp
}
