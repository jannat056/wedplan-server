const jwt = require("jsonwebtoken");
const { ObjectId } = require("mongodb");
const User = require("../models/User");

const protect = async (req, res, next) => {
  try {
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Server configuration error: JWT secret missing",
      });
    }

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Missing or invalid token",
      });
    }

    const token = authHeader.split(" ")[1]?.trim();
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Token not provided",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const rawUserId =
      decoded.id || decoded.userId || decoded._id || decoded.sub;

    if (!rawUserId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Invalid token payload",
      });
    }

    const queryId = ObjectId.isValid(rawUserId)
      ? new ObjectId(rawUserId)
      : rawUserId;

    const user = await User.findById(queryId);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: User not found",
      });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "Access denied: Your account has been blocked",
      });
    }

    if (user && typeof user === "object" && "__v" in user) {
      delete user.__v;
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized: Token verification failed",
      error: error.message,
    });
  }
};

const authorizeRoles = (...allowedRoles) => {
  const normalizedAllowed = allowedRoles.map((r) => String(r).toLowerCase());

  return (req, res, next) => {
    const currentRole = String(req.user?.role || "").toLowerCase();

    if (!req.user || !normalizedAllowed.includes(currentRole)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: Requires one of [${allowedRoles.join(", ")}] role`,
      });
    }

    next();
  };
};

module.exports = { protect, authorizeRoles };