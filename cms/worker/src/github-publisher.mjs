import {
  applyContentUpdate,
  parseDataModule,
  serializeDataModule,
  validateProjectId
} from "./content-editor.mjs";

const API = "https://api.github.com";
const REPOSITORY = "ustzyix/ustzyix.github.io";
const SNAPSHOT_CACHE_TTL_MS = 15_000;
let cachedInstallationToken = "";
let cachedInstallationTokenExpiresAt = 0;
let installationTokenPromise = null;
let cachedSnapshot = null;
let cachedSnapshotAt = 0;

const API_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "ustzyix-content-studio"
};

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeContent(value) {
  const binary = atob(String(value || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new TextDecoder().decode(bytes);
}

function derLength(length) {
  if (length < 128) return Uint8Array.of(length);
  const bytes = [];
  let value = length;
  while (value > 0) { bytes.unshift(value & 255); value >>>= 8; }
  return Uint8Array.of(0x80 | bytes.length, ...bytes);
}

function wrapPkcs1AsPkcs8(pkcs1) {
  const algorithm = Uint8Array.of(0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00);
  const version = Uint8Array.of(0x02, 0x01, 0x00);
  const octetLength = derLength(pkcs1.length);
  const octet = new Uint8Array(1 + octetLength.length + pkcs1.length);
  octet[0] = 0x04;
  octet.set(octetLength, 1);
  octet.set(pkcs1, 1 + octetLength.length);
  const body = new Uint8Array(version.length + algorithm.length + octet.length);
  body.set(version, 0);
  body.set(algorithm, version.length);
  body.set(octet, version.length + algorithm.length);
  const sequenceLength = derLength(body.length);
  const output = new Uint8Array(1 + sequenceLength.length + body.length);
  output[0] = 0x30;
  output.set(sequenceLength, 1);
  output.set(body, 1 + sequenceLength.length);
  return output;
}

function pemBytes(pem) {
  const normalized = String(pem || "").replace(/\\n/g, "\n");
  const match = normalized.match(/-----BEGIN (PRIVATE KEY|RSA PRIVATE KEY)-----([\s\S]*?)-----END \1-----/);
  if (!match) throw new Error("GitHub App private key must be a PEM PKCS#8 or RSA private key.");
  const encoded = match[2].replace(/\s/g, "");
  if (!encoded || !/^[A-Za-z0-9+/=]+$/.test(encoded)) throw new Error("GitHub App private key is invalid.");
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return match[1] === "RSA PRIVATE KEY" ? wrapPkcs1AsPkcs8(bytes) : bytes;
}

async function createAppJwt(env) {
  if (!env.CMS_GITHUB_APP_ID || !env.CMS_GITHUB_APP_PRIVATE_KEY) {
    throw new Error("GitHub App publishing is not configured.");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = base64Url(new TextEncoder().encode(JSON.stringify({
    iat: now - 60,
    exp: now + 540,
    iss: String(env.CMS_GITHUB_APP_ID)
  })));
  const signingInput = header + "." + payload;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemBytes(env.CMS_GITHUB_APP_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput));
  return signingInput + "." + base64Url(new Uint8Array(signature));
}

async function githubRequest(path, token, options = {}) {
  const headers = new Headers(API_HEADERS);
  if (token) headers.set("Authorization", "Bearer " + token);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(API + path, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const remaining = response.headers.get("X-RateLimit-Remaining");
    const reset = response.headers.get("X-RateLimit-Reset");
    const retryAfter = response.headers.get("Retry-After");
    const rateLimited = response.status === 429 ||
      (response.status === 403 && (remaining === "0" || /rate limit/i.test(body.message || "")));
    const error = new Error(body.message || "GitHub API request failed.");
    error.status = rateLimited ? 429 : response.status;
    error.rateLimited = rateLimited;
    error.rateLimitReset = reset ? Number(reset) : null;
    error.retryAfter = retryAfter ? Number(retryAfter) : null;
    throw error;
  }
  return body;
}

async function installationToken(env) {
  if (!env.CMS_GITHUB_INSTALLATION_ID) throw new Error("GitHub App installation is not configured.");
  if (cachedInstallationToken && cachedInstallationTokenExpiresAt > Date.now() + 60_000) {
    return cachedInstallationToken;
  }
  if (installationTokenPromise) return installationTokenPromise;

  installationTokenPromise = (async () => {
    const jwt = await createAppJwt(env);
    const result = await githubRequest(
      "/app/installations/" + encodeURIComponent(env.CMS_GITHUB_INSTALLATION_ID) + "/access_tokens",
      jwt,
      {
        method: "POST",
        body: { permissions: { contents: "write", pull_requests: "write" } }
      }
    );
    if (!result.token) throw new Error("GitHub App did not return an installation token.");
    cachedInstallationToken = result.token;
    cachedInstallationTokenExpiresAt = result.expires_at
      ? Date.parse(result.expires_at)
      : Date.now() + 50 * 60_000;
    return cachedInstallationToken;
  })();

  try {
    return await installationTokenPromise;
  } finally {
    installationTokenPromise = null;
  }
}

async function getMainRef(token) {
  const result = await githubRequest("/repos/" + REPOSITORY + "/git/ref/heads/main", token);
  return result.object?.sha || "";
}

async function getRepositoryFile(path, ref, token) {
  const result = await githubRequest(
    "/repos/" + REPOSITORY + "/contents/" + path.split("/").map(encodeURIComponent).join("/") + "?ref=" + encodeURIComponent(ref),
    token
  );
  if (result.type !== "file" || result.encoding !== "base64" || typeof result.content !== "string") {
    throw new Error("Repository content could not be read: " + path);
  }
  return { content: decodeContent(result.content), sha: result.sha };
}

export async function loadContentSnapshot(env, options = {}) {
  if (!env) throw new Error("GitHub App configuration is required to load repository content.");
  const useCache = options.cache !== false;
  if (useCache && cachedSnapshot && Date.now() - cachedSnapshotAt < SNAPSHOT_CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  const token = await installationToken(env);
  const refResponse = await githubRequest("/repos/" + REPOSITORY + "/git/ref/heads/main", token);
  const baseSha = refResponse.object?.sha;
  if (!baseSha) throw new Error("The main branch could not be resolved.");
  const registryFile = await getRepositoryFile("data/projects.json", baseSha, token);
  const registryModule = parseDataModule(registryFile.content);
  if (registryModule.mode !== "gallery" || !Array.isArray(registryModule.value.projects)) {
    throw new Error("Project registry has an unsupported format.");
  }
  const projects = [];
  for (const project of registryModule.value.projects) {
    if (!project || !validateProjectId(project.id) || project.data !== "data/" + project.id + ".js") continue;
    const detailFile = await getRepositoryFile(project.data.replace(/\\.js$/, ".json"), baseSha, token);
    const detailModule = parseDataModule(detailFile.content);
    if (detailModule.mode !== "default" || !Array.isArray(detailModule.value.photos)) {
      throw new Error("Project data has an unsupported format: " + project.id);
    }
    projects.push({
      id: project.id,
      title: project.title || "",
      sub: project.sub || "",
      year: project.year || "",
      dataPath: project.data,
      folder: detailModule.value.folder || "",
      photos: detailModule.value.photos
    });
  }
  const snapshot = { baseSha, projects };
  cachedSnapshot = snapshot;
  cachedSnapshotAt = Date.now();
  return snapshot;
}

export async function publishContentUpdate(env, payload) {
  if (!payload || !validateProjectId(payload.projectId) || typeof payload.baseSha !== "string") {
    throw new TypeError("Invalid publishing request.");
  }
  const token = await installationToken(env);
  const baseSha = await getMainRef(token);
  if (!baseSha) throw new Error("The main branch could not be resolved.");
  if (baseSha !== payload.baseSha) {
    const error = new Error("The main branch has changed. Reload the editor before publishing.");
    error.status = 409;
    throw error;
  }

  const [registryFile, detailFile, baseCommit] = await Promise.all([
    getRepositoryFile("data/projects.json", baseSha, token),
    getRepositoryFile("data/" + payload.projectId + ".json", baseSha, token),
    githubRequest("/repos/" + REPOSITORY + "/git/commits/" + baseSha, token)
  ]);
  const registryModule = parseDataModule(registryFile.content);
  const detailModule = parseDataModule(detailFile.content);
  if (registryModule.mode !== "gallery" || detailModule.mode !== "default") {
    throw new Error("The selected project uses an unsupported data format.");
  }
  const updated = applyContentUpdate(registryModule.value, detailModule.value, payload, payload.projectId);
  const registryContent = JSON.stringify(updated.registry, null, 2) + "\\n";
  const detailContent = JSON.stringify(updated.detail, null, 2) + "\\n";

  const branch = "cms/content-" + payload.projectId + "-" + Date.now() + "-" + crypto.randomUUID().slice(0, 8);
  const [registryBlob, detailBlob] = await Promise.all([
    githubRequest("/repos/" + REPOSITORY + "/git/blobs", token, {
      method: "POST", body: { content: registryContent, encoding: "utf-8" }
    }),
    githubRequest("/repos/" + REPOSITORY + "/git/blobs", token, {
      method: "POST", body: { content: detailContent, encoding: "utf-8" }
    })
  ]);
  const tree = await githubRequest("/repos/" + REPOSITORY + "/git/trees", token, {
    method: "POST",
    body: {
      base_tree: baseCommit.tree.sha,
      tree: [
        { path: "data/projects.json", mode: "100644", type: "blob", sha: registryBlob.sha },
        { path: "data/" + payload.projectId + ".json", mode: "100644", type: "blob", sha: detailBlob.sha }
      ]
    }
  });
  const commit = await githubRequest("/repos/" + REPOSITORY + "/git/commits", token, {
    method: "POST",
    body: { message: "cms: update " + payload.projectId + " content", tree: tree.sha, parents: [baseSha] }
  });
  await githubRequest("/repos/" + REPOSITORY + "/git/refs", token, {
    method: "POST",
    body: { ref: "refs/heads/" + branch, sha: commit.sha }
  });
  const pull = await githubRequest("/repos/" + REPOSITORY + "/pulls", token, {
    method: "POST",
    body: {
      title: "cms: update " + payload.projectId + " content",
      head: branch,
      base: "main",
      draft: true,
      body: [
        "## Content Studio publishing proposal",
        "",
        "- Project: \`" + payload.projectId + "\`",
        "- Updated files: \`data/projects.js\`, \`data/" + payload.projectId + ".js\`",
        "- Changes are isolated to a new branch and this Draft PR.",
        "- No direct writes to \`main\`, no Worker deployment, and no R2 object mutations."
      ].join("\n")
    }
  });
  return {
    branch,
    pullRequest: { number: pull.number, url: pull.html_url, title: pull.title },
    commit: commit.sha,
    baseSha
  };
}
