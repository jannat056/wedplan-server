const jwt = require("jsonwebtoken");
const User = require("../models/User");

const signToken = (user) => {
  return jwt.sign(
    { id: user._id, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
};

// Create or update a user in MongoDB after client authentication and return a signed JWT
const syncUser = async (req, res) => {
  try {
    const { name, email, image, role, businessName } = req.body;

    if (!name || !email) {
      return res.status(400).json({
        success: false,
        message: "Name and email are required",
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    let user = await User.findOne({ email: normalizedEmail });

    if (user) {
      if (user.isBlocked) {
        return res.status(403).json({
          success: false,
          message: "Your account is blocked. Contact admin.",
        });
      }

      user.name = name.trim();
      if (image !== undefined) {
        user.image = image;
      }
      if (businessName && user.role === "Vendor") {
        user.businessName = businessName.trim();
      }

      user = await User.saveDoc(user);
    } else {
      // Prevent self-assignment of privileged roles such as Admin via client payloads
      const safeRole = role === "Vendor" ? "Vendor" : "Customer";

      user = await User.create({
        name: name.trim(),
        email: normalizedEmail,
        image: image || "",
        role: safeRole,
        businessName: safeRole === "Vendor" ? (businessName || "").trim() : "",
      });
    }

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      token,
      user,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to sync user",
      error: error.message,
    });
  }
};

// Return the authenticated user profile attached by the protect middleware
const getMe = async (req, res) => {
  return res.status(200).json({
    success: true,
    user: req.user,
  });
};

module.exports = { syncUser, getMe };