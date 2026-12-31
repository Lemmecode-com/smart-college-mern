const EMAIL_LOCAL_PART_REGEX =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const EMAIL_DOMAIN_LABEL_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const EMAIL_TLD_REGEX = /^(?:[A-Za-z]{2,}|xn--[A-Za-z0-9-]{2,})$/;

/**
 * Validate email format strictly: rejects consecutive dots (".."),
 * leading/trailing dots in local-part or domain, invalid domain labels, and bad TLDs.
 */
export function isValidEmail(email) {
  if (typeof email !== "string") return false;
  const value = email.trim();
  if (!value || value.length > 254 || value.includes("..")) {
    return false;
  }

  const parts = value.split("@");
  if (parts.length !== 2) {
    return false;
  }

  const [local, domain] = parts;
  if (!local || local.length > 64 || !EMAIL_LOCAL_PART_REGEX.test(local)) {
    return false;
  }

  if (!domain || domain.length > 253) {
    return false;
  }

  const domainLabels = domain.split(".");
  if (domainLabels.length < 2) {
    return false;
  }

  if (!domainLabels.every((label) => EMAIL_DOMAIN_LABEL_REGEX.test(label))) {
    return false;
  }

  return EMAIL_TLD_REGEX.test(domainLabels[domainLabels.length - 1]);
}
