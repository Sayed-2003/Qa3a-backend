const router = require("express").Router();

const bcrypt = require("bcrypt");
const User = require("../models/User");
const jwt = require("jsonwebtoken");
const verifyToken = require("../middleware/verifyToken");
const { authLimiter } = require("../middleware/rateLimiters");


router.post("/sign-up", async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // Validation
    if (!username || !email || !password) return res.status(400).json({message: "Username, email and password are required.",});
    if (password.length < 6) return res.status(400).json({message: "Password must be more than 6 characters",});

    // Note: every new account is a "student"
    // only an admin can change the role later (we don't trust role from req.body)
    const user = await User.create({
      username,
      email,
      hashedPassword: await bcrypt.hash(password, 12),
    });

    const { _id, role, createdAt, updatedAt } = user;

    res
      .status(201)
      .json({ username: user.username, email: user.email, role, _id, createdAt, updatedAt });
  } catch (err) {
    console.log(err);
    if (err.name === "ValidationError") {
      return res.status(400).json({
        message: err.message,
      });
    }
    if (err.code === 11000) {
      return res.status(409).json({
        message: "Username or email already exists",
      });
    }

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

router.post("/sign-in", authLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        message: "Username and password are required.",
      });
    }
    const user = await User.findOne({ username:username.toLowerCase().trim() });
    if (!user) {
      return res.status(401).json({ message: "Invalid credentials." });
    }

    const isPasswordCorrect = await bcrypt.compare(
      password,
      user.hashedPassword,
    );
    if (!isPasswordCorrect) {
      return res.status(401).json({ message: "Invalid credentials." });
    }

    if (!user.isActive) {
      return res.status(403).json({ message: "Your account is disabled. Contact the admin." });
    }

    // Construct the payload (we add the role so authorizeRoles can read it)
    const payload = { username: user.username, _id: user._id, role: user.role };


    const accessToken = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: "1h",
    });
    return res.status(200).json({
      accessToken,
      user: {
        _id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
});

// get the logged in user info (React uses it to check the token is still good)
router.get("/me", verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user || !user.isActive) {
      return res.status(401).json({ message: "User not found or disabled." });
    }
    res.status(200).json(user);
  } catch (err) {
    console.log(err);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
