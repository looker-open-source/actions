import { expect } from "chai"
import { DomainValidator } from "./domain_validator"

describe("DomainValidator unit tests", () => {
  describe(".isValidEmailDomain", () => {
    it("returns true if an email address has a domain in the list", () => {
      expect(new DomainValidator("bar.com").isValidEmailDomain("foo@bar.com")).to.be.true
    })

    it("returns true if an email address has a domain in a list with multiple entries", () => {
      expect(new DomainValidator("baz.com,bar.com,foo.com").isValidEmailDomain("foo@bar.com")).to.be.true
    })

    it("returns true if domain list is empty", () => {
      expect(new DomainValidator("").isValidEmailDomain("foo@bar.com")).to.be.true
    })

    it("returns true if domain list is empty with multiple rows", () => {
      expect(new DomainValidator(",  , ").isValidEmailDomain("foo@bar.com")).to.be.true
    })

    it("ignores whitespace and empty rows in domain csv string", () => {
      expect(new DomainValidator("baz.com,  bar.com  ,, ,").isValidEmailDomain("foo@bar.com")).to.be.true
      expect(new DomainValidator("baz.com,  bar.com  ,, ,").isValidEmailDomain("foo@foo.com")).to.be.false
    })

    it("returns false if an email domain is not in the list", () => {
      expect(new DomainValidator("baz.com,bar.com").isValidEmailDomain("foo@foo.com")).to.be.false
      expect(new DomainValidator("foo.com,baz.com").isValidEmailDomain("foo.com@bar.com")).to.be.false
    })

    it("does not support regex", () => {
      expect(new DomainValidator("bar.+").isValidEmailDomain("foo@bar.com")).to.be.false
    })

    it("rejects lookalike domains that do not match on a domain boundary", () => {
      expect(new DomainValidator("example.com").isValidEmailDomain("attacker@badexample.com")).to.be.false
      expect(new DomainValidator("bar.com").isValidEmailDomain("foo@not-bar.com")).to.be.false
      expect(new DomainValidator("bar.com").isValidEmailDomain("foo@bar.com.evil.com")).to.be.false
    })

    it("rejects single-label allowlist entries for subdomain matching", () => {
      expect(new DomainValidator("com").isValidEmailDomain("attacker@evil.com")).to.be.false
    })

    it("allows valid subdomains on a dot boundary and rejects malformed dot sequences", () => {
      expect(new DomainValidator("example.com").isValidEmailDomain("user@sub.example.com")).to.be.true
      expect(new DomainValidator("example.com").isValidEmailDomain("user@a.b.example.com")).to.be.true
      expect(new DomainValidator("example.com").isValidEmailDomain("user@.example.com")).to.be.false
      expect(new DomainValidator("example.com").isValidEmailDomain("user@sub..example.com")).to.be.false
      expect(new DomainValidator("example.com").isValidEmailDomain("user@example.com.")).to.be.false
    })

    it("matches domains case-insensitively", () => {
      expect(new DomainValidator("bar.com").isValidEmailDomain("foo@BAR.COM")).to.be.true
      expect(new DomainValidator("Bar.COM").isValidEmailDomain("foo@bar.com")).to.be.true
      expect(new DomainValidator("Bar.COM").isValidEmailDomain("foo@SUB.BAR.COM")).to.be.true
    })

    it("normalizes a single leading @ and fails closed on malformed prefixes", () => {
      expect(new DomainValidator("@bar.com").isValidEmailDomain("foo@bar.com")).to.be.true
      expect(new DomainValidator("@bar.com").isValidEmailDomain("foo@sub.bar.com")).to.be.true
      expect(new DomainValidator("@bar.com").isValidEmailDomain("foo@badbar.com")).to.be.false
      expect(new DomainValidator("@").isValidEmailDomain("foo@bar.com")).to.be.false
      expect(new DomainValidator("@@bar.com").isValidEmailDomain("foo@bar.com")).to.be.false
      expect(new DomainValidator(".bar.com").isValidEmailDomain("foo@bar.com")).to.be.false
      expect(new DomainValidator(".bar.com").isValidEmailDomain("foo@sub.bar.com")).to.be.false
      expect(new DomainValidator("@.bar.com").isValidEmailDomain("foo@sub.bar.com")).to.be.false
    })

    it("rejects malformed or sentinel email values", () => {
      expect(new DomainValidator("example.com").isValidEmailDomain("")).to.be.false
      expect(new DomainValidator("example.com").isValidEmailDomain("example.com")).to.be.false
      expect(new DomainValidator("INVALID").isValidEmailDomain("INVALID")).to.be.false
      expect(new DomainValidator("example.com").isValidEmailDomain("@example.com")).to.be.false
      expect(new DomainValidator("example.com").isValidEmailDomain("user@")).to.be.false
      expect(new DomainValidator("example.com").isValidEmailDomain("user@evil.com@example.com")).to.be.false
      expect(new DomainValidator("example.com").isValidEmailDomain(" @example.com")).to.be.false
      expect(new DomainValidator("example.com").isValidEmailDomain("user@example.com ")).to.be.false
      expect(new DomainValidator("example.com").isValidEmailDomain("user@ example.com")).to.be.false
    })
  })

  describe(".hasValidDomains", () => {
    it("returns true if initialized with csv of non-whitespace characters", () => {
      expect(new DomainValidator("baz.com,bar.com, foo.com,   , , foo.net ").hasValidDomains()).to.be.true
    })

    it("returns true for a bare @ entry so validation fails closed", () => {
      expect(new DomainValidator("@").hasValidDomains()).to.be.true
    })

    it("returns false if initialized with csv of whitespace characters", () => {
      expect(new DomainValidator("").hasValidDomains()).to.be.false
      expect(new DomainValidator("  , ,,, , , , ,,,,     ").hasValidDomains()).to.be.false
    })
  })
})
