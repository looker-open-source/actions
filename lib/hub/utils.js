"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.truncateString = truncateString;
exports.formatToFileExtension = formatToFileExtension;
exports.stripCsrfNonce = stripCsrfNonce;
function truncateString(s, limit, split = "\n") {
    if (s.length > limit) {
        // truncate to max limit characters
        s = s.substring(0, limit);
        // re-trim if we are in the middle of a line
        if (s.lastIndexOf(split) > 0) {
            s = s.substring(0, Math.min(s.length, s.lastIndexOf(split) + 1));
        }
    }
    return s;
}
function formatToFileExtension(format) {
    const JSON_LIKE = ["json", "json_label", "inline_json", "json_detail"];
    if (JSON_LIKE.indexOf(format) !== -1) {
        return "json";
    }
    else {
        return format;
    }
}
/**
 * With CSRF protection enabled, the hub prefixes the OAuth state passed to
 * oauthUrl with "<nonce>.". Encrypted states never contain ".", so everything
 * after the first "." is the original state. States without a prefix are
 * returned unchanged.
 */
function stripCsrfNonce(state) {
    const i = state.indexOf(".");
    return i === -1 ? state : state.substring(i + 1);
}
