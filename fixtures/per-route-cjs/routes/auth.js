const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 60_000, limit: 5 });
router.post("/login", loginLimiter, (req, res) => res.send("ok"));
router.post("/signup", (req, res) => res.send("ok"));
router.post("/forgot-password", rateLimit({ windowMs: 60_000, limit: 3 }), (req, res) => res.send("ok"));
module.exports = router;
