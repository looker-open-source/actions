"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DomainValidator = void 0;
class DomainValidator {
    constructor(domainCSV) {
        this.allowedDomains = this.parseDomainCSV(domainCSV);
    }
    isValidEmailDomain(email) {
        if (this.hasValidDomains() === false) {
            return true;
        }
        if (/\s/.test(email)) {
            return false;
        }
        const parts = email.split("@");
        if (parts.length !== 2) {
            return false;
        }
        const [localPart, rawDomain] = parts;
        if (localPart.length === 0 || rawDomain.length === 0) {
            return false;
        }
        const emailDomain = rawDomain.toLowerCase();
        if (emailDomain.startsWith(".") || emailDomain.endsWith(".") || emailDomain.includes("..")) {
            return false;
        }
        for (const domain of this.allowedDomains) {
            if (emailDomain === domain) {
                return true;
            }
            if (!domain.startsWith(".") &&
                !domain.endsWith(".") &&
                !domain.includes("..") &&
                domain.includes(".") &&
                emailDomain.endsWith(`.${domain}`)) {
                return true;
            }
        }
        return false;
    }
    hasValidDomains() {
        return this.allowedDomains.length > 0;
    }
    parseDomainCSV(domainCSV) {
        // Minimal check to ensure that there is at least one non-whitespace character in the domain
        const domainRegex = /\S+/i;
        return domainCSV.split(",")
            .map((domain) => domain.trim().toLowerCase())
            .filter((domain) => {
            return domainRegex.test(domain);
        })
            .map((domain) => {
            return domain.startsWith("@") && domain.length > 1
                ? domain.slice(1)
                : domain;
        });
    }
}
exports.DomainValidator = DomainValidator;
