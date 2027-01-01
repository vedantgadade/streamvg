let cachedGuestToken = null;
let guestTokenExpiresAt = 0;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type",
};

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function responseHeaders(extra = {}) {
  return new Headers({ ...CORS_HEADERS, ...extra });
}

async function getGofileGuestToken(forceRefresh = false) {
  if (!forceRefresh && cachedGuestToken && Date.now() < guestTokenExpiresAt) {
    return cachedGuestToken;
  }

  const tokenResponse = await fetch("https://api.gofile.io/accounts", {
    method: "POST",
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
  });

  if (!tokenResponse.ok) {
    throw new Error(`Gofile guest token request failed (${tokenResponse.status})`);
  }

  const json = await tokenResponse.json();
  const token = json?.data?.token;
  if (typeof token !== "string" || token.trim().length === 0) {
    throw new Error("Gofile did not return a guest account token");
  }

  cachedGuestToken = token;
  guestTokenExpiresAt = Date.now() + 30 * 60 * 1000;
  return token;
}

function getVideoContentType(targetUrl, upstreamContentType) {
  const pathname = new URL(targetUrl).pathname.toLowerCase();

  if (pathname.endsWith(".mkv")) return "video/x-matroska";
  if (pathname.endsWith(".mp4")) return "video/mp4";
  if (pathname.endsWith(".webm")) return "video/webm";
  if (pathname.endsWith(".mov")) return "video/quicktime";

  return upstreamContentType?.toLowerCase().startsWith("video/")
    ? upstreamContentType
    : null;
}

function getDataTransferContentType(targetUrl, upstreamContentType) {
  const pathname = new URL(targetUrl).pathname.toLowerCase();
  const extensionTypes = {
    ".mkv": "video/x-matroska",
    ".mp4": "video/mp4",
    ".m4v": "video/x-m4v",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".avi": "video/x-msvideo",
    ".mpeg": "video/mpeg",
    ".mpg": "video/mpeg",
    ".ts": "video/mp2t",
    ".ogv": "video/ogg",
    ".3gp": "video/3gpp",
    ".wmv": "video/x-ms-wmv",
    ".flv": "video/x-flv",
  };
  const extension = Object.keys(extensionTypes).find((value) =>
    pathname.endsWith(value),
  );

  return extension
    ? extensionTypes[extension]
    : upstreamContentType?.toLowerCase().startsWith("video/")
      ? upstreamContentType
      : "application/octet-stream";
}

export async function onRequest({ request }) {
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: responseHeaders({
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "Range, Content-Type",
      }),
    });
  }

  if (method !== "GET" && method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: responseHeaders({ Allow: "GET, HEAD, OPTIONS" }),
    });
  }

  const rawUrl = new URL(request.url).searchParams.get("url");
  if (!rawUrl) {
    return new Response("Missing url parameter", {
      status: 400,
      headers: responseHeaders(),
    });
  }

  const targetUrl = rawUrl.replace(/^(https?):\/\//i, (scheme) => scheme.toLowerCase());

  let parsedTarget;
  try {
    parsedTarget = new URL(targetUrl);
  } catch {
    return new Response("Invalid URL", {
      status: 400,
      headers: responseHeaders(),
    });
  }

  const hostname = parsedTarget.hostname.toLowerCase();
  const isGofile =
    hostname === "gofile.io" || hostname.endsWith(".gofile.io");
  const isMega =
    hostname === "userstorage.mega.co.nz" ||
    hostname.endsWith(".userstorage.mega.co.nz");
  const isDataTransfer =
    hostname === "datatransfer.to" || hostname.endsWith(".datatransfer.to");

  if (!isGofile && !isMega && !isDataTransfer) {
    return new Response("Host not allowed", {
      status: 400,
      headers: responseHeaders(),
    });
  }

  const upstreamHeaders = new Headers({
    "User-Agent": USER_AGENT,
    Accept: "*/*",
  });

  const range = request.headers.get("Range");
  if (range) upstreamHeaders.set("Range", range);

  const fetchUpstream = async (token, retryAuthorization = false) => {
    let headers;
    if (isGofile) {
      headers = new Headers({
        Cookie: `accountToken=${token}`,
        Referer: "https://gofile.io/",
        "User-Agent": USER_AGENT,
        Accept: "*/*",
      });
      if (range) headers.set("Range", range);
      if (retryAuthorization) {
        headers.set("Authorization", `Bearer ${token}`);
      }
    } else if (isDataTransfer) {
      headers = new Headers({
        "User-Agent": USER_AGENT,
        Accept: "*/*",
      });
      if (range) headers.set("Range", range);
    } else {
      headers = new Headers(upstreamHeaders);
    }

    return fetch(targetUrl, {
      method,
      headers,
      redirect: "follow",
    });
  };

  try {
    let upstream;

    if (isGofile) {
      const token = await getGofileGuestToken();
      upstream = await fetchUpstream(token);

      const isRejectedGofileResponse = (response) => {
        const contentType = (response.headers.get("Content-Type") || "").toLowerCase();
        return (
          response.status === 401 ||
          response.status === 403 ||
          contentType.startsWith("text/html") ||
          contentType.startsWith("application/json")
        );
      };

      if (isRejectedGofileResponse(upstream)) {
        cachedGuestToken = null;
        guestTokenExpiresAt = 0;
        const refreshedToken = await getGofileGuestToken(true);
        upstream = await fetchUpstream(refreshedToken, true);
      }

    } else {
      upstream = await fetchUpstream(null);
    }

    if (isGofile || isDataTransfer) {
      const upstreamContentType = upstream.headers.get("Content-Type");
      const normalizedContentType = (upstreamContentType || "").toLowerCase();
      if (
        !upstream.ok ||
        normalizedContentType.startsWith("text/html") ||
        normalizedContentType.startsWith("application/json")
      ) {
        return new Response(
          JSON.stringify({
            error: "Upstream rejected request",
            host: hostname,
            status: upstream.status,
            contentType: upstreamContentType,
          }),
          {
            status: 502,
            headers: responseHeaders({ "Content-Type": "application/json" }),
          },
        );
      }
    }

    const resHeaders = responseHeaders();
    for (const name of ["Content-Length", "Content-Range"]) {
      const value = upstream.headers.get(name);
      if (value) resHeaders.set(name, value);
    }
    resHeaders.set("Accept-Ranges", "bytes");

    const contentType = isDataTransfer
      ? getDataTransferContentType(targetUrl, upstream.headers.get("Content-Type"))
      : getVideoContentType(targetUrl, upstream.headers.get("Content-Type"));
    if (contentType) resHeaders.set("Content-Type", contentType);

    return new Response(method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      headers: resHeaders,
    });
  } catch (error) {
    return new Response(
      error instanceof Error ? error.message : "Upstream request failed",
      { status: 502, headers: responseHeaders() },
    );
  }
}
