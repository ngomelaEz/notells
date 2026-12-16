let serviceToken = null;
let serviceTokenExpiresAt = 0;

export function setServiceToken(token, expiresIn = 900) {
  serviceToken = typeof token === "string" && token ? token : null;
  const seconds = Number(expiresIn) > 0 ? Number(expiresIn) : 900;
  serviceTokenExpiresAt = serviceToken ? Date.now() + seconds * 1000 : 0;
}

export function getServiceToken() {
  if (!serviceToken || Date.now() >= serviceTokenExpiresAt - 30000) return null;
  return serviceToken;
}

export function clearServiceToken() {
  serviceToken = null;
  serviceTokenExpiresAt = 0;
}
