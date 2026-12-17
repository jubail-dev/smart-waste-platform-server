
import { createRemoteJWKSet, jwtVerify } from "jose";

let JWKS;

const getJWKS = () => {
  const clientSideUrl = process.env.CLIENT_SIDE_URL;

  if (!clientSideUrl) {
    throw new Error("CLIENT_SIDE_URL is missing from .env");
  }

  if (!JWKS) {
    JWKS = createRemoteJWKSet(
      new URL(`${clientSideUrl}/api/auth/jwks`)
    );
  }

  return JWKS;
};

const verifyToken = async (req, res, next) => {
  try {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized access. Token is required.",
      });
    }

    const token = authorization.split(" ")[1];

    const clientSideUrl = process.env.CLIENT_SIDE_URL;

    if (!clientSideUrl) {
      throw new Error("CLIENT_SIDE_URL is missing from .env");
    }

    const { payload } = await jwtVerify(token, getJWKS(), {
      issuer: clientSideUrl,
      audience: clientSideUrl,
    });

    if (!payload.sub) {
      return res.status(401).json({
        success: false,
        message: "Invalid token. User ID is missing.",
      });
    }

    req.user = {
      id: payload.sub,
      email: typeof payload.email === "string"
        ? payload.email
        : "",
    };

    next();
  } catch (error) {
    console.error("Token verification failed:", error.message);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired token.",
    });
  }
};

export default verifyToken;
