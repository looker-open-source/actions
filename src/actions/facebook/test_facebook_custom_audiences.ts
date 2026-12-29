import * as b64 from "base64-url"
import { expect } from "chai"
import * as gaxios from "gaxios"
import * as sinon from "sinon"
import * as Hub from "../../hub"
import { FacebookCustomAudiencesAction } from "./facebook_custom_audiences"
import FacebookCustomAudiencesApi, { API_BASE_URL, API_VERSION } from "./lib/api"

const testOAuthClientId = "test_oauth_client_id"
const testOAuthClientSecret = "test_oauth_client_secret"
const testClientCid = "test_client_cid"

const action = new FacebookCustomAudiencesAction(
  testOAuthClientId,
  testOAuthClientSecret,
)
action.executeInOwnProcess = false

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
      expect(action.name).to.equal("facebook_custom_audiences")
    })

    it("label", () => {
      expect(action.label).to.equal("Facebook Custom Audiences")
    })

    it("iconName", () => {
      expect(action.iconName).to.equal("facebook/facebook_ads_icon.png")
    })

    it("description", () => {
      expect(action.description).to.equal("Upload data to Facebook Ads Custom Audiences from Customer List")
    })

    it("supportedActionTypes", () => {
      expect(action.supportedActionTypes).to.deep.equal(["query"])
    })

    it("supportedFormats", () => {
      expect(action.supportedFormats).to.deep.equal(["json_detail_lite_stream"])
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

    it("oauthClientId", () => {
      expect(action.oauthClientId).to.equal(testOAuthClientId)
    })

    it("oauthClientSecret", () => {
      expect(action.oauthClientSecret).to.equal(testOAuthClientSecret)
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
            message: "Failed to execute Facebook Custom Audiences due to missing authentication credentials." +
            " No data sent to Facebook. Please try again or contact support",
          })

          const actualResponse = await action.validateAndExecute(request)
          expect(actualResponse).to.deep.equal(expectedResponse)
        })
      }
    })
  })

  describe("oauth interface", () => {
    describe("oauthUrl", () => {
      it("generates the correct Google login URL", async () => {
        const expectedUrl =
        `https://www.facebook.com/${API_VERSION}/dialog/oauth?` +
        "client_id=test_oauth_client_id" +
        `&redirect_uri=https%3A%2F%2Faction-hub.looker.test%2Factions%2F${action.name}%2Foauth_redirect` +
        "&state=not-actually-encrypted-payload-used-for-test" +
        "&scope=ads_management%2Cbusiness_management"

        const actualUrl = await action.oauthUrl(
          `https://action-hub.looker.test/actions/${action.name}/oauth_redirect`,
          "not-actually-encrypted-payload-used-for-test",
        )

        expect(actualUrl).to.equal(expectedUrl)
      })
    })

    describe("oauthFetchInfo", () => {
      let gaxiosStub: sinon.SinonStub

      beforeEach(() => {
        gaxiosStub = adsSinonSandbox.stub(gaxios, "request")
      })

      it("correctly handles redirect from authorization server", async () => {
        const stateUrl = "https://a-looker-instance.looker.test/action_hub_state/asdfasdfasdfasdf"
        const encryptedPayload = b64.encode(JSON.stringify({stateUrl})) // based on how we stubbed ActionCrypto.encrypt

        const redirectUri = `https://action-hub.looker.test/actions/${action.name}/oauth_redirect`
        const oauthCode = "stringLikeAnOAuthCodeThatWouldBeSentByGoogle"
        const stubTokens = {
          longLivedToken: "anAccessTokenWooh",
        }

        gaxiosStub.resolves({ data: { access_token: stubTokens.longLivedToken } })

        const expectedGetArgs = {
            method: "GET",
            url: `https://graph.facebook.com/${API_VERSION}/oauth/access_token?client_id=${testOAuthClientId}` +
            `&redirect_uri=${redirectUri}&client_secret=${testOAuthClientSecret}&code=${oauthCode}`,
          }

        const expectedPostArgs = {
          method: "POST",
          url: stateUrl,
          data: { tokens: stubTokens, redirect: redirectUri },
        }

        await action.oauthFetchInfo({code: oauthCode, state: encryptedPayload}, redirectUri)

        expect(gaxiosStub.getCall(0).args[0]).to.deep.equal(expectedGetArgs)

        expect(gaxiosStub).to.be.calledTwice
        expect(gaxiosStub.getCall(1).args[0]).to.deep.equal(expectedPostArgs)
      })
    })

  })

  describe("form pagination", () => {
    let gaxiosStub: sinon.SinonStub

    beforeEach(() => {
      gaxiosStub = adsSinonSandbox.stub(gaxios, "request")
    })

    it("paginates ad accounts and custom audiences when Graph API returns a newer version in paging.next", async () => {
      const validToken = "valid_long_lived_token"
      const request = makeBaseRequest({ listAction: "update_audience" })
      request.formParams.choose_ad_account = "999888777"
      request.params.state_json = JSON.stringify({
        tokens: { longLivedToken: validToken },
        redirect: "https://action-hub.looker.test/actions/facebook_custom_audiences/oauth_redirect",
      })

      // 0: oauthCheck (/me)
      gaxiosStub.onCall(0).resolves({ data: { id: "12345" } })
      // 1: getAdAccounts page 1 -> paging.next has v25.0 and leading access_token
      gaxiosStub.onCall(1).resolves({
        data: {
          data: [{ name: "Zeta Account", account_id: "999888777", id: "act_999888777" }],
          paging: {
            next: "https://graph.facebook.com/v25.0/12345/adaccounts" +
              "?access_token=stale_url_token&fields=name,account_id&limit=25&after=cursor_acc_1",
          },
        },
      })
      // 2: getAdAccounts page 2 -> final page
      gaxiosStub.onCall(2).resolves({
        data: {
          data: [{ name: "Alpha Account", account_id: "111222333", id: "act_111222333" }],
        },
      })
      // 3: getCustomAudiences page 1 -> paging.next has v25.0 and trailing access_token (no trailing &)
      gaxiosStub.onCall(3).resolves({
        data: {
          data: [{ name: "VIP Customers", id: "aud_2" }],
          paging: {
            next: "https://graph.facebook.com/v25.0/act_999888777/customaudiences" +
              "?fields=name&limit=25&after=cursor_aud_1&access_token=trailing_url_token",
          },
        },
      })
      // 4: getCustomAudiences page 2 -> final page
      gaxiosStub.onCall(4).resolves({
        data: {
          data: [{ name: "Active Shoppers", id: "aud_1" }],
        },
      })

      const form = await action.validateAndFetchForm(request)

      expect(gaxiosStub.callCount).to.equal(5)
      expect(gaxiosStub.getCall(2).args[0]).to.deep.equal({
        method: "GET",
        url: `12345/adaccounts?fields=name%2Caccount_id&limit=25&after=cursor_acc_1&access_token=${validToken}`,
        data: undefined,
        baseURL: API_BASE_URL,
      })
      expect(gaxiosStub.getCall(4).args[0]).to.deep.equal({
        method: "GET",
        url: `act_999888777/customaudiences?fields=name&limit=25&after=cursor_aud_1&access_token=${validToken}`,
        data: undefined,
        baseURL: API_BASE_URL,
      })

      expect(form.state).to.be.undefined
      const adAccountField = form.fields.find((f) => f.name === "choose_ad_account")
      if (!adAccountField || adAccountField.type !== "select") {
        throw new Error("Expected choose_ad_account select field")
      }
      expect(adAccountField.options).to.deep.equal([
        { name: "111222333", label: "Alpha Account" },
        { name: "999888777", label: "Zeta Account" },
      ])
      const audienceField = form.fields.find((f) => f.name === "choose_custom_audience")
      if (!audienceField || audienceField.type !== "select") {
        throw new Error("Expected choose_custom_audience select field")
      }
      expect(audienceField.options).to.deep.equal([
        { name: "aud_1", label: "Active Shoppers" },
        { name: "aud_2", label: "VIP Customers" },
      ])
    })

    it("rejects pagination URLs pointing to an unexpected origin without leaking accessToken", async () => {
      const api = new FacebookCustomAudiencesApi("secret_access_token")
      gaxiosStub.onCall(0).resolves({
        data: {
          data: [{ name: "Audience 1", id: "aud_1" }],
          paging: {
            next: "https://evil.example.com/v25.0/act_123/customaudiences?after=cursor_1",
          },
        },
      })

      let caughtError: Error | undefined
      try {
        await api.getCustomAudiences("123")
      } catch (err: any) {
        caughtError = err
      }
      expect(caughtError).to.be.instanceOf(Error)
      expect(caughtError!.message).to.equal(
        "Unexpected origin in pagination URL: https://evil.example.com",
      )
      expect(gaxiosStub).to.be.calledOnce
    })

    it("throws a descriptive error when a paginated Graph API call fails", async () => {
      const api = new FacebookCustomAudiencesApi("secret_access_token")
      gaxiosStub.onCall(0).rejects(new Error("400 Bad Request"))

      let caughtError: Error | undefined
      try {
        await api.getCustomAudiences("123")
      } catch (err: any) {
        caughtError = err
      }
      expect(caughtError).to.be.instanceOf(Error)
      expect(caughtError!.message).to.equal(
        "Failed to fetch paged results for act_123/customaudiences?fields=name",
      )
    })
  })
})

function makeBaseRequest(optsArg?: any) {
  const defaultOpts = {
    listAction: "create_audience",
    doHashing: true,
  }
  const opts = Object.assign(defaultOpts, optsArg)
  const baseReq = new Hub.ActionRequest()
  baseReq.type = Hub.ActionType.Query

  if (opts.listAction === "create_audience") {
    baseReq.formParams = {
      choose_create_update_replace: "create_audience",
      create_audience_name: "New List Name from test suite",
      create_audience_description: "New List Description from test suite",
    }
  } else if (opts.listAction === "update_audience") {
    baseReq.formParams = {
      choose_create_update_replace: "update_audience",
    }
  } else if (opts.listAction === "replace_audience") {
    baseReq.formParams = {
      choose_create_update_replace: "replace_audience",
    }
  }

  baseReq.formParams.should_hash = opts.doHashing ? "do_hashing" : "do_no_hashing"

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
  // Trivial comment to trigger CI run

  if (opts.withReset) {
    resp.state = new Hub.ActionState()
    resp.state.data = "reset"
  }

  if (opts.message) {
    resp.message = opts.message
  }

  return resp
}
