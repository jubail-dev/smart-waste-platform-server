import { createRemoteJWKSet, jwtVerify } from "jose";

let JWKS;

const getJWKS = () => {
  const clientSideUrl = process.env.CLIENT_SIDE_URL;

  if (!clientSideUrl) {
    throw new Error("CLIENT_SIDE_URL is missing from .env");
  }

  if (!JWKS) {
    const jwksUrl =
      clientSideUrl.replace(/\/+$/, "") + "/api/auth/jwks";
    JWKS = createRemoteJWKSet(new URL(jwksUrl));
  }

  return JWKS;
};

const verifyToken = async (req, res, next) => {
  try {
    const authorization = req.headers.authorization;
    const tokenMatch =
      typeof authorization === "string"
        ? authorization.trim().match(/^Bearer\s+(\S+)$/i)
        : null;

    if (!tokenMatch) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized access. A valid Bearer token is required.",
      });
    }

    const clientSideUrl = process.env.CLIENT_SIDE_URL;

    if (!clientSideUrl) {
      throw new Error("CLIENT_SIDE_URL is missing from .env");
    }

    const { payload } = await jwtVerify(tokenMatch[1], getJWKS(), {
      issuer: clientSideUrl,
      audience: clientSideUrl,
    });

    if (typeof payload.sub !== "string" || !payload.sub.trim()) {
      return res.status(401).json({
        success: false,
        message: "Invalid token. User ID is missing.",
      });
    }

    req.user = {
      id: payload.sub,
      email: typeof payload.email === "string" ? payload.email : "",
    };

    return next();
  } catch (error) {
    console.error("Token verification failed:", error.message);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired token.",
    });
  }
};

export default verifyToken;
